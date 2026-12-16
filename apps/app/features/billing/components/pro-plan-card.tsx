"use client";

import {
  STRIPE_PRICE_LOOKUP_KEY,
  SUBSCRIPTION_PRICING,
} from "@repo/backend/convex/billing/constants";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components";
import { cn } from "@repo/ui/lib/utils";

import { CheckoutButton } from "./checkout-button";

interface ProPlanCardProps {
  billingInterval: "month" | "year";
  isCurrentPlan: boolean;
}

const formatPrice = (cents: number): string =>
  new Intl.NumberFormat("en-US", {
    currency: "USD",
    minimumFractionDigits: 0,
    style: "currency",
  }).format(cents / 100);

export const ProPlanCard = ({
  isCurrentPlan,
  billingInterval,
}: ProPlanCardProps) => {
  const isYearly = billingInterval === "year";
  const price = isYearly
    ? SUBSCRIPTION_PRICING.PRO_YEARLY
    : SUBSCRIPTION_PRICING.PRO_MONTHLY;
  const monthlyEquivalent = isYearly
    ? SUBSCRIPTION_PRICING.PRO_YEARLY / 12
    : SUBSCRIPTION_PRICING.PRO_MONTHLY;
  const priceLookupKey = isYearly
    ? STRIPE_PRICE_LOOKUP_KEY.PRO_YEARLY
    : STRIPE_PRICE_LOOKUP_KEY.PRO_MONTHLY;

  return (
    <Card className={cn("relative", isCurrentPlan && "opacity-75")}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Pro</CardTitle>
          {isCurrentPlan && <Badge variant="outline">Current</Badge>}
        </div>
        <CardDescription>
          <div className="flex items-center">
            <span className="text-foreground text-2xl font-bold">
              {formatPrice(monthlyEquivalent)}
            </span>
            <span className="text-muted-foreground ms-1">/ mo</span>
          </div>

          {isYearly ? (
            <span className="text-muted-foreground text-xs">
              (billed yearly at {formatPrice(price)})
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">
              (billed monthly)
            </span>
          )}
        </CardDescription>
      </CardHeader>

      <CardFooter>
        {isCurrentPlan ? (
          <Button className="w-full" disabled variant="outline">
            Current Plan
          </Button>
        ) : (
          <CheckoutButton
            className="w-full"
            priceLookupKey={priceLookupKey}
            variant="default"
          >
            Upgrade to Pro
          </CheckoutButton>
        )}
      </CardFooter>
    </Card>
  );
};
