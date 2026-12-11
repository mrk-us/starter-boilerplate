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

import {
  getReturnPath as getNextReturnPath,
  getSignInDestination as getNextSignInDestination,
} from "../apps/app/features/auth/return-path";
import { api, internal } from "../packages/backend/convex/_generated/api";
import { workosApi } from "../packages/backend/convex/auth/workos";
import schema from "../packages/backend/convex/schema";
import {
  getReturnPath as getTanStackReturnPath,
  getSignInDestination as getTanStackSignInDestination,
} from "./units/app-tanstack/src/features/auth/return-path";

const modules = {
  "./_generated/server.js": () =>
    import("../packages/backend/convex/_generated/server.js"),
  "./auth/actions.ts": () => import("../packages/backend/convex/auth/actions"),
  "./auth/events.ts": () => import("../packages/backend/convex/auth/events"),
  "./http.ts": () => import("../packages/backend/convex/http"),
  "./users/mutations.ts": () =>
    import("../packages/backend/convex/users/mutations"),
  "./users/queries.ts": () =>
    import("../packages/backend/convex/users/queries"),
};

const testEnvironment = {
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdF9yZXNlbmRfd2ViaG9vaw==",
  WORKOS_API_KEY: "sk_test_user_sync",
  WORKOS_CLIENT_ID: "client_test_user_sync",
  WORKOS_WEBHOOK_SECRET: "whsec_test_user_sync",
};
const previousEnvironment = Object.fromEntries(
  Object.keys(testEnvironment).map((key) => [key, process.env[key]])
);

const getUser = mock<
  (userId: string) => Promise<{
    email: string;
    name: string;
    profilePictureUrl: null;
    updatedAt: string;
  }>
>();

beforeAll(() => {
  Object.assign(process.env, testEnvironment);
  spyOn(workosApi, "getUser").mockImplementation(getUser as never);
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

const mockWorkOSUser = (id: string, email: string, name: string) => {
  getUser.mockImplementation((userId) =>
    userId === id
      ? Promise.resolve({
          email,
          name,
          profilePictureUrl: null,
          updatedAt: "2026-01-01T00:00:00.000Z",
        })
      : Promise.reject(new Error(`Unexpected user ${userId}`))
  );
};

describe("authenticated user sync", () => {
  afterEach(() => {
    getUser.mockReset();
  });

  test("rejects anonymous user lookup and writes", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.query(api.users.queries.userExistsByAuthId, {})
    ).rejects.toThrow(ConvexError);
    await expect(
      t.action(api.auth.actions.syncCurrentUser, {})
    ).rejects.toThrow(ConvexError);
    expect(getUser).not.toHaveBeenCalled();
  });

  test("creates only the signed-in user's record from their WorkOS profile", async () => {
    const t = convexTest(schema, modules);
    const alice = t.withIdentity({ subject: "user_alice" });
    const bob = t.withIdentity({ subject: "user_bob" });
    expect(await alice.query(api.users.queries.userExistsByAuthId, {})).toBe(
      false
    );

    mockWorkOSUser("user_alice", "alice@example.com", "Alice");
    const created = await alice.action(api.auth.actions.syncCurrentUser, {});
    expect(created.created).toBe(true);
    expect(await alice.query(api.users.queries.userExistsByAuthId, {})).toBe(
      true
    );
    expect(await bob.query(api.users.queries.userExistsByAuthId, {})).toBe(
      false
    );

    mockWorkOSUser("user_bob", "bob@example.com", "Bob");
    const bobCreated = await bob.action(api.auth.actions.syncCurrentUser, {});
    expect(bobCreated.userId).not.toBe(created.userId);
    expect(await t.run((ctx) => ctx.db.get(bobCreated.userId))).toMatchObject({
      authId: "user_bob",
      email: "bob@example.com",
      name: "Bob",
    });
  });

  test("leaves an existing record to the WorkOS webhook", async () => {
    const t = convexTest(schema, modules);
    const alice = t.withIdentity({ subject: "user_alice" });
    mockWorkOSUser("user_alice", "alice@example.com", "Alice");
    const created = await alice.action(api.auth.actions.syncCurrentUser, {});

    mockWorkOSUser("user_alice", "alice+updated@example.com", "Alice");
    expect(await alice.action(api.auth.actions.syncCurrentUser, {})).toEqual({
      created: false,
      userId: created.userId,
    });
    expect(await t.run((ctx) => ctx.db.get(created.userId))).toMatchObject({
      email: "alice@example.com",
    });
  });
});

