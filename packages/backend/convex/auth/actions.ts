import type { RateLimitReturns } from "@convex-dev/rate-limiter";
import type { User } from "@workos-inc/node";
import { ConvexError, v } from "convex/values";
import { isDisposableEmail } from "disposable-email-domains-js";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { action, internalAction, internalMutation } from "../_generated/server";
import { ERROR_CODE, ERROR_MESSAGE } from "../errors/constants";
import { log } from "../log";
import { rateLimiter } from "../ratelimiter";
import { catchServiceError, ExternalServiceError } from "../services";
import { isAccountInUse, removeDeletedUser } from "../users/deletion";
import {
  AUTH_ERROR_CODE,
  PASSWORD_POLICY,
  SIGN_UP_CLEANUP_BATCH_SIZE,
  UNVERIFIED_SIGN_UP_LIFETIME_MS,
} from "./constants";
import { requireAuthId } from "./helpers";
import { authKit } from "./index";
import {
  createSetPasswordToken,
  isClientProofValid,
  isEmailLinkTokenValid,
  readSetPasswordToken,
} from "./proofs";
import type { ClientProof } from "./proofs";
import type { AuthenticateResult } from "./types";
import {
  loggableWorkosFailure,
  workosApi,
  workosConfig,
  workosErrorCode,
  workosFailureSummary,
  workosOauthError,
} from "./workos";

const clientProofArg = v.object({ address: v.string(), proof: v.string() });

type ClientLimit =
  | "passwordResetByClient"
  | "resetPasswordByClient"
  | "setPasswordByClient"
  | "signInByClient"
  | "signUpByClient"
  | "verifyEmailByClient";

const limitClient = async (
  ctx: ActionCtx,
  name: ClientLimit,
  clientProof: ClientProof
): Promise<RateLimitReturns> => {
  if (!(await isClientProofValid(clientProof))) {
    log.error(
      "Rejected an auth call with no valid proof. The app server and Convex must use the same WORKOS_API_KEY."
    );
    throw new ConvexError({
      code: AUTH_ERROR_CODE.UNAUTHORIZED,
      message: ERROR_MESSAGE.UNAUTHORIZED,
    });
  }

  // With no address, all visitors would share one bucket and block each other.
  // The per-email limit still applies.
  if (!clientProof.address) {
    return { ok: true, retryAfter: undefined };
  }

  return await rateLimiter.limit(ctx, name, { key: clientProof.proof });
};

const limitClientAndEmail = async (
  ctx: ActionCtx,
  limits: {
    client: ClientLimit;
    email:
      | "passwordReset"
      | "signUp"
      | "signUpWithLink"
      | "verifyEmail"
      | "verifyEmailWithLink";
  },
  clientProof: ClientProof,
  email: string
) => {
  const byClient = await limitClient(ctx, limits.client, clientProof);
  if (!byClient.ok) {
    return { ...byClient, limit: limits.client };
  }

  const byEmail = await rateLimiter.limit(ctx, limits.email, { key: email });
  return { ...byEmail, limit: limits.email };
};

export const { authKitAction } = authKit.actions({
  authentication: (_ctx, _action, response) =>
    Promise.resolve(response.allow()),
  userRegistration: (_ctx, _action, response) =>
    Promise.resolve(response.allow()),
});

export const syncCurrentUser = action({
  args: {},
  // The handler returns a mutation's result through `internal`, whose type
  // includes this function, so its return type is written out
  handler: async (ctx): Promise<{ created: boolean; userId: Id<"users"> }> => {
    const authId = await requireAuthId(ctx);
    // Convex would log the error with WorkOS's text, which can name the person
    const user = await catchServiceError(
      workosApi.getUser(authId),
      (failure) => {
        log.error(
          "Failed to read the signed-in user's profile:",
          loggableWorkosFailure(failure)
        );
        throw new ConvexError({
          code: ERROR_CODE.UNKNOWN,
          message: ERROR_MESSAGE.UNKNOWN,
        });
      }
    );

    return await ctx.runMutation(internal.users.mutations.createUserIfMissing, {
      authId,
      email: user.email,
      name: user.name ?? user.firstName ?? "",
      profilePictureUrl: user.profilePictureUrl ?? undefined,
      profileUpdatedAt: user.updatedAt,
    });
  },
  returns: v.object({ created: v.boolean(), userId: v.id("users") }),
});

