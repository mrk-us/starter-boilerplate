"use client";

import { hasProAccess } from "@repo/backend/convex/billing/subscription";
import type { UserSubscription } from "@repo/backend/convex/billing/types";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components";

import { useSubscription } from "@/features/billing/hooks";

const formatDate = (dateString: string): string =>
  new Date(dateString).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const PLAN_COPY = {
  active: {
    badge: "Active",
    description: "You have access to all Pro features",
    variant: "default",
  },
  cancelling: {
    badge: "Cancelling",
    description: "You have access to all Pro features",
    variant: "destructive",
  },
  free: {
    badge: "Free",
    description: "Upgrade to Pro for more features",
    variant: "outline",
  },
  paymentDue: {
    badge: "Payment needed",
    description: "Update your payment method to get Pro features back",
    variant: "destructive",
  },
} as const;

const ProDetails = ({
  subscription: { currentPeriodEnd, state, stripeStatus },
}: {
  subscription: Exclude<UserSubscription, { state: "free" }>;
}) => {
  const isCancelling = state === "cancelling";

  return (
    <>
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">Status</span>
        <span className="font-medium capitalize">{stripeStatus}</span>
      </div>

      {currentPeriodEnd && (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">
            {isCancelling ? "Access until" : "Next billing date"}
          </span>
          <span className="font-medium">{formatDate(currentPeriodEnd)}</span>
        </div>
      )}

      {isCancelling && (
        <p className="mt-2 text-xs text-amber-500">
          {currentPeriodEnd
            ? `Your subscription will end on ${formatDate(currentPeriodEnd)}.`
            : "Your subscription will end at the end of the current billing period."}{" "}
          You can resubscribe anytime.
        </p>
      )}
    </>
  );
};

export const CurrentPlan = () => {
  const subscription = useSubscription();

  if (subscription.state === "loading") {
    return null;
  }

  const { badge, description, variant } = PLAN_COPY[subscription.state];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Current Plan</CardTitle>
          <Badge variant={variant}>{badge}</Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {subscription.state !== "free" && hasProAccess(subscription) && (
            <ProDetails subscription={subscription} />
          )}
        </div>
      </CardContent>
    </Card>
  );
};
