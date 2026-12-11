import { getErrorMessage } from "@repo/shared";

/** The check with Stripe, as `useMutation` reports it. */
type StripeCheck =
  | { status: "idle" | "pending" }
  | { error: unknown; status: "error" }
  | { data: { success: boolean }; status: "success" };

export type CheckoutConfirmation =
  | { state: "loading" }
  | { state: "unconfirmed" }
  | { state: "confirming" }
  | { message: string; state: "failed" }
  | { state: "confirmed" };

/**
 * Where a finished checkout stands. A subscription hash that differs from the
 * one before checkout means the webhook arrived, whatever the check says.
 */
export const checkoutConfirmation = ({
  check,
  currentHash,
  preCheckoutHash,
}: {
  check: StripeCheck;
  currentHash: string | null | undefined;
  preCheckoutHash: string | null | undefined;
}): CheckoutConfirmation => {
  if (currentHash === undefined) {
    return { state: "loading" };
  }
  // A link without the hash has nothing to compare
  if (!preCheckoutHash || currentHash !== preCheckoutHash) {
    return { state: "confirmed" };
  }
  switch (check.status) {
    case "idle": {
      return { state: "unconfirmed" };
    }
    case "pending": {
      return { state: "confirming" };
    }
    case "error": {
      return { message: getErrorMessage(check.error), state: "failed" };
    }
    case "success": {
      // The billing page would show the plan from before the payment until the
      // webhook arrives, so a check that could not finish stays here
      return check.data.success
        ? { state: "confirmed" }
        : {
            message: "We could not confirm your subscription with Stripe",
            state: "failed",
          };
    }
    default: {
      return check satisfies never;
    }
  }
};
