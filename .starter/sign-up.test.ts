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

import { api, internal } from "../packages/backend/convex/_generated/api";
import {
  createClientProof,
  createSetPasswordToken,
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

const NOW = 1_767_225_600_000;
const DAY = 24 * 60 * 60 * 1000;
const EMAIL = "person@example.com";
const CODE = "123456";
const PASSWORD = "correct horse battery staple";

const testEnvironment = {
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdF9yZXNlbmRfd2ViaG9vaw==",
  WORKOS_API_KEY: "sk_test_sign_up",
  WORKOS_CLIENT_ID: "client_test_sign_up",
  WORKOS_WEBHOOK_SECRET: "whsec_test_sign_up",
};
const previousEnvironment = Object.fromEntries(
  Object.keys(testEnvironment).map((key) => [key, process.env[key]])
);

interface Account {
  code?: string;
  email: string;
  emailVerified: boolean;
  id: string;
  lastSignInAt: string | null;
  password?: string;
}

let accounts: Account[] = [];

const refused = (status: number) =>
  Promise.reject(
    new ExternalServiceError("Refused", {
      operation: "test",
      reason: { _tag: "Refused", status },
    })
  );

const onAccount = (
  id: string,
  apply: (account: Account) => unknown = (account) => account
) => {
  const account = accounts.find((candidate) => candidate.id === id);
  return account ? Promise.resolve(apply(account)) : refused(404);
};

const addAccount = (account: Partial<Account> = {}) => {
  const created = {
    email: EMAIL,
    emailVerified: false,
    id: `user_${accounts.length + 1}`,
    lastSignInAt: null,
    ...account,
  };
  accounts.push(created);
  return created;
};

const workos = {
  authenticateWithPassword: mock(
    ({ email, password }: { email: string; password: string }) => {
      const user = accounts.find((account) => account.email === email);
      return user?.password === password
        ? Promise.resolve({ accessToken: "a", refreshToken: "r", user })
        : refused(400);
    }
  ),
  createUser: mock(({ email }: { email: string }) =>
    Promise.resolve(addAccount({ email }))
  ),
  deleteUser: mock((id: string) =>
    onAccount(id, () => {
      accounts = accounts.filter((account) => account.id !== id);
    })
  ),
  getUser: mock((id: string) => onAccount(id)),
  listUsers: mock(({ email }: { email: string }) =>
    Promise.resolve({
      data: accounts.filter((account) => account.email === email),
    })
  ),
  resetPassword: mock(({ newPassword }: { newPassword: string }) =>
    onAccount(accounts[0]?.id ?? "", (user) => {
      user.password = newPassword;
      return { user };
    })
  ),
  sendVerificationEmail: mock(({ userId }: { userId: string }) =>
    onAccount(userId, (account) => {
      account.code = CODE;
    })
  ),
  updateUser: mock(
    ({ password, userId }: { password: string; userId: string }) =>
      onAccount(userId, (account) => {
        account.password = password;
      })
  ),
  verifyEmail: mock(({ code, userId }: { code: string; userId: string }) => {
    const account = accounts.find(({ id }) => id === userId);
    if (!account || account.code !== code) {
      return refused(400);
    }
    account.emailVerified = true;
    return Promise.resolve({ user: account });
  }),
};

beforeAll(() => {
  Object.assign(process.env, testEnvironment);
  for (const [name, implementation] of Object.entries(workos)) {
    spyOn(workosApi, name as keyof typeof workos).mockImplementation(
      implementation as never
    );
  }
  for (const level of ["error", "info", "log", "warn"] as const) {
    spyOn(console, level).mockImplementation(() => {});
  }
  spyOn(rateLimiter, "limit").mockResolvedValue({
    ok: true,
    retryAfter: undefined,
  });
});

// Fake timers keep scheduled functions from running, so each test calls the
// one it is about
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
  accounts = [];
  for (const implementation of Object.values(workos)) {
    implementation.mockClear();
  }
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

const clientProof = () => createClientProof("203.0.113.5");

const createBackend = () => {
  const t = convexTest(schema, modules);

  return {
    enterCode: async (code: string, email = EMAIL) =>
      await t.action(api.auth.actions.verifySignUpCode, {
        clientProof: await clientProof(),
        code,
        email,
      }),
    pendingPasswords: () =>
      t.run((ctx) => ctx.db.query("pendingPasswords").collect()),
    resetPassword: async () =>
      await t.action(api.auth.actions.resetPasswordWithToken, {
        clientProof: await clientProof(),
        newPassword: PASSWORD,
        token: "reset",
      }),
    runCleanup: () =>
      t.action(internal.auth.actions.cleanupUnverifiedSignUps, {}),
    scheduled: async () => {
      const rows = await t.run((ctx) =>
        ctx.db.system.query("_scheduled_functions").collect()
      );
      return rows.map(({ args, name }) => ({ args: args[0], name }));
    },
    sendCode: (email = EMAIL) =>
      t.action(internal.auth.actions.continueSignUp, { email }),
    setFirstPassword: async (token: string, password = PASSWORD) =>
      await t.action(api.auth.actions.setFirstPassword, {
        clientProof: await clientProof(),
        password,
        token,
      }),
    signUp: async (email = EMAIL) =>
      await t.action(api.auth.actions.createUserAccount, {
        clientProof: await clientProof(),
        email,
      }),
  };
};

const failureOf = async (call: Promise<unknown>) => {
  try {
    return { resolved: await call };
  } catch (error) {
    const { data } = error as { data: string | { code: string } };
    return typeof data === "string" ? JSON.parse(data) : data;
  }
};

const tokenFrom = async (backend: ReturnType<typeof createBackend>) => {
  await backend.sendCode();
  const result = await backend.enterCode(CODE);
  if (result.next !== "setPassword") {
    throw new Error("The code did not lead to the password step");
  }
  return result.token;
};

describe("starting sign-up", () => {
  test("answers the same for a new email and one with an account", async () => {
    addAccount({ emailVerified: true });
    const backend = createBackend();

    expect(await backend.signUp()).toEqual(
      await backend.signUp("new@example.com")
    );
    expect(workos.listUsers).not.toHaveBeenCalled();
    expect(await backend.scheduled()).toEqual([
      { args: { email: EMAIL }, name: "auth/actions:continueSignUp" },
      {
        args: { email: "new@example.com" },
        name: "auth/actions:continueSignUp",
      },
    ]);
  });

  test("a new email gets an account with no password and a code", async () => {
    const backend = createBackend();
    await backend.sendCode();

    expect(accounts).toMatchObject([{ code: CODE, email: EMAIL }]);
    expect(await backend.pendingPasswords()).toMatchObject([
      { authId: "user_1", state: "unverified" },
    ]);
  });

  test("an email with a verified account gets the account-exists email", async () => {
    addAccount({ emailVerified: true });
    const backend = createBackend();
    await backend.sendCode();

    expect(workos.sendVerificationEmail).not.toHaveBeenCalled();
    expect(await backend.scheduled()).toEqual([
      {
        args: { email: EMAIL },
        name: "emails/actions:sendAccountExistsEmail",
      },
    ]);
  });
});

describe("entering the emailed code", () => {
  test("a wrong code and an email with no account get the same error", async () => {
    const backend = createBackend();
    await backend.sendCode();

    const wrongCode = await failureOf(backend.enterCode("000000"));
    expect(wrongCode.code).toBe("EMAIL_VERIFICATION_FAILED");
    expect(
      await failureOf(backend.enterCode(CODE, "nobody@example.com"))
    ).toEqual(wrongCode);
  });

  test("an account that sign-up did not create goes to sign-in", async () => {
    addAccount({ code: CODE, password: "already chosen" });
    expect(await createBackend().enterCode(CODE)).toEqual({ next: "signIn" });
  });
});

describe("choosing the first password", () => {
  test("sets it and signs the person in", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);

    expect(await backend.setFirstPassword(token)).toMatchObject({
      accessToken: "a",
      user: { email: EMAIL },
    });
  });

  test("works once for each account", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);
    await backend.setFirstPassword(token);

    expect(
      await failureOf(
        backend.setFirstPassword(token, "another long passphrase")
      )
    ).toMatchObject({ code: "SET_PASSWORD_FAILED" });
    expect(accounts).toMatchObject([{ password: PASSWORD }]);
  });

  test("a refused password leaves the step open", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);

    expect(
      await failureOf(backend.setFirstPassword(token, "password123"))
    ).toMatchObject({ code: "SET_PASSWORD_FAILED" });
    expect(await backend.setFirstPassword(token)).not.toBeNull();
  });

  test("a password WorkOS refuses leaves the account confirmed", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);
    workos.updateUser.mockImplementationOnce(() => refused(422));

    expect(await failureOf(backend.setFirstPassword(token))).toMatchObject({
      code: "SET_PASSWORD_FAILED",
    });
    expect(await backend.pendingPasswords()).toMatchObject([
      { authId: "user_1", state: "confirmed" },
    ]);
    expect(await backend.setFirstPassword(token)).not.toBeNull();
  });

  test("rejects a changed token and an expired one", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);
    addAccount({ email: "victim@example.com", id: "user_victim" });

    expect(
      await failureOf(
        backend.setFirstPassword(token.replace("user_1", "user_victim"))
      )
    ).toMatchObject({ code: "UNAUTHORIZED" });

    jest.setSystemTime(NOW + 31 * 60 * 1000);
    expect(await failureOf(backend.setFirstPassword(token))).toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  test("a password reset first stops the step from replacing it", async () => {
    const backend = createBackend();
    const token = await tokenFrom(backend);
    await backend.resetPassword();

    expect(
      await failureOf(
        backend.setFirstPassword(token, "another long passphrase")
      )
    ).toMatchObject({ code: "SET_PASSWORD_FAILED" });
  });

  test("a token for an account that sign-up did not create sets nothing", async () => {
    addAccount({ id: "user_other", password: "already chosen" });
    const token = await createSetPasswordToken("user_other");

    expect(
      await failureOf(createBackend().setFirstPassword(token))
    ).toMatchObject({ code: "SET_PASSWORD_FAILED" });
    expect(accounts).toMatchObject([{ password: "already chosen" }]);
  });
});

describe("cleaning up unverified sign-ups", () => {
  test("deletes an account left unverified for a week", async () => {
    const backend = createBackend();
    await backend.sendCode();

    jest.setSystemTime(NOW + 6 * DAY);
    await backend.runCleanup();
    expect(accounts).toHaveLength(1);

    jest.setSystemTime(NOW + 7 * DAY + 1);
    await backend.runCleanup();
    expect(accounts).toHaveLength(0);
    expect(await backend.pendingPasswords()).toEqual([]);
  });

  test.each([
    ["a verified email", { emailVerified: true }],
    ["a sign-in", { lastSignInAt: "2026-01-01T00:00:00.000Z" }],
  ])("keeps an account with %s", async (_, change) => {
    const backend = createBackend();
    await backend.sendCode();
    accounts = accounts.map((account) => ({ ...account, ...change }));

    jest.setSystemTime(NOW + 8 * DAY);
    await backend.runCleanup();
    expect(accounts).toHaveLength(1);
  });
});
