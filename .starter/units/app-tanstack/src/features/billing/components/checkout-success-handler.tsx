import { convexQuery, useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage } from "@repo/shared";
import { Button } from "@repo/ui/components";
import { Spinner } from "@repo/ui/components/spinner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

const Progress = ({ label }: { label: string }) => (
  <>
    <Spinner className="text-primary size-8" />
    <p className="text-muted-foreground">{label}</p>
  </>
);

/**
 * Handles post-checkout subscription sync. When the pre-checkout hash from the
 * URL differs from the current one, the webhook already updated the state, so
 * it redirects at once; when they match, it checks Stripe first. See
 * https://raw.githubusercontent.com/t3dotgg/stripe-recommendations/refs/heads/main/README.md
 */
export const CheckoutSuccessHandler = () => {
  const navigate = useNavigate();
  const { preCheckoutHash } = useSearch({
    from: "/_authenticated/_setup-complete/account/billing/checkout-success",
  });

  const [redirecting, setRedirecting] = useState(false);
  const hasStartedRef = useRef(false);

  const { data: currentHash } = useQuery({
    ...convexQuery(api.billing.queries.getSubscriptionHash, {}),
    // A failed read has no hash to compare, so the error page shows it.
    throwOnError: true,
  });

  const {
    data: syncResult,
    error: syncError,
    isPending: isSyncing,
    mutate: syncFromStripe,
  } = useMutation({
    mutationFn: useConvexAction(api.billing.actions.syncSubscriptionFromStripe),
  });

  const goToBilling = useCallback(() => {
    setRedirecting(true);
    navigate({ replace: true, to: "/account/billing" });
  }, [navigate]);

  // Callbacks given to `mutate` skip a check that finishes after the person
  // left this page.
  const verifyWithStripe = useCallback(() => {
    syncFromStripe(
      {},
      {
        // A failed check stays on this page: the billing page would show the
        // plan from before the payment until the webhook arrives. Without an
        // active subscription the billing page shows what Stripe has.
        onSuccess: (result) => {
          if (result.success) {
            goToBilling();
          }
        },
      }
    );
  }, [syncFromStripe, goToBilling]);

  useEffect(() => {
    // The hash query can update again while the check runs; it runs once.
    if (currentHash === undefined || hasStartedRef.current) {
      return;
    }
    hasStartedRef.current = true;

    // A link without the pre-checkout hash has nothing to compare, and a
    // changed hash means the webhook already updated the subscription.
    if (!preCheckoutHash || currentHash !== preCheckoutHash) {
      // oxlint-disable-next-line react/set-state-in-effect -- the redirect status reports the navigation this effect starts once the subscription hash loads.
      goToBilling();
      return;
    }

    verifyWithStripe();
  }, [currentHash, preCheckoutHash, goToBilling, verifyWithStripe]);

  let error: string | null = null;
  if (syncError) {
    error = getErrorMessage(syncError);
  } else if (syncResult?.success === false) {
    error = "We could not confirm your subscription with Stripe";
  }

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="flex flex-col items-center gap-2">
        {redirecting && <Progress label="Redirecting to billing..." />}
        {!redirecting && isSyncing && (
          <Progress label="Confirming with Stripe..." />
        )}
        {!(redirecting || isSyncing || error) && (
          <Progress label="Verifying your subscription..." />
        )}
        {!redirecting && error && (
          <>
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
            <p className="text-muted-foreground text-sm">
              If you paid, your plan updates within a few minutes.
            </p>
            <div className="mt-2 flex gap-2">
              <Button onClick={verifyWithStripe} variant="default">
                Try again
              </Button>
              <Button onClick={goToBilling} variant="outline">
                Go to billing
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
