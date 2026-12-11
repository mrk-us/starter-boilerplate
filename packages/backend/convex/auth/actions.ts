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

/**
 * Reject calls that skip the app server, then spend one token of this client.
 */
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

/**
 * The per-client limit stops one client. The per-email ceiling stops many
 * clients, which together can spend it and lock the email for everyone who
 * shares it, so the code step and its resend give holders of the emailed link
 * their own.
 */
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

/**
 * AuthKit action handler (required by WorkOS AuthKit component)
 */
export const { authKitAction } = authKit.actions({
  authentication: (_ctx, _action, response) =>
    Promise.resolve(response.allow()),
  userRegistration: (_ctx, _action, response) =>
    Promise.resolve(response.allow()),
});

/**
 * Create the signed-in user's record from their WorkOS profile.
 * The profile comes from WorkOS because billing and emails trust this email,
 * so a client must not be able to choose it.
 */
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

/**
 * Whether a password meets `PASSWORD_POLICY`, judged as WorkOS judges it. The
 * email rule ignores case, which is stricter than WorkOS; without an email,
 * WorkOS alone applies it. The zxcvbn dictionaries load only here, so other
 * auth actions do not pay for them.
 */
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

/** Exempt an account from the cleanup for good. */
const confirmAccount = async (
  ctx: MutationCtx,
  { _id, authId }: Doc<"pendingPasswords">
) => {
  await ctx.db.replace(_id, { authId, state: "confirmed" });
};

/** Mark an account that sign-up created without a password. */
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

/**
 * Put back the mark that `claimPendingPassword` removed, when WorkOS refused
 * the password. Only a verified account gets that far.
 */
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

/**
 * Give an account sign-up created another full life before the cleanup, as
 * sign-up is about to send it a new code. A verified account stays exempt.
 */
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

/**
 * Remove the mark, and answer whether it was there. Only the call that finds
 * it may set the first password, so two calls cannot both set one.
 */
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

/**
 * Exempt the mark of an account whose email is now verified from the cleanup,
 * and answer whether it has one. An account without a mark writes nothing.
 */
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

/**
 * Start sign-up with an email only, which is also how the code page asks for
 * a new code. The WorkOS lookup and every email run in a scheduled action, so
 * the response and its timing are the same whether or not the email has an
 * account. The emailed link's token only chooses the limit.
 */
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

/**
 * WorkOS's refusals: every 4xx but 401 and its own 429. At sign-in they are
 * about the credentials or the account, which they can tell apart, so they all
 * get one answer. Their text can repeat what was sent, such as the email. The
 * SDK makes a 401 only of a refused API key, so it is a fault of ours.
 */
const WORKOS_REFUSALS: ReadonlySet<string> = new Set([
  "PermissionDenied",
  "Refused",
]);

// OAuth refusals that name this deployment's client id, never the person.
const WORKOS_CLIENT_FAULTS: ReadonlySet<string> = new Set([
  "invalid_client",
  "unauthorized_client",
]);

/** Whether a failed WorkOS call says something about the person's input. */
const isAboutThePerson = (failure: ExternalServiceError) =>
  WORKOS_REFUSALS.has(failure.reason._tag) &&
  !WORKOS_CLIENT_FAULTS.has(workosOauthError(failure) ?? "");

/**
 * Whether WorkOS refused the request itself, as a 4xx but 401, 403 and 429. A
 * 403 is about what the API key may do, so it is a fault of ours here.
 */
const isRefusedRequest = (
  failure: ExternalServiceError
): failure is ExternalServiceError & {
  readonly reason: { readonly _tag: "Refused"; readonly status: number };
} => isAboutThePerson(failure) && failure.reason._tag === "Refused";

/** An account's limits on new codes, in the words the log uses. */
const CODE_LIMITS = {
  resendEmailVerification: "1 a minute",
  resendEmailVerificationMaxAttempts: "5 an hour",
} as const;

type CodeLimit = keyof typeof CODE_LIMITS;

/** The limit that stopped a new code, when one did. */
const codeLimitOf = (error: unknown) =>
  error instanceof ConvexError &&
  (error.data as { code?: unknown }).code === ERROR_CODE.RATE_LIMITED
    ? (error.data as { limit: CodeLimit }).limit
    : undefined;

