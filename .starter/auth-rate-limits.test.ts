import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";

import { convexTest } from "convex-test";

import { api } from "../packages/backend/convex/_generated/api";
import {
  createClientProof,
  createEmailLinkToken,
} from "../packages/backend/convex/auth/proofs";
import { workosApi } from "../packages/backend/convex/auth/workos";
import { rateLimiter } from "../packages/backend/convex/ratelimiter";
import schema from "../packages/backend/convex/schema";
import { ExternalServiceError } from "../packages/backend/convex/services";

const modules = {
  "./_generated/server.js": () =>
    import("../packages/backend/convex/_generated/server.js"),
  "./auth/actions.ts": () => import("../packages/backend/convex/auth/actions"),
};

const EMAIL = "victim@example.com";
const PASSWORD = "Correct-Horse-9";
const ADDRESS = "203.0.113.5";

const testEnvironment = {
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdF9yZXNlbmRfd2ViaG9vaw==",
  WORKOS_API_KEY: "sk_test_rate_limits",
  WORKOS_CLIENT_ID: "client_test_rate_limits",
  WORKOS_WEBHOOK_SECRET: "whsec_test_rate_limits",
};
const previousEnvironment = Object.fromEntries(
  Object.keys(testEnvironment).map((key) => [key, process.env[key]])
);

const unexpectedCall = () =>
  Promise.reject(new Error("Unexpected WorkOS call"));
const noUsers = () => Promise.resolve({ data: [] });

const workos = {
  authenticateWithPassword: mock(),
  createUser: mock(unexpectedCall),
  getUser: mock(unexpectedCall),
  listUsers: mock(noUsers),
  resetPassword: mock(unexpectedCall),
  verifyEmail: mock(),
};
const limitCalls: { key?: string; name: string }[] = [];
const credits: { key?: string; name: string }[] = [];
let exhausted: string[] = [];

// The actions log each refusal, which these tests cause on purpose
const quietLogs = ["error", "warn"] as const;

beforeAll(() => {
  Object.assign(process.env, testEnvironment);
  for (const [name, implementation] of Object.entries(workos)) {
    spyOn(workosApi, name as keyof typeof workos).mockImplementation(
      implementation as never
    );
  }
  for (const level of quietLogs) {
    spyOn(console, level).mockImplementation(() => {});
  }
  spyOn(rateLimiter, "limit").mockImplementation(((
    _ctx: unknown,
    name: string,
    options?: { key?: string }
  ) => {
    limitCalls.push({ key: options?.key, name });
    return Promise.resolve(
      exhausted.includes(name)
        ? { ok: false, retryAfter: 60_000 }
        : { ok: true, retryAfter: undefined }
    );
  }) as never);
  spyOn(rateLimiter, "credit").mockImplementation(((
    _ctx: unknown,
    name: string,
    options?: { key?: string }
  ) => {
    credits.push({ key: options?.key, name });
    return Promise.resolve();
  }) as never);
});