const PASSWORD_REFUSAL_MESSAGE =
  "Password does not meet security requirements. Please choose a stronger password.";

export const meetsPasswordPolicy = async (
  email: string | undefined,
  password: string
) => {
  if (
    password.length < PASSWORD_POLICY.minLength ||
    new TextEncoder().encode(password).byteLength > PASSWORD_POLICY.maxBytes ||
    (email !== undefined &&
      password.toLowerCase().includes(email.toLowerCase()))
  ) {
    return false;
  }

  const { passwordScore } = await import("./passwords");
  return passwordScore(password) >= PASSWORD_POLICY.minScore;
};

const findPendingPassword = (ctx: MutationCtx, authId: string) =>
  ctx.db
    .query("pendingPasswords")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();

const confirmAccount = async (
  ctx: MutationCtx,
  { _id, authId }: Doc<"pendingPasswords">
) => {
  await ctx.db.replace(_id, { authId, state: "confirmed" });
};

export const addPendingPassword = internalMutation({
  args: { authId: v.string() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);

    if (!pending) {
      await ctx.db.insert("pendingPasswords", {
        authId: args.authId,
        cleanupAt: Date.now() + UNVERIFIED_SIGN_UP_LIFETIME_MS,
        state: "unverified",
      });
    }
    return null;
  },
  returns: v.null(),
});

export const restorePendingPassword = internalMutation({
  args: { authId: v.string() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);
    if (!pending) {
      await ctx.db.insert("pendingPasswords", {
        authId: args.authId,
        state: "confirmed",
      });
    }
    return null;
  },
  returns: v.null(),
});

export const extendPendingPassword = internalMutation({
  args: { authId: v.string() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);

    if (pending?.state === "unverified") {
      await ctx.db.patch(pending._id, {
        cleanupAt: Date.now() + UNVERIFIED_SIGN_UP_LIFETIME_MS,
      });
    }
    return null;
  },
  returns: v.null(),
});

export const claimPendingPassword = internalMutation({
  args: { authId: v.string() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);

    if (!pending) {
      return false;
    }
    await ctx.db.delete(pending._id);
    return true;
  },
  returns: v.boolean(),
});

export const markPendingPasswordVerified = internalMutation({
  args: { authId: v.string() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);

    if (!pending) {
      return false;
    }
    await confirmAccount(ctx, pending);
    return true;
  },
  returns: v.boolean(),
});

export const createUserAccount = action({
  args: {
    clientProof: clientProofArg,
    email: v.string(),
    linkToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const email = args.email.toLowerCase().trim();

    // A token that is not valid for this email counts as none, so it changes
    // no answer
    const fromLink =
      args.linkToken !== undefined &&
      (await isEmailLinkTokenValid(email, args.linkToken));

    const { ok, retryAfter } = await limitClientAndEmail(
      ctx,
      {
        client: "signUpByClient",
        email: fromLink ? "signUpWithLink" : "signUp",
      },
      args.clientProof,
      email
    );

    if (!ok) {
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        message: `Too many sign-up attempts. Please try again in ${Math.ceil(retryAfter / 60_000)} minutes.`,
      });
    }

    if (isDisposableEmail(email)) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.DISPOSABLE_EMAIL,
        message: "Temporary email addresses are not allowed",
      });
    }

    await ctx.scheduler.runAfter(0, internal.auth.actions.continueSignUp, {
      email,
    });

    return { success: true };
  },
});

// WorkOS SDK returns 401 only for a rejected API key; other 4xx (except 429) are user/account refusals.
const WORKOS_REFUSALS: ReadonlySet<string> = new Set([
  "PermissionDenied",
  "Refused",
]);

// OAuth refusals that name this deployment's client id, never the person.
const WORKOS_CLIENT_FAULTS: ReadonlySet<string> = new Set([
  "invalid_client",
  "unauthorized_client",
]);

const isAboutThePerson = (failure: ExternalServiceError) =>
  WORKOS_REFUSALS.has(failure.reason._tag) &&
  !WORKOS_CLIENT_FAULTS.has(workosOauthError(failure) ?? "");

