"use client";

import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import type { StripePriceLookupKey } from "@repo/backend/convex/billing/types";
import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

interface CheckoutOptions {
  priceLookupKey: StripePriceLookupKey;
  successUrl?: string;
}

/**
 * Get the default checkout success URL.
 * Uses /account/billing/checkout-success for post-checkout subscription verification.
 */
const getDefaultSuccessUrl = (): string =>
  `${window.location.origin}/account/billing/checkout-success`;

/**
 * Checkout with Stripe
 */
export const useCheckout = () => {
  const { isLeaving, leavePage } = useLeavePage();
  const generateCheckoutLink = useConvexAction(
    api.billing.actions.generateCheckoutLink
  );

  const { mutate, isPending, error } = useMutation({
    mutationFn: async ({ priceLookupKey, successUrl }: CheckoutOptions) => {
      const { url } = await generateCheckoutLink({
        priceLookupKey,
        successUrl: successUrl ?? getDefaultSuccessUrl(),
      });
      return { url };
    },
    onError: (err) => {
      console.error("Checkout failed:", getErrorMessage(err));
    },
    onSuccess: ({ url }) => leavePage(url),
  });

  return {
    checkout: mutate,
    error: error ? getErrorMessage(error) : null,
    isPending: isPending || isLeaving,
  };
};
