/**
 * Stripe's API, through its SDK. The SDK aborts an attempt after 80 s and
 * retries a lost connection and the answers Stripe marks retryable twice, with
 * an idempotency key on every POST, so nothing here retries. A write that still
 * fails as Unavailable may have applied.
 */
import { ConvexError } from "convex/values";
import { Stripe } from "stripe";

import { readEnv } from "../env";
import { ERROR_CODE, ERROR_MESSAGE } from "../errors/constants";
import { describeDetails, log } from "../log";
import { ExternalServiceError, reasonForStatus } from "../services";
import type { ExternalServiceReason } from "../services";
import { STRIPE_API_VERSION } from "./constants";

// Prefixes of the secret and restricted keys Stripe makes in test mode
const TEST_KEY_PREFIXES = ["sk_test_", "rk_test_"];

/**
 * The customer's page in the Stripe dashboard, under /test when the
 * deployment's key is a test key. Only that one fact about the key is read.
 */
export const stripeCustomerDashboardUrl = (stripeCustomerId: string) => {
  const key = readEnv("STRIPE_SECRET_KEY");
  const testMode = TEST_KEY_PREFIXES.some((prefix) => key?.startsWith(prefix));
  return `https://dashboard.stripe.com/${testMode ? "test/" : ""}customers/${encodeURIComponent(stripeCustomerId)}`;
};

/**
 * Why a Stripe request failed. Stripe reports some rate limits as a 400
 * with the code `rate_limit`, so the SDK's error type decides those.
 */
const reasonFor = (cause: unknown): ExternalServiceReason => {
  if (
    !(cause instanceof Stripe.errors.StripeError) ||
    cause.statusCode === undefined
  ) {
    return { _tag: "Unavailable" };
  }
  const seconds = Number(cause.headers?.["retry-after"]);
  return reasonForStatus(
    cause instanceof Stripe.errors.StripeRateLimitError
      ? 429
      : cause.statusCode,
    Number.isNaN(seconds) ? undefined : seconds
  );
};

/**
 * Run one Stripe request, including one the Stripe component sends with the
 * deployment's key, and reject with an ExternalServiceError when it fails.
 */
export const callStripe = async <A>(
  operation: string,
  run: () => Promise<A>
): Promise<A> => {
  try {
    return await run();
  } catch (error) {
    throw new ExternalServiceError(
      error instanceof Stripe.errors.StripeError && error.statusCode
        ? `Stripe answered HTTP ${error.statusCode}`
        : `Stripe didn't answer (${error instanceof Error ? error.message : String(error)})`,
      { cause: error, operation, reason: reasonFor(error) }
    );
  }
};

/**
 * Whether Stripe refused an update as it refuses any update but metadata on an
 * incomplete subscription: an invalid request with HTTP 400 and no error code.
 * Stripe has codes for its other refusals of a subscription update, such as
 * one that was canceled.
 */
export const isIncompleteSubscriptionRefusal = (error: ExternalServiceError) =>
  error.reason._tag === "Refused" &&
  error.reason.status === 400 &&
  error.cause instanceof Stripe.errors.StripeInvalidRequestError &&
  error.cause.code === undefined;

/** Every item of an SDK list, across all of its pages. */
const allItems = async <A>(items: AsyncIterable<A>) => {
  const all: A[] = [];
  for await (const item of items) {
    all.push(item);
  }
  return all;
};

const request =
  <Args extends readonly unknown[], A>(
    operation: string,
    send: (client: Stripe, ...args: Args) => Promise<A>
  ) =>
  async (...args: Args): Promise<A> => {
    const key = readEnv("STRIPE_SECRET_KEY");
    if (key === undefined) {
      throw new ExternalServiceError("STRIPE_SECRET_KEY is not set", {
        operation,
        reason: { _tag: "NotConfigured" },
      });
    }
    const client = new Stripe(key, { apiVersion: STRIPE_API_VERSION });
    return await callStripe(operation, () => send(client, ...args));
  };