const isRefusedRequest = (
  failure: ExternalServiceError
): failure is ExternalServiceError & {
  readonly reason: { readonly _tag: "Refused"; readonly status: number };
} => isAboutThePerson(failure) && failure.reason._tag === "Refused";

const CODE_LIMITS = {
  resendEmailVerification: "1 a minute",
  resendEmailVerificationMaxAttempts: "5 an hour",
} as const;

type CodeLimit = keyof typeof CODE_LIMITS;

const codeLimitOf = (error: unknown) =>
  error instanceof ConvexError &&
  (error.data as { code?: unknown }).code === ERROR_CODE.RATE_LIMITED
    ? (error.data as { limit: CodeLimit }).limit
    : undefined;

const logCodeFailure = (error: unknown, failure: string) => {
  // An earlier code is still good, so a limit is no fault
  const limit = codeLimitOf(error);
  if (limit !== undefined) {
    log.warn(
      `No new code was sent, as the account reached its limit of ${CODE_LIMITS[limit]} (${limit})`
    );
    return;
  }
  if (!(error instanceof ExternalServiceError)) {
    throw error;
  }
  log.error(failure, loggableWorkosFailure(error));
};

export const continueSignUp = internalAction({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    try {
      const { data } = await workosApi.listUsers({ email: args.email });
      const [existing] = data;

      if (existing?.emailVerified) {
        await ctx.scheduler.runAfter(
          0,
          internal.emails.actions.sendAccountExistsEmail,
          { email: args.email }
        );
        return null;
      }

      const user =
        existing ?? (await workosApi.createUser({ email: args.email }));

      // Before the code goes out, so the cleanup cannot delete the account
      // while its owner enters it
      await ctx.runMutation(
        existing
          ? internal.auth.actions.extendPendingPassword
          : internal.auth.actions.addPendingPassword,
        { authId: user.id }
      );

      await sendVerificationEmail(ctx, user.id);
    } catch (error) {
      logCodeFailure(error, "Failed to continue sign-up:");
    }
    return null;
  },
  returns: v.null(),
});

const INVALID_CODE_MESSAGE =
  "That code is wrong or has expired. Check your latest email, or ask for a new code.";

const codeCheckUnavailable = (failure: ExternalServiceError) => {
  log.error("Failed to check a code:", workosFailureSummary(failure));
  return new ConvexError({
    code: AUTH_ERROR_CODE.EMAIL_VERIFICATION_FAILED,
    message: ERROR_MESSAGE.UNKNOWN,
  });
};

// Dummy WorkOS user ID so missing accounts still pay one WorkOS lookup for uniform timing.
const NO_PENDING_VERIFICATION = "user_00000000000000000000000000";

export const verifySignUpCode = action({
  args: {
    clientProof: clientProofArg,
    code: v.string(),
    email: v.string(),
    linkToken: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ next: "setPassword"; token: string } | { next: "signIn" }> => {
    const email = args.email.toLowerCase().trim();

    // A token that is not valid for this email counts as none, so it changes
    // no answer
    const fromLink =
      args.linkToken !== undefined &&
      (await isEmailLinkTokenValid(email, args.linkToken));

    // The per-email limit is taken before the lookup, so it answers the same
    // for every email
    const { limit, ok, retryAfter } = await limitClientAndEmail(
      ctx,
      {
        client: "verifyEmailByClient",
        email: fromLink ? "verifyEmailWithLink" : "verifyEmail",
      },
      args.clientProof,
      email
    );

    if (!ok) {
      const minutes = Math.ceil(retryAfter / 60_000);
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        // Others can spend the shared limit, but not the emailed link's own
        message:
          limit === "verifyEmail"
            ? `Too many attempts. Open the link in our latest email, or try again in ${minutes} minutes.`
            : `Too many attempts. Please try again in ${minutes} minutes.`,
      });
    }

    const { data } = await catchServiceError(
      workosApi.listUsers({ email }),
      (failure) => {
        throw codeCheckUnavailable(failure);
      }
    );
    const [user] = data;
    const pending = user !== undefined && !user.emailVerified;

    // Only a refusal is about the code; any other failure says nothing of it
    const verified = await catchServiceError(
      workosApi
        .verifyEmail({
          code: args.code,
          userId: pending ? user.id : NO_PENDING_VERIFICATION,
        })
        .then(() => pending),
      (failure) => {
        if (WORKOS_REFUSALS.has(failure.reason._tag)) {
          // A 403 is about what the API key may do, not the code. The person
          // gets the same answer as for a wrong code, and the owner a log.
          if (failure.reason._tag === "PermissionDenied") {
            log.error(
              "WorkOS refused a code check:",
              workosFailureSummary(failure)
            );
          }
          return false;
        }
        throw codeCheckUnavailable(failure);
      }
    );

    if (!(verified && user)) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.EMAIL_VERIFICATION_FAILED,
        message: INVALID_CODE_MESSAGE,
      });
    }

    // A cleanup run that read the account as unverified reads the mark again
    // before it deletes, so it sees this verification, unless its delete is
    // already under way
    const needsPassword = await ctx.runMutation(
      internal.auth.actions.markPendingPasswordVerified,
      { authId: user.id }
    );

    return needsPassword
      ? { next: "setPassword", token: await createSetPasswordToken(user.id) }
      : { next: "signIn" };
  },
});