afterEach(() => {
  exhausted = [];
  limitCalls.length = 0;
  credits.length = 0;
  for (const implementation of Object.values(workos)) {
    implementation.mockClear();
  }
  workos.authenticateWithPassword.mockReset();
  workos.verifyEmail.mockReset();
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

const limitNames = () => limitCalls.map(({ name }) => name);

const failure = (reason: ExternalServiceError["reason"], code?: string) =>
  new ExternalServiceError("WorkOS failed", {
    cause: Object.assign(new Error("WorkOS failed"), { code }),
    operation: "test",
    reason,
  });

const codeOf = async (call: Promise<unknown>) => {
  try {
    await call;
    return "resolved";
  } catch (error) {
    const { data } = error as { data: string | { code: string } };
    const { code } = typeof data === "string" ? JSON.parse(data) : data;
    return code;
  }
};

describe("createClientProof", () => {
  test("uses the entry from the nearest proxy, not one the client wrote", async () => {
    const { address } = await createClientProof(`198.51.100.9, ${ADDRESS}`);
    expect(address).toBe(ADDRESS);
  });
});

describe("calls that skip the app server", () => {
  const anonymousActions = [
    [
      "authenticateWithPassword",
      api.auth.actions.authenticateWithPassword,
      { email: EMAIL, password: PASSWORD },
    ],
    ["createUserAccount", api.auth.actions.createUserAccount, { email: EMAIL }],
    [
      "requestPasswordReset",
      api.auth.actions.requestPasswordReset,
      { email: EMAIL },
    ],
    [
      "resetPasswordWithToken",
      api.auth.actions.resetPasswordWithToken,
      { newPassword: PASSWORD, token: "token" },
    ],
    [
      "setFirstPassword",
      api.auth.actions.setFirstPassword,
      { password: PASSWORD, token: "token" },
    ],
    [
      "verifySignUpCode",
      api.auth.actions.verifySignUpCode,
      { code: "123456", email: EMAIL },
    ],
  ] as const;

  test.each(anonymousActions)(
    "%s rejects a forged proof",
    async (_, fn, args) => {
      const t = convexTest(schema, modules);
      expect(
        await codeOf(
          t.action(
            fn as never,
            {
              ...args,
              clientProof: { address: ADDRESS, proof: "00ff" },
            } as never
          )
        )
      ).toBe("UNAUTHORIZED");
      expect(limitCalls).toEqual([]);
      for (const implementation of Object.values(workos)) {
        expect(implementation).not.toHaveBeenCalled();
      }
    }
  );

  test("rejects a proof signed for another address", async () => {
    const t = convexTest(schema, modules);
    const { proof } = await createClientProof("198.51.100.9");
    expect(
      await codeOf(
        t.action(api.auth.actions.requestPasswordReset, {
          clientProof: { address: ADDRESS, proof },
          email: EMAIL,
        })
      )
    ).toBe("UNAUTHORIZED");
  });
});

describe("per-client limits", () => {
  test("a client out of reset tokens spends no tokens of the email", async () => {
    const t = convexTest(schema, modules);
    exhausted = ["passwordResetByClient"];
    const clientProof = await createClientProof(ADDRESS);
    expect(
      await codeOf(
        t.action(api.auth.actions.requestPasswordReset, {
          clientProof,
          email: EMAIL,
        })
      )
    ).toBe("RATE_LIMITED");
    expect(limitCalls).toEqual([
      { key: clientProof.proof, name: "passwordResetByClient" },
    ]);
  });

  test("with no address, visitors do not share a client bucket", async () => {
    const t = convexTest(schema, modules);
    await t.action(api.auth.actions.requestPasswordReset, {
      clientProof: await createClientProof(null),
      email: EMAIL,
    });
    expect(limitNames()).toEqual(["passwordReset"]);
  });
});

describe("sign-in lockout", () => {
  const signedInUser = {
    accessToken: "access",
    refreshToken: "refresh",
    user: { email: EMAIL, emailVerified: true, id: "user_victim" },
  };

  const signIn = async () => {
    const t = convexTest(schema, modules);
    const clientProof = await createClientProof(ADDRESS);
    return await t.action(api.auth.actions.authenticateWithPassword, {
      clientProof,
      email: EMAIL,
      password: PASSWORD,
    });
  };

  test("a correct password gives the email's token back", async () => {
    workos.authenticateWithPassword.mockResolvedValue(signedInUser);
    await signIn();
    expect(limitNames()).toEqual(["signInByClient", "signIn"]);
    expect(credits).toEqual([{ key: EMAIL, name: "signIn" }]);
  });

  test("a wrong password keeps the email's token", async () => {
    workos.authenticateWithPassword.mockRejectedValue(
      failure({ _tag: "Refused", status: 400 }, "invalid_credentials")
    );
    expect(await codeOf(signIn())).toBe("AUTHENTICATION_FAILED");
    expect(limitCalls).toContainEqual({ key: EMAIL, name: "signIn" });
    expect(credits).toEqual([]);
  });

  test("a WorkOS outage does not count against the email", async () => {
    workos.authenticateWithPassword.mockRejectedValue(
      failure({ _tag: "Unavailable" })
    );
    expect(await codeOf(signIn())).toBe("AUTHENTICATION_FAILED");
    expect(credits).toEqual([{ key: EMAIL, name: "signIn" }]);
  });

  test("a locked email stops before the password check", async () => {
    exhausted = ["signIn"];
    expect(await codeOf(signIn())).toBe("RATE_LIMITED");
    expect(workos.authenticateWithPassword).not.toHaveBeenCalled();
  });
});

const enterCode = async (linkToken?: string) => {
  const t = convexTest(schema, modules);
  const clientProof = await createClientProof(ADDRESS);
  workos.verifyEmail.mockRejectedValue(
    failure({ _tag: "Refused", status: 400 })
  );
  return await codeOf(
    t.action(api.auth.actions.verifySignUpCode, {
      clientProof,
      code: "123456",
      email: EMAIL,
      ...(linkToken !== undefined && { linkToken }),
    })
  );
};

describe("guessing the emailed code", () => {
  test("others who spend the email's limit cannot lock out its owner's link", async () => {
    exhausted = ["verifyEmail"];
    expect(await enterCode()).toBe("RATE_LIMITED");
    expect(workos.verifyEmail).not.toHaveBeenCalled();

    expect(await enterCode(await createEmailLinkToken(EMAIL))).toBe(
      "EMAIL_VERIFICATION_FAILED"
    );
    expect(workos.verifyEmail).toHaveBeenCalledTimes(1);
  });

  test("a link for another email does not get its own limit", async () => {
    exhausted = ["verifyEmail"];
    expect(
      await enterCode(await createEmailLinkToken("other@example.com"))
    ).toBe("RATE_LIMITED");
  });
});
