import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { convexTest } from "convex-test";

import { internal } from "../packages/backend/convex/_generated/api";
import schema from "../packages/backend/convex/schema";

const testEnvironment = {
  WORKOS_API_KEY: "sk_test_email",
  WORKOS_CLIENT_ID: "client_test_email",
  WORKOS_WEBHOOK_SECRET: "secret_test_email",
};

const originalEnvironment = Object.fromEntries(
  Object.keys(testEnvironment).map((key) => [key, process.env[key]])
);

const modules = {
  "./_generated/server.js": () =>
    import("../packages/backend/convex/_generated/server.js"),
  "./users/mutations.ts": () =>
    import("../packages/backend/convex/users/mutations"),
};

beforeAll(() => {
  Object.assign(process.env, testEnvironment);
});

afterAll(() => {
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, key);
    } else {
      process.env[key] = value;
    }
  }
});

describe("completeSetupInternal", () => {
  test("schedules one welcome email when setup runs twice", async () => {
    const t = convexTest(schema, modules);
    const authId = "user_setup_twice";
    await t.run((ctx) =>
      ctx.db.insert("users", {
        authId,
        email: "setup@example.com",
        name: "",
        setupComplete: false,
      })
    );

    const complete = (name: string, updatedAt: string) =>
      t.mutation(internal.users.mutations.completeSetupInternal, {
        authId,
        name,
        updatedAt,
      });

    expect(await complete("First", "2026-01-01T00:00:00.000Z")).toEqual({
      success: true,
    });
    expect(await complete("Second", "2026-01-02T00:00:00.000Z")).toEqual({
      success: true,
    });

    const scheduled = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect()
    );
    expect(scheduled).toHaveLength(1);

    const user = await t.run((ctx) =>
      ctx.db
        .query("users")
        .withIndex("authId", (q) => q.eq("authId", authId))
        .unique()
    );
    expect(user?.name).toBe("Second");
  });

  test("reports a missing user", async () => {
    const t = convexTest(schema, modules);

    expect(
      await t.mutation(internal.users.mutations.completeSetupInternal, {
        authId: "user_missing",
        name: "Missing",
        updatedAt: "2026-01-01T00:00:00.000Z",
      })
    ).toEqual({ success: false });
  });
});