const SET_PASSWORD_EXPIRED_MESSAGE =
  "This step has expired. Use Forgot password on the sign-in page to set your password.";

const PASSWORD_ALREADY_SET_MESSAGE =
  "This account already has a password. Sign in, or use Forgot password to change it.";

const SET_PASSWORD_UNAVAILABLE_MESSAGE =
  "We couldn't set your password. Use Forgot password on the sign-in page to set one.";

const toSignedIn = (authentication: {
  accessToken: string;
  refreshToken: string;
  user: User;
}): AuthenticateResult => {
  const { user } = authentication;
  return {
    accessToken: authentication.accessToken,
    refreshToken: authentication.refreshToken,
    user: {
      createdAt: user.createdAt,
      email: user.email,
      emailVerified: user.emailVerified,
      externalId: user.externalId,
      firstName: user.firstName,
      id: user.id,
      lastName: user.lastName,
      lastSignInAt: user.lastSignInAt,
      locale: user.locale,
      metadata: user.metadata,
      name: user.name,
      object: "user" as const,
      profilePictureUrl: user.profilePictureUrl,
      updatedAt: user.updatedAt,
    },
  };
};

export const setFirstPassword = action({
  args: {
    clientProof: clientProofArg,
    password: v.string(),
    token: v.string(),
  },
  handler: async (ctx, args): Promise<AuthenticateResult | null> => {
    const { ok, retryAfter } = await limitClient(
      ctx,
      "setPasswordByClient",
      args.clientProof
    );

    if (!ok) {
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        message: `Too many attempts. Please try again in ${Math.ceil(retryAfter / 60_000)} minutes.`,
      });
    }

    const authId = await readSetPasswordToken(args.token);

    if (authId === null) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.UNAUTHORIZED,
        message: SET_PASSWORD_EXPIRED_MESSAGE,
      });
    }

    const user = await catchServiceError(
      workosApi.getUser(authId),
      (failure) => {
        log.error(
          "Failed to set the first password:",
          workosFailureSummary(failure)
        );
        throw new ConvexError({
          code: AUTH_ERROR_CODE.SET_PASSWORD_FAILED,
          message: ERROR_MESSAGE.UNKNOWN,
        });
      }
    );

    if (!(await meetsPasswordPolicy(user.email, args.password))) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.SET_PASSWORD_FAILED,
        message: PASSWORD_REFUSAL_MESSAGE,
      });
    }

    if (
      !(await ctx.runMutation(internal.auth.actions.claimPendingPassword, {
        authId,
      }))
    ) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.SET_PASSWORD_FAILED,
        message: PASSWORD_ALREADY_SET_MESSAGE,
      });
    }

    await catchServiceError(
      workosApi.updateUser({ password: args.password, userId: authId }),
      async (failure) => {
        // Only a refusal proves the password was not set. After an outage it
        // may have been, so the mark stays removed and a reset sets it. The
        // request sends only the password, so any refusal is of it, and
        // WorkOS's text, such as a list of rule codes, is not for people.
        if (failure.reason._tag === "Refused") {
          await ctx.runMutation(internal.auth.actions.restorePendingPassword, {
            authId,
          });
          throw new ConvexError({
            code: AUTH_ERROR_CODE.SET_PASSWORD_FAILED,
            message: PASSWORD_REFUSAL_MESSAGE,
          });
        }
        log.error(
          "Failed to set the first password:",
          loggableWorkosFailure(failure)
        );
        throw new ConvexError({
          code: AUTH_ERROR_CODE.SET_PASSWORD_FAILED,
          message: SET_PASSWORD_UNAVAILABLE_MESSAGE,
        });
      }
    );

    const { clientId } = workosConfig();
    if (!clientId) {
      log.error("WORKOS_CLIENT_ID environment variable is not set");
      return null;
    }

    const authentication = await catchServiceError(
      workosApi.authenticateWithPassword({
        clientId,
        email: user.email,
        password: args.password,
      }),
      (failure) => {
        // A refusal can be the account's, such as MFA; anything else is ours
        const write = WORKOS_REFUSALS.has(failure.reason._tag)
          ? log.warn
          : log.error;
        write(
          "Set the first password, but could not sign in:",
          workosFailureSummary(failure)
        );
        return null;
      }
    );

    return authentication && toSignedIn(authentication);
  },
});

