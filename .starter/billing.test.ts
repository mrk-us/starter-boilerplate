import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  mock,
  spyOn,
  test,
} from "bun:test";

import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";

import { checkoutConfirmation } from "../apps/app/features/billing/checkout-confirmation";
import { internal } from "../packages/backend/convex/_generated/api";
import type { ActionCtx } from "../packages/backend/convex/_generated/server";
import {
  appPage,
  withBillingLock,
} from "../packages/backend/convex/billing/actions";
import { getSubscriptionStatusForUser } from "../packages/backend/convex/billing/helpers";
import { stripeApi } from "../packages/backend/convex/billing/stripe";
import { email } from "../packages/backend/convex/emails/cloudflare";
import schema from "../packages/backend/convex/schema";
import { ExternalServiceError } from "../packages/backend/convex/services";
import stripeSchema from "../packages/backend/node_modules/@convex-dev/stripe/src/component/schema";

const modules = {
  "./_generated/server.js": () =>
    import("../packages/backend/convex/_generated/server.js"),
  "./billing/actions.ts": () =>
    import("../packages/backend/convex/billing/actions"),
  "./billing/mutations.ts": () =>
    import("../packages/backend/convex/billing/mutations"),
};

const testEnvironment = {
  APP_URL: "https://app.example",
  BILLING_ALERT_EMAIL: "owner@example.com",
  CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  CLOUDFLARE_EMAIL_API_TOKEN: "cloudflare_test_token",
  EMAIL_FROM: "app@example.com",
  STRIPE_SECRET_KEY: "sk_test_billing",
};
const previousEnvironment = Object.fromEntries(
  Object.keys(testEnvironment).map((key) => [key, process.env[key]])
);

const sendEmail = mock(() => Promise.resolve("email_test"));
const stripe = {
  cancelSubscription: mock(() => Promise.resolve({})),
  expireCheckoutSession: mock(() => Promise.resolve({})),
  listCheckoutSessions: mock(() => Promise.resolve<{ id: string }[]>([])),
  listSubscriptions: mock(() =>
    Promise.resolve<{ id: string; status: string }[]>([])
  ),
};

beforeAll(() => {
  Object.assign(process.env, testEnvironment);
  spyOn(email, "sendEmail").mockImplementation(sendEmail as never);
  for (const [name, implementation] of Object.entries(stripe)) {
    spyOn(stripeApi, name as keyof typeof stripe).mockImplementation(
      implementation as never
    );
  }
  spyOn(console, "error").mockImplementation(() => {});
});

// Fake timers keep scheduled functions from running
beforeEach(() => {
  jest.useFakeTimers({ now: 1_767_225_600_000 });
});

afterEach(() => {
  jest.useRealTimers();
  sendEmail.mockClear();
  for (const implementation of Object.values(stripe)) {
    implementation.mockClear();
  }
  stripe.listCheckoutSessions.mockImplementation(() => Promise.resolve([]));
  stripe.listSubscriptions.mockImplementation(() => Promise.resolve([]));
});

afterAll(() => {
  mock.restore();
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, key);
    } else {
      process.env[key] = value;
    }
  }
});

const createBackend = () => {
  const t = convexTest(schema, modules);
  t.registerComponent("stripe", stripeSchema, {
    "./_generated/server.ts": () =>
      import("../packages/backend/node_modules/@convex-dev/stripe/src/component/_generated/server"),
    "./public.ts": () =>
      import("../packages/backend/node_modules/@convex-dev/stripe/src/component/public"),
  });
  return t;
};

const addUser = (t: ReturnType<typeof createBackend>) =>
  t.run((ctx) =>
    ctx.db.insert("users", {
      authId: "user_billing",
      email: "billing@example.com",
      name: "Billing User",
    })
  );

const scheduledFunctions = (t: ReturnType<typeof createBackend>) =>
  t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());

