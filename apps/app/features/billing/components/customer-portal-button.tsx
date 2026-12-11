"use client";

import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage } from "@repo/shared/utils";
import { Button } from "@repo/ui/components";
import type { buttonVariants } from "@repo/ui/components";
import { useMutation } from "@tanstack/react-query";
import type { VariantProps } from "class-variance-authority";

import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

interface CustomerPortalButtonProps {
  children: React.ReactNode;
  className?: string;
  size?: VariantProps<typeof buttonVariants>["size"];
  variant?: VariantProps<typeof buttonVariants>["variant"];
}

/**
 * A button that opens the Stripe Customer Portal for subscription management.
 */
export const CustomerPortalButton = ({
  children,
  variant = "outline",
  size = "sm",
  className,
}: CustomerPortalButtonProps) => {
  const { isLeaving, leavePage } = useLeavePage();
  const generatePortalUrl = useConvexAction(
    api.billing.actions.generateCustomerPortalUrl
  );

  const { mutate, isPending, error } = useMutation({
    mutationFn: async () => {
      const result = await generatePortalUrl({
        returnUrl: window.location.href,
      });
      // A new tab opened after this request can be blocked as a popup, because
      // the click no longer counts as the trigger. The portal's return link
      // comes back to this page.
      leavePage(result.url);
    },
    onError: (err) => {
      console.error("Failed to open customer portal:", getErrorMessage(err));
    },
  });

  const isBusy = isPending || isLeaving;

  return (
    <div className="flex w-full flex-col items-start gap-2">
      <Button
        className={className}
        disabled={isBusy}
        onClick={() => mutate()}
        size={size}
        variant={variant}
      >
        {isBusy ? "Loading..." : children}
      </Button>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {getErrorMessage(error)}
        </p>
      )}
    </div>
  );
};