const sendVerificationEmail = async (ctx: ActionCtx, authId: string) => {
  const perMinute = await rateLimiter.limit(ctx, "resendEmailVerification", {
    key: authId,
  });

  if (!perMinute.ok) {
    throw new ConvexError({
      code: ERROR_CODE.RATE_LIMITED,
      limit: "resendEmailVerification" satisfies CodeLimit,
      message: `Too many attempts. Please try again in ${Math.ceil(perMinute.retryAfter / 1000)} seconds.`,
    });
  }

  const perHour = await rateLimiter.limit(
    ctx,
    "resendEmailVerificationMaxAttempts",
    { key: authId }
  );

  if (!perHour.ok) {
    throw new ConvexError({
      code: ERROR_CODE.RATE_LIMITED,
      limit: "resendEmailVerificationMaxAttempts" satisfies CodeLimit,
      message: `Too many attempts. Please try again in ${Math.ceil(perHour.retryAfter / 60_000)} minutes.`,
    });
  }

  await workosApi.sendVerificationEmail({ userId: authId });
};

export const resendVerificationEmailOnEmailChange = internalAction({
  args: {
    authId: v.string(),
  },
  handler: async (ctx, args) => {
    await catchServiceError(
      sendVerificationEmail(ctx, args.authId),
      (failure) => {
        log.error(
          "Failed to send a code after an email change:",
          loggableWorkosFailure(failure)
        );
        throw new ConvexError({
          code: AUTH_ERROR_CODE.SEND_VERIFICATION_EMAIL_FAILED,
          message: ERROR_MESSAGE.UNKNOWN,
        });
      }
    );
    return { success: true };
  },
});

const SIGN_IN_FAILED_MESSAGE = "Email or password is incorrect";

const SIGN_IN_UNAVAILABLE_MESSAGE =
  "We couldn't sign you in right now. Try again in a moment.";

// The sign-in refusals every account meets. Any other, such as a bad client
// id, Radar, SSO or MFA, is logged as an error, as it can be a setup fault.
const EXPECTED_SIGN_IN_REFUSALS: ReadonlySet<string> = new Set([
  "email_verification_required",
  "invalid_credentials",
]);

export const resendCodeAfterSignIn = internalAction({
  args: {
    email: v.string(),
    resend: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!args.resend) {
      return null;
    }

    try {
      const { data } = await workosApi.listUsers({ email: args.email });
      const [user] = data;

      if (user && !user.emailVerified) {
        await sendVerificationEmail(ctx, user.id);
      }
    } catch (error) {
      logCodeFailure(error, "Failed to send a code after sign-in:");
    }
    return null;
  },
  returns: v.null(),
});

