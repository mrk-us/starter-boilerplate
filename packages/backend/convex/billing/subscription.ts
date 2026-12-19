import type { UserSubscription } from "./types";

type SubscriptionPhase = "access" | "ended" | "incomplete" | "paymentDue";

const PHASE_BY_STRIPE_STATUS = new Map<string, SubscriptionPhase>([
  ["active", "access"],
  ["trialing", "access"],
  // No Pro access, but the customer can still fix the payment
  ["past_due", "paymentDue"],
  ["paused", "paymentDue"],
  ["unpaid", "paymentDue"],
  // Waits for its first payment, and expires by itself
  ["incomplete", "incomplete"],
  // Can no longer charge the customer
  ["canceled", "ended"],
  ["incomplete_expired", "ended"],
]);

export const subscriptionPhase = (
  stripeStatus: string
): SubscriptionPhase | "unknown" =>
  PHASE_BY_STRIPE_STATUS.get(stripeStatus) ?? "unknown";

export const canStillCharge = ({ status }: { readonly status: string }) =>
  subscriptionPhase(status) !== "ended";

export const subscribedState = ({
  cancelAtPeriodEnd,
  status,
}: {
  readonly cancelAtPeriodEnd: boolean;
  readonly status: string;
}) => {
  if (subscriptionPhase(status) !== "access") {
    return "paymentDue";
  }
  return cancelAtPeriodEnd ? "cancelling" : "active";
};

export const hasProAccess = ({
  state,
}: {
  readonly state: UserSubscription["state"] | "loading";
}) => state === "active" || state === "cancelling";