describe("user deletion events", () => {
  // Fake timers keep the scheduled billing cleanup from running
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("accepts deletion for a user who was never synced", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.auth.events.authKitEvent, {
      event: "user.deleted",
      data: { id: "user_never_synced" },
    });
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toEqual([]);
  });

  test("deletes a local user and accepts a duplicate event", async () => {
    const t = convexTest(schema, modules);
    const id = await t.run((ctx) =>
      ctx.db.insert("users", {
        authId: "user_deleted",
        email: "deleted@example.com",
        name: "Deleted User",
        stripeCustomerId: "cus_deleted",
      })
    );
    const event = { event: "user.deleted", data: { id: "user_deleted" } };
    await t.mutation(internal.auth.events.authKitEvent, event);
    await t.mutation(internal.auth.events.authKitEvent, event);
    expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();

    const scheduled = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect()
    );
    expect(scheduled).toMatchObject([
      {
        args: [{ authId: "user_deleted", stripeCustomerId: "cus_deleted" }],
        name: "billing/actions:cancelDeletedUserBilling",
      },
    ]);
  });
});

const updatedEvent = (email: string, updatedAt: string) => ({
  data: { email, id: "user_updated", profilePictureUrl: null, updatedAt },
  event: "user.updated",
});

describe("user update events", () => {
  test("an older event cannot undo a newer sign-in sync", async () => {
    const t = convexTest(schema, modules);
    const id = await t.run((ctx) =>
      ctx.db.insert("users", {
        authId: "user_updated",
        email: "new@example.com",
        name: "Updated User",
        profileUpdatedAt: "2026-01-02T00:00:00.000Z",
      })
    );

    await t.mutation(
      internal.auth.events.authKitEvent,
      updatedEvent("old@example.com", "2026-01-01T00:00:00.000Z")
    );
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
      email: "new@example.com",
    });
  });

  test("a late event does not bring back a deleted user", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.auth.events.authKitEvent, {
      data: { id: "user_updated" },
      event: "user.deleted",
    });

    await t.mutation(
      internal.auth.events.authKitEvent,
      updatedEvent("gone@example.com", "2026-01-01T00:00:00.000Z")
    );
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toEqual([]);
  });
});

describe("webhook signature failures", () => {
  test("Resend returns 400 for an unsigned request", async () => {
    const t = convexTest(schema, modules);
    const response = await t.fetch("/resend/webhooks", {
      body: "{}",
      method: "POST",
    });
    expect(response.status).toBe(400);
  });
});

describe.each([
  [
    "Next",
    {
      getReturnPath: getNextReturnPath,
      getSignInDestination: getNextSignInDestination,
    },
  ],
  [
    "TanStack",
    {
      getReturnPath: getTanStackReturnPath,
      getSignInDestination: getTanStackSignInDestination,
    },
  ],
])(
  "%s sign-in return paths",
  (_framework, { getReturnPath, getSignInDestination }) => {
    test("restores the fragment carried onto sign-in by the browser", () => {
      expect(getSignInDestination("/account?tab=billing", "#plan")).toBe(
        "/account?tab=billing#plan"
      );
      expect(getSignInDestination("/account#profile", "#plan")).toBe(
        "/account#profile"
      );
    });

    test.each([
      "/",
      "/account#profile",
      "/account?tab=billing#plan",
      "/account%23literal?next=%2F#profile",
    ])("preserves %s", (path) => {
      expect(getReturnPath(path)).toBe(path);
      const destination = new URL(
        getReturnPath(path),
        "https://app.example/callback?code=secret&state=sealed"
      );
      expect(
        `${destination.pathname}${destination.search}${destination.hash}`
      ).toBe(path);
    });

    test.each([
      undefined,
      null,
      {},
      "",
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      // oxlint-disable-next-line no-script-url -- the test asserts that a javascript: URL is rejected.
      "javascript:alert(1)",
    ])("rejects external or invalid destination %p", (path) => {
      expect(getReturnPath(path)).toBe("/");
    });
  }
);