/** Log why a scheduled action sent no code, and let a bug through. */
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

/**
 * Email the next step of sign-up. A new email gets an account without a
 * password and a code; an unverified account gets a new code; a verified
 * account gets the account-exists email, which leads to sign-in or a reset.
 */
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

/** A WorkOS failure at the code step that says nothing about the code */
const codeCheckUnavailable = (failure: ExternalServiceError) => {
  log.error("Failed to check a code:", workosFailureSummary(failure));
  return new ConvexError({
    code: AUTH_ERROR_CODE.EMAIL_VERIFICATION_FAILED,
    message: ERROR_MESSAGE.UNKNOWN,
  });
};

/**
 * Stands in for the account when the email has no pending verification, so
 * every wrong code costs one WorkOS call. WorkOS answers it as an unknown user.
 */
const NO_PENDING_VERIFICATION = "user_00000000000000000000000000";

/**
 * Check the emailed code for an email. A wrong code, an expired one, and an
 * email with no pending verification get the same error. A right code leads
 * to the password step for an account sign-up created without one, and to
 * sign-in for any other. The emailed link's token only chooses the limit.
 */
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

/**
 * Set the first password of an account that sign-up created, with the token
 * the right code earned, then sign the person in. It answers `null` when the
 * password is set but sign-in did not work, so the page sends them to sign in.
 */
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

/**
 * Ask WorkOS to email the account a new code, at most once a minute and 5
 * times an hour. A WorkOS failure passes through, for the caller to log.
 */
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

/**
 * Resend verification email on email change (internal). A failure fails the
 * job with the generic message, as Convex logs the error it throws.
 */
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

/**
 * After a failed sign-in, email a new code when WorkOS said the password was
 * right but the email is not verified, so the person can finish with the code.
 */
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

/**
 * Authenticate with email and password
 */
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

/**
 * Request password reset email. The WorkOS lookup and reset run in a scheduled
 * action, so the response and its timing are the same whether or not the
 * email has an account.
 */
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

/**
 * Create a WorkOS password reset when the email has an account. WorkOS then
 * sends the reset email through the AuthKit webhook.
 */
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

/**
 * Whether WorkOS refused the reset for its link: no such reset or account
 * (404), or a code about the token. Any other refusal is taken as the
 * password's, so a person is never told a working link is dead.
 */
const isDeadResetLink = (failure: ExternalServiceError) =>
  failure.reason._tag === "Refused" &&
  (failure.reason.status === 404 ||
    RESET_LINK_CODE.test(workosErrorCode(failure)));

/**
 * Reset password with token. Any string reaches WorkOS as a token, so each
 * client is limited before the call. WorkOS's text never reaches the person:
 * a refusal is of the link or the password, and anything else, such as an
 * outage, its own 429, a 401, a 403 or a refused client id, is our fault.
 */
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

/**
 * The marks of accounts the cleanup must check now, at most `limit`.
 */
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

/**
 * What to do with the account, read just before the delete: keep it when its
 * mark is no longer due, and exempt it for good when its owner got in.
 */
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

/**
 * Record what the cleanup found: a verified email or a sign-in exempts the
 * account for good, and an account gone from WorkOS loses everything the app
 * keeps for it, as the webhook would remove.
 */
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

/**
 * Leave a refused account for tomorrow's run. A date the run did not see, such
 * as a new code's, is later and stays, so a refusal never shortens a life.
 */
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

/**
 * What a WorkOS failure means for one account: gone (404), refused, which
 * leaves it for tomorrow, or a fault of WorkOS or ours, which stops the run.
 */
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

/**
 * Check one due account in WorkOS and delete it if its email is still
 * unverified and its owner never got in. The mark is read again after the
 * check, as a new code moves it before it is sent, so only a delete already
 * under way can meet a code.
 */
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

/**
 * Delete accounts sign-up created that stayed unverified for their lifetime,
 * one WorkOS call at a time. A full batch passes its counts to the next, and
 * the last logs one line. A fault of WorkOS or ours stops the run, and the
 * next day's run goes on from there.
 */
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