/** The Stripe operations the backend uses, one request each. */
export const stripeApi = {
  cancelSubscription: request("cancelSubscription", (client, id: string) =>
    client.subscriptions.cancel(id)
  ),
  /** Cancel at the end of the billing period, so access lasts until then. */
  cancelSubscriptionAtPeriodEnd: request(
    "cancelSubscriptionAtPeriodEnd",
    (client, id: string) =>
      client.subscriptions.update(id, { cancel_at_period_end: true })
  ),
  createPortalSession: request(
    "createPortalSession",
    (client, params: Stripe.BillingPortal.SessionCreateParams) =>
      client.billingPortal.sessions.create(params)
  ),
  expireCheckoutSession: request(
    "expireCheckoutSession",
    (client, id: string) => client.checkout.sessions.expire(id)
  ),
  /** Reads every page, so a full first page cannot hide the rest. */
  listCheckoutSessions: request(
    "listCheckoutSessions",
    (client, params: Stripe.Checkout.SessionListParams) =>
      allItems(client.checkout.sessions.list(params))
  ),
  listPrices: request("listPrices", (client, params: Stripe.PriceListParams) =>
    client.prices.list(params)
  ),
  /** Reads every page, so a full first page cannot hide the rest. */
  listSubscriptions: request(
    "listSubscriptions",
    (client, params: Stripe.SubscriptionListParams) =>
      allItems(client.subscriptions.list(params))
  ),
};

const retryIn = (seconds: number | undefined) => {
  if (seconds === undefined) {
    return "in a moment";
  }
  const whole = Math.max(1, seconds);
  return `in ${whole} ${whole === 1 ? "second" : "seconds"}`;
};

/**
 * What a person reads for each reason. The error's own message and cause can
 * hold request details, so they stay out.
 */
const MESSAGES: Readonly<
  Record<Exclude<ExternalServiceReason["_tag"], "RateLimited">, string>
> = {
  InvalidCredentials:
    "We could not connect to Stripe. Try again later, or contact support if this continues.",
  InvalidResponse: "Stripe sent an answer we could not read. Try again later.",
  // The deployment lacks the key, which a person cannot fix
  NotConfigured: ERROR_MESSAGE.UNKNOWN,
  PermissionDenied:
    "Stripe did not allow this request. Contact support if this continues.",
  Refused:
    "Stripe could not complete this request. Try again, or contact support if this continues.",
  Unavailable: "Stripe did not answer. Try again in a few minutes.",
};

const messageFor = (reason: ExternalServiceReason) =>
  reason._tag === "RateLimited"
    ? `Stripe is busy. Try again ${retryIn(reason.retryAfterSeconds)}.`
    : MESSAGES[reason._tag];

/**
 * The `ConvexError` a billing action answers with for a Stripe failure, and a
 * warning that names the operation and reason it replaces, followed by the
 * failure with Stripe's own message, code and request id.
 */
export const stripeErrorToConvexError = (error: ExternalServiceError) => {
  log.warn(`stripe.${error.operation} failed: ${error.reason._tag}`, error);
  return new ConvexError({
    code:
      error.reason._tag === "RateLimited"
        ? ERROR_CODE.RATE_LIMITED
        : ERROR_CODE.UNKNOWN,
    message: messageFor(error.reason),
  });
};

// Keeps the stored summary and the alert short whatever Stripe's fields hold
const MAX_FAILURE_SUMMARY_LENGTH = 300;

/**
 * What failed, for the owner: the Stripe operation, the reason and the SDK
 * fields the logger prints, or only the class of an unexpected error. Messages
 * stay out, as they can hold the key or a customer's details.
 */
export const billingFailureSummary = (error: unknown) => {
  if (!(error instanceof ExternalServiceError)) {
    const kind = error instanceof Error ? error.constructor.name : typeof error;
    return `unexpected error (${kind}), see the function's log`;
  }
  const details =
    error.cause instanceof Error ? describeDetails(error.cause) : "";
  const summary = `stripe.${error.operation} failed: ${error.reason._tag}`;
  return (details === "" ? summary : `${summary} (${details})`).slice(
    0,
    MAX_FAILURE_SUMMARY_LENGTH
  );
};