export const authenticateWithPassword = action({
  args: {
    clientProof: clientProofArg,
    email: v.string(),
    password: v.string(),
  },
  // The action has no `returns` validator, so its result type is written here
  handler: async (ctx, args): Promise<AuthenticateResult> => {
    const email = args.email.toLowerCase().trim();
    const { clientId } = workosConfig();

    if (!clientId) {
      log.error("WORKOS_CLIENT_ID environment variable is not set");
      throw new ConvexError({
        code: AUTH_ERROR_CODE.AUTHENTICATION_FAILED,
        message: ERROR_MESSAGE.UNKNOWN,
      });
    }

    // Rate limit. This email's token is taken before WorkOS sees the
    // password, so concurrent attempts cannot pass on the same token.
    // Only a password WorkOS refuses keeps it, below.
    const byClient = await limitClient(ctx, "signInByClient", args.clientProof);
    const { ok, retryAfter } = byClient.ok
      ? await rateLimiter.limit(ctx, "signIn", { key: email })
      : byClient;

    if (!ok) {
      const minutes = Math.ceil(retryAfter / 60_000);
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        message: `Too many attempts. Please try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      });
    }

    const refundSignInToken = () =>
      rateLimiter.credit(ctx, "signIn", { key: email });

    const authentication = await catchServiceError(
      workosApi.authenticateWithPassword({
        clientId,
        email,
        password: args.password,
      }),
      async (failure) => {
        // An outage, a timeout, WorkOS's own rate limit or a refused client
        // id says nothing about the password, so it must not lock the account
        if (!isAboutThePerson(failure)) {
          await refundSignInToken();
          log.error(
            "Password sign-in failed at WorkOS:",
            loggableWorkosFailure(failure)
          );
          throw new ConvexError({
            code: AUTH_ERROR_CODE.AUTHENTICATION_FAILED,
            message: SIGN_IN_UNAVAILABLE_MESSAGE,
          });
        }

        // WorkOS asks for verification only after a right password
        const code = workosErrorCode(failure);
        const verificationRequired = code === "email_verification_required";

        if (!EXPECTED_SIGN_IN_REFUSALS.has(code)) {
          log.error(
            "WorkOS refused a password sign-in:",
            workosFailureSummary(failure)
          );
        }

        // Every answer about the account takes the same steps and gets the
        // same error. The scheduled action emails a new code only to an
        // unverified account with the right password, after this answer.
        await ctx.scheduler.runAfter(
          0,
          internal.auth.actions.resendCodeAfterSignIn,
          { email, resend: verificationRequired }
        );
        throw new ConvexError({
          code: AUTH_ERROR_CODE.AUTHENTICATION_FAILED,
          message: SIGN_IN_FAILED_MESSAGE,
        });
      }
    );

    await refundSignInToken();
    return toSignedIn(authentication);
  },
});

export const requestPasswordReset = action({
  args: {
    clientProof: clientProofArg,
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const email = args.email.toLowerCase().trim();

    const { limit, ok, retryAfter } = await limitClientAndEmail(
      ctx,
      { client: "passwordResetByClient", email: "passwordReset" },
      args.clientProof,
      email
    );

    if (!ok) {
      const minutes = Math.ceil(retryAfter / 60_000);
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        // The same words for every email, so they tell nothing of its account
        message:
          limit === "passwordReset"
            ? `Check your email for the latest reset link, or try again in ${minutes} minutes.`
            : `Too many password reset attempts. Please try again in ${minutes} minutes.`,
      });
    }

    await ctx.scheduler.runAfter(0, internal.auth.actions.createPasswordReset, {
      email,
    });

    return { success: true };
  },
});

export const createPasswordReset = internalAction({
  args: {
    email: v.string(),
  },
  handler: async (_ctx, args) => {
    try {
      const { data } = await workosApi.listUsers({ email: args.email });

      if (data.length > 0) {
        await workosApi.createPasswordReset({ email: args.email });
      }
    } catch (error) {
      if (!(error instanceof ExternalServiceError)) {
        throw error;
      }
      log.error(
        "Failed to create password reset:",
        loggableWorkosFailure(error)
      );
    }
    return null;
  },
});

const RESET_LINK_DEAD_MESSAGE =
  "This reset link no longer works. Use Forgot password on the sign-in page to get a new one.";

// The SDK gives no code of its own for a dead reset link, so a code that names
// the token or its expiry is taken as one. WorkOS's codes for an expired, used
// or unknown token are unconfirmed, and so are the ones the tests use.
const RESET_LINK_CODE = /token|expired/u;

const isDeadResetLink = (failure: ExternalServiceError) =>
  failure.reason._tag === "Refused" &&
  (failure.reason.status === 404 ||
    RESET_LINK_CODE.test(workosErrorCode(failure)));

export const resetPasswordWithToken = action({
  args: {
    clientProof: clientProofArg,
    newPassword: v.string(),
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const { ok, retryAfter } = await limitClient(
      ctx,
      "resetPasswordByClient",
      args.clientProof
    );

    if (!ok) {
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        message: `Too many password reset attempts. Please try again in ${Math.ceil(retryAfter / 60_000)} minutes.`,
      });
    }

    // The token's account is unknown until WorkOS answers, so WorkOS alone
    // checks that the password does not contain the email
    if (!(await meetsPasswordPolicy(undefined, args.newPassword))) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.RESET_PASSWORD_FAILED,
        message: PASSWORD_REFUSAL_MESSAGE,
      });
    }

    const { user } = await catchServiceError(
      workosApi.resetPassword({
        newPassword: args.newPassword,
        token: args.token,
      }),
      (failure) => {
        if (!isRefusedRequest(failure)) {
          log.error(
            "Failed to reset a password:",
            loggableWorkosFailure(failure)
          );
          throw new ConvexError({
            code: AUTH_ERROR_CODE.RESET_PASSWORD_FAILED,
            message: ERROR_MESSAGE.UNKNOWN,
          });
        }
        if (isDeadResetLink(failure)) {
          throw new ConvexError({
            code: AUTH_ERROR_CODE.RESET_PASSWORD_FAILED,
            message: RESET_LINK_DEAD_MESSAGE,
          });
        }
        // A 422 is WorkOS's password policy. Any other refusal is taken as the
        // password's too, and logged, as it could be the link's.
        if (failure.reason.status !== 422) {
          log.warn(
            "WorkOS refused a password reset:",
            workosFailureSummary(failure)
          );
        }
        throw new ConvexError({
          code: AUTH_ERROR_CODE.RESET_PASSWORD_FAILED,
          message: PASSWORD_REFUSAL_MESSAGE,
        });
      }
    );

    // The account has a password now, so a set-password token made before the
    // reset must not replace it
    await ctx.runMutation(internal.auth.actions.claimPendingPassword, {
      authId: user.id,
    });

    return { success: true };
  },
});

// A refused account is due again half a day after its run started: after
// this run, and before the next daily one, which then takes it again.
const CLEANUP_RETRY_MS = 12 * 60 * 60 * 1000;

export const takeDueSignUpCleanups = internalMutation({
  args: { limit: v.number(), now: v.number() },
  handler: async (ctx, args) => {
    const due = await ctx.db
      .query("pendingPasswords")
      .withIndex("by_state_and_cleanupAt", (q) =>
        q.eq("state", "unverified").lte("cleanupAt", args.now)
      )
      .take(args.limit);
    return due.map(({ authId }) => authId);
  },
  returns: v.array(v.string()),
});

export const confirmSignUpCleanup = internalMutation({
  args: { authId: v.string(), now: v.number() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);
    if (pending?.state !== "unverified" || pending.cleanupAt > args.now) {
      return "keep";
    }
    if (await isAccountInUse(ctx, args.authId)) {
      await confirmAccount(ctx, pending);
      return "inUse";
    }
    return "delete";
  },
  returns: v.union(v.literal("delete"), v.literal("inUse"), v.literal("keep")),
});

export const settleSignUpCleanup = internalMutation({
  args: {
    authId: v.string(),
    outcome: v.union(v.literal("inUse"), v.literal("gone")),
  },
  handler: async (ctx, args) => {
    if (args.outcome === "gone") {
      await removeDeletedUser(ctx, args.authId);
      return null;
    }
    const pending = await findPendingPassword(ctx, args.authId);
    if (pending) {
      await confirmAccount(ctx, pending);
    }
    return null;
  },
  returns: v.null(),
});

export const postponeSignUpCleanup = internalMutation({
  args: { authId: v.string(), runStartedAt: v.number() },
  handler: async (ctx, args) => {
    const pending = await findPendingPassword(ctx, args.authId);
    if (
      pending?.state === "unverified" &&
      pending.cleanupAt <= args.runStartedAt
    ) {
      await ctx.db.patch(pending._id, {
        cleanupAt: args.runStartedAt + CLEANUP_RETRY_MS,
      });
    }
    return null;
  },
  returns: v.null(),
});

const cleanupCounts = v.object({
  checked: v.number(),
  deleted: v.number(),
  failed: v.number(),
  gone: v.number(),
  inUse: v.number(),
  verified: v.number(),
});

type CleanupCounts = typeof cleanupCounts.type;

type CleanupOutcome =
  | { readonly counted: Exclude<keyof CleanupCounts, "checked"> | undefined }
  | { readonly stoppedBy: ExternalServiceError };

const describeCleanup = (counts: CleanupCounts) =>
  `Cleaned up unverified sign-ups: checked=${counts.checked} deleted=${counts.deleted} verified=${counts.verified} inUse=${counts.inUse} gone=${counts.gone} failed=${counts.failed}`;

const cleanupFailure = async (
  ctx: ActionCtx,
  authId: string,
  now: number,
  failure: ExternalServiceError
): Promise<CleanupOutcome> => {
  if (!isRefusedRequest(failure)) {
    return { stoppedBy: failure };
  }
  if (failure.reason.status === 404) {
    await ctx.runMutation(internal.auth.actions.settleSignUpCleanup, {
      authId,
      outcome: "gone",
    });
    return { counted: "gone" };
  }
  log.warn(
    "WorkOS refused the cleanup of an unverified sign-up:",
    workosFailureSummary(failure)
  );
  await ctx.runMutation(internal.auth.actions.postponeSignUpCleanup, {
    authId,
    runStartedAt: now,
  });
  return { counted: "failed" };
};

const cleanUpSignUp = async (
  ctx: ActionCtx,
  authId: string,
  now: number
): Promise<CleanupOutcome> =>
  await catchServiceError(
    (async (): Promise<CleanupOutcome> => {
      const user = await workosApi.getUser(authId);
      // A person who signed in with another method, such as Google, can
      // still have an unverified email
      if (user.emailVerified || user.lastSignInAt !== null) {
        await ctx.runMutation(internal.auth.actions.settleSignUpCleanup, {
          authId,
          outcome: "inUse",
        });
        return { counted: user.emailVerified ? "verified" : "inUse" };
      }
      const decision = await ctx.runMutation(
        internal.auth.actions.confirmSignUpCleanup,
        { authId, now }
      );
      if (decision !== "delete") {
        return { counted: decision === "inUse" ? "inUse" : undefined };
      }
      await workosApi.deleteUser(authId);
      // The user.deleted webhook removes the same, so whichever comes second
      // finds nothing left
      await ctx.runMutation(internal.auth.actions.settleSignUpCleanup, {
        authId,
        outcome: "gone",
      });
      return { counted: "deleted" };
    })(),
    (failure) => cleanupFailure(ctx, authId, now, failure)
  );

export const cleanupUnverifiedSignUps = internalAction({
  args: { counts: v.optional(cleanupCounts) },
  handler: async (ctx, args) => {
    const counts = {
      ...(args.counts ?? {
        checked: 0,
        deleted: 0,
        failed: 0,
        gone: 0,
        inUse: 0,
        verified: 0,
      }),
    };
    const now = Date.now();
    const due = await ctx.runMutation(
      internal.auth.actions.takeDueSignUpCleanups,
      { limit: SIGN_UP_CLEANUP_BATCH_SIZE, now }
    );

    for (const authId of due) {
      counts.checked += 1;
      const outcome = await cleanUpSignUp(ctx, authId, now);
      if ("stoppedBy" in outcome) {
        counts.failed += 1;
        log.error(
          `${describeCleanup(counts)}; stopped at WorkOS:`,
          loggableWorkosFailure(outcome.stoppedBy)
        );
        return null;
      }
      if (outcome.counted !== undefined) {
        counts[outcome.counted] += 1;
      }
    }

    if (due.length === SIGN_UP_CLEANUP_BATCH_SIZE) {
      await ctx.scheduler.runAfter(
        0,
        internal.auth.actions.cleanupUnverifiedSignUps,
        { counts }
      );
      return null;
    }
    log.info(describeCleanup(counts));
    return null;
  },
  returns: v.null(),
});
