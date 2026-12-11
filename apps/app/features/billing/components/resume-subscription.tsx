"use client";

import { tryCatch } from "@repo/shared/utils";
import { Button } from "@repo/ui/components";

import {
  useReactivateSubscription,
  useSubscription,
} from "@/features/billing/hooks";

export const ResumeSubscription = () => {
  const { state } = useSubscription();
  const { reactivate, isPending, error } = useReactivateSubscription();

  if (state !== "cancelling") {
    return null;
  }

  return (
    <div className="border-border mt-6 space-y-2 border-t pt-6">
      <Button
        disabled={isPending}
        onClick={() => tryCatch(reactivate())}
        size="sm"
      >
        {isPending ? "Resuming..." : "Resume Subscription"}
      </Button>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
