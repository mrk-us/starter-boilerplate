"use client";

import { toDisplayError, tryCatch } from "@repo/shared/utils";
import { Button, ConfirmDialog } from "@repo/ui/components";

import {
  useCancelSubscription,
  useSubscription,
} from "@/features/billing/hooks";

export const CancelSubscription = () => {
  const { state } = useSubscription();
  const { cancel } = useCancelSubscription();

  if (state !== "active") {
    return null;
  }

  const handleCancel = async () => {
    // Cancel at end of period (not immediately)
    const { cause, error } = await tryCatch(cancel(false));

    if (error) {
      throw toDisplayError(cause);
    }
  };

  return (
    <div className="border-border mt-6 border-t pt-6">
      <ConfirmDialog
        cancelLabel="Keep Subscription"
        confirmLabel="Yes, Cancel"
        description="Your subscription will remain active until the end of your current billing period. After that, you'll be downgraded to the Free plan. You can resubscribe at any time."
        onConfirm={handleCancel}
        title="Cancel your subscription?"
        trigger={
          <Button size="sm" variant="destructive">
            Cancel Subscription
          </Button>
        }
      />
    </div>
  );
};