describe("welcome to Pro email", () => {
  test("is sent once for each subscription", async () => {
    const t = createBackend();
    const userId = await addUser(t);
    const send = (stripeSubscriptionId: string) =>
      t.mutation(internal.billing.mutations.queueProWelcomeEmail, {
        html: "Welcome",
        stripeSubscriptionId,
        userId,
      });

    await send("sub_first");
    await send("sub_first");
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await send("sub_second");
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  test("is not queued with a malformed Cloudflare account ID", async () => {
    const t = createBackend();
    const userId = await addUser(t);
    process.env.CLOUDFLARE_ACCOUNT_ID = "not-an-account";
    try {
      await expect(
        t.mutation(internal.billing.mutations.queueProWelcomeEmail, {
          html: "Welcome",
          stripeSubscriptionId: "sub_first",
          userId,
        })
      ).rejects.toBeInstanceOf(Error);
    } finally {
      process.env.CLOUDFLARE_ACCOUNT_ID = testEnvironment.CLOUDFLARE_ACCOUNT_ID;
    }
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await t.run((ctx) => ctx.db.query("proWelcomes").collect())).toEqual(
      []
    );
  });

  test("is not scheduled again for a subscription that got it", async () => {
    const t = createBackend();
    const userId = await addUser(t);
    const args = { stripeSubscriptionId: "sub_first", userId };
    await t.mutation(internal.billing.mutations.queueProWelcomeEmail, {
      ...args,
      html: "Welcome",
    });

    await t.mutation(internal.billing.mutations.sendProWelcomeEmailOnce, args);
    expect(await scheduledFunctions(t)).toHaveLength(0);
  });

  test("does nothing for a user who no longer exists", async () => {
    const t = createBackend();
    const userId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", {
        authId: "user_deleted",
        email: "deleted@example.com",
        name: "Deleted User",
      });
      await ctx.db.delete(id);
      return id;
    });

    await Promise.all(
      [userId, "not_a_user_id", ""].map((id) =>
        t.mutation(internal.billing.mutations.sendProWelcomeEmailOnce, {
          stripeSubscriptionId: "sub_orphan",
          userId: id,
        })
      )
    );

    expect(await scheduledFunctions(t)).toHaveLength(0);
  });
});

const subscriptionFor = (
  ...rows: { cancelAtPeriodEnd?: boolean; status: string }[]
) =>
  getSubscriptionStatusForUser(
    {
      runQuery: () =>
        Promise.resolve(
          rows.map((row) => ({
            cancelAtPeriodEnd: false,
            currentPeriodEnd: 2_000_000_000,
            priceId: "price_test",
            ...row,
          }))
        ),
    } as never,
    "user_test"
  );

describe("subscription state", () => {
  test.each([
    ["active", "active"],
    ["trialing", "active"],
    ["past_due", "paymentDue"],
    ["unpaid", "paymentDue"],
    ["paused", "paymentDue"],
    ["incomplete", "free"],
    ["incomplete_expired", "free"],
    ["canceled", "free"],
    ["added_by_stripe_later", "free"],
  ])("a subscription that is %s is %s", async (status, state) => {
    expect(await subscriptionFor({ status })).toMatchObject({ state });
  });

  test.each([
    ["active", "cancelling"],
    ["past_due", "paymentDue"],
  ])("one that is %s and set to cancel is %s", async (status, state) => {
    expect(
      await subscriptionFor({ cancelAtPeriodEnd: true, status })
    ).toMatchObject({ state });
  });

  test("Pro access takes priority over a failed payment", async () => {
    expect(
      await subscriptionFor({ status: "past_due" }, { status: "active" })
    ).toMatchObject({ state: "active" });
  });
});

describe("checkout confirmation", () => {
  const pending = { currentHash: "before", preCheckoutHash: "before" };

  test("asks Stripe only while the subscription is as it was", () => {
    const check = { status: "idle" } as const;
    expect(
      [
        { ...pending, currentHash: undefined },
        pending,
        { ...pending, currentHash: "after" },
        { ...pending, preCheckoutHash: null },
      ].map((hashes) => checkoutConfirmation({ ...hashes, check }).state)
    ).toEqual(["loading", "unconfirmed", "confirmed", "confirmed"]);
  });

  test("a failed check stays until the webhook arrives", () => {
    const failures = [
      { error: new Error("offline"), status: "error" },
      { data: { success: false }, status: "success" },
    ] as const;

    for (const check of failures) {
      expect(checkoutConfirmation({ ...pending, check }).state).toBe("failed");
      expect(
        checkoutConfirmation({ ...pending, check, currentHash: "after" }).state
      ).toBe("confirmed");
    }
  });
});

