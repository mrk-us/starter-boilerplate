import { convexQuery, useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { Button } from "@repo/ui/components";
import { Spinner } from "@repo/ui/components/spinner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";

import { checkoutConfirmation } from "@/features/billing/checkout-confirmation";

const Progress = ({ label }: { label: string }) => (
  <>
    <Spinner className="text-primary size-8" />
    <p className="text-muted-foreground">{label}</p>
  </>
);

const PROGRESS_LABEL = {
  confirmed: "Redirecting to billing...",
  confirming: "Confirming with Stripe...",
  loading: "Verifying your subscription...",
  unconfirmed: "Verifying your subscription...",
} as const;

/**
 * Handles post-checkout subscription sync. When the webhook has not updated
 * the subscription yet, it checks Stripe before it goes to the billing page. See
 * https://raw.githubusercontent.com/t3dotgg/stripe-recommendations/refs/heads/main/README.md
 */
export const CheckoutSuccessHandler = () => {
  const navigate = useNavigate();
  const { preCheckoutHash } = useSearch({
    from: "/_authenticated/_setup-complete/account/billing/checkout-success",
  });

  const { data: currentHash } = useQuery({
    ...convexQuery(api.billing.queries.getSubscriptionHash, {}),
    // A failed read has no hash to compare, so the error page shows it.
    throwOnError: true,
  });

  const check = useMutation({
    mutationFn: useConvexAction(api.billing.actions.syncSubscriptionFromStripe),
  });
  const { mutate: checkWithStripe } = check;

  const confirmation = checkoutConfirmation({
    check,
    currentHash,
    preCheckoutHash,
  });
  const { state } = confirmation;

  const goToBilling = useCallback(() => {
    navigate({ replace: true, to: "/account/billing" });
  }, [navigate]);

  useEffect(() => {
    if (state === "unconfirmed") {
      checkWithStripe({});
    } else if (state === "confirmed") {
      goToBilling();
    }
  }, [state, checkWithStripe, goToBilling]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="flex flex-col items-center gap-2">
        {confirmation.state === "failed" ? (
          <>
            <p className="text-destructive text-sm" role="alert">
              {confirmation.message}
            </p>
            <p className="text-muted-foreground text-sm">
              If you paid, your plan updates within a few minutes.
            </p>
            <div className="mt-2 flex gap-2">
              <Button onClick={() => checkWithStripe({})} variant="default">
                Try again
              </Button>
              <Button onClick={goToBilling} variant="outline">
                Go to billing
              </Button>
            </div>
          </>
        ) : (
          <Progress label={PROGRESS_LABEL[confirmation.state]} />
        )}
      </div>
    </div>
  );
};
