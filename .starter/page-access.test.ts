import { describe, expect, test } from "bun:test";

import { pageAccess } from "../apps/app/features/auth/page-access";
import { toCurrentUser } from "../apps/app/features/user/current-user";

const signedIn = { isAuthenticated: true, isLoading: false };
const onboarded = { name: "Person", setupComplete: true } as never;

const stateOf = ({
  auth = signedIn,
  data,
  isDeletingAccount = false,
  isError = false,
}: {
  auth?: typeof signedIn;
  data?: never | null;
  isDeletingAccount?: boolean;
  isError?: boolean;
}) =>
  toCurrentUser({
    auth,
    isDeletingAccount,
    query: { data, isError, isPending: data === undefined && !isError },
  }).state;

describe("current user", () => {
  test("is known once Convex has answered", () => {
    expect(stateOf({ auth: { ...signedIn, isLoading: true } })).toBe("loading");
    expect(stateOf({})).toBe("loading");
    expect(stateOf({ data: onboarded })).toBe("ready");
  });

  test("a failed read is not mistaken for a new person", () => {
    expect(stateOf({ isError: true })).toBe("failed");
    expect(stateOf({ data: null })).toBe("needsSetup");
  });

  test("a failed read keeps a person already read", () => {
    expect(stateOf({ data: onboarded, isError: true })).toBe("ready");
  });

  test("a record that an account deletion removed is not a new person", () => {
    expect(stateOf({ data: null, isDeletingAccount: true })).toBe("deleted");
  });

  test("a session that changes its token keeps the user", () => {
    expect(
      toCurrentUser({
        auth: { isAuthenticated: false, isLoading: false },
        isDeletingAccount: false,
        query: { data: onboarded, isError: false, isPending: false },
      })
    ).toEqual({ state: "signedOut", user: onboarded });
  });
});

describe("page access", () => {
  test.each([
    ["loading", { kind: "wait" }],
    ["signedOut", { kind: "wait" }],
    ["failed", { kind: "fail" }],
    ["needsSetup", { kind: "redirect", to: "/setup" }],
    ["ready", { kind: "show" }],
    ["deleted", { kind: "show" }],
  ] as const)("a page while %s", (state, access) => {
    expect(pageAccess(state, "/account")).toEqual(access);
  });

  test("setup is only for a person who has not finished it", () => {
    expect(pageAccess("needsSetup", "/setup")).toEqual({ kind: "show" });
    expect(pageAccess("ready", "/setup")).toEqual({
      kind: "redirect",
      to: "/",
    });
  });

  test("an emailed link opens whoever is signed in", () => {
    expect(pageAccess("needsSetup", "/reset-password")).toEqual({
      kind: "show",
    });
  });
});