describe("billing lock", () => {
  test("lets one checkout or account deletion run at a time", async () => {
    const t = createBackend();
    const userId = await addUser(t);

    await t.action(async (ctx) => {
      const billing = ctx as ActionCtx;
      await withBillingLock(billing, userId, async () => {
        await expect(
          withBillingLock(billing, userId, () => Promise.resolve())
        ).rejects.toThrow(ConvexError);
      });
    });
  });

  test("is free again after a failure", async () => {
    const t = createBackend();
    const userId = await addUser(t);

    await t.action(async (ctx) => {
      const billing = ctx as ActionCtx;
      await expect(
        withBillingLock(billing, userId, () =>
          Promise.reject(new TypeError("Checkout failed"))
        )
      ).rejects.toThrow(TypeError);
      expect(
        await withBillingLock(billing, userId, () => Promise.resolve("ran"))
      ).toBe("ran");
    });
  });
});

describe("return pages", () => {
  test("accepts a page of the app", () => {
    expect(appPage("https://app.example/account/billing").pathname).toBe(
      "/account/billing"
    );
  });

  test.each(["https://evil.example/", "https://app.example.evil/", "/account"])(
    "rejects %s",
    (url) => {
      expect(() => appPage(url)).toThrow(ConvexError);
    }
  );
});

const cancel = (t: ReturnType<typeof createBackend>, attempt: number) =>
  t.action(internal.billing.actions.cancelDeletedUserBilling, {
    attempt,
    authId: "user_deleted",
    stripeCustomerId: "cus_deleted",
  });

const stripeIsDown = () => {
  stripe.listSubscriptions.mockImplementation(() =>
    Promise.reject(
      new ExternalServiceError("Stripe is down", {
        operation: "listSubscriptions",
        reason: { _tag: "Unavailable" },
      })
    )
  );
};

const failures = (t: ReturnType<typeof createBackend>) =>
  t.run((ctx) => ctx.db.query("billingCleanupFailures").collect());

describe("billing of a deleted user", () => {
  test("expires open checkouts and cancels what can still charge", async () => {
    stripe.listCheckoutSessions.mockResolvedValue([{ id: "cs_open" }]);
    stripe.listSubscriptions.mockResolvedValue([
      { id: "sub_active", status: "active" },
      { id: "sub_past_due", status: "past_due" },
      { id: "sub_canceled", status: "canceled" },
    ]);
    await cancel(createBackend(), 0);

    expect(stripe.expireCheckoutSession.mock.calls as unknown).toEqual([
      ["cs_open"],
    ]);
    expect(stripe.cancelSubscription.mock.calls as unknown).toEqual([
      ["sub_active"],
      ["sub_past_due"],
    ]);
  });

  test("tries again later when Stripe is down", async () => {
    stripeIsDown();
    const t = createBackend();
    await cancel(t, 0);

    expect(await scheduledFunctions(t)).toMatchObject([
      { args: [{ attempt: 1 }] },
    ]);
    expect(await failures(t)).toEqual([]);
  });

  test("tells the owner after the last attempt", async () => {
    stripeIsDown();
    const t = createBackend();
    await cancel(t, 7);

    expect(await scheduledFunctions(t)).toMatchObject([
      { name: "billing/mutations:checkBillingCleanupAlert" },
    ]);
    expect(await failures(t)).toMatchObject([
      { attempts: 8, authId: "user_deleted", stripeCustomerId: "cus_deleted" },
    ]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((sendEmail.mock.calls as unknown[][])[0]?.[1]).toMatchObject({
      to: "owner@example.com",
    });
  });
});
