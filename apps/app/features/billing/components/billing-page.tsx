"use client";

import { hasProAccess } from "@repo/backend/convex/billing/subscription";
import { Label, Switch } from "@repo/ui/components";
import { cn } from "@repo/ui/lib/utils";
import { useState } from "react";

import { useSubscription } from "@/features/billing/hooks";
import { SectionSpinner } from "@/features/shared/components/section-spinner";

import { CancelSubscription } from "./cancel-subscription";
import { CurrentPlan } from "./current-plan";
import { FreePlanCard } from "./free-plan-card";
import { ManageSubscription } from "./manage-subscription";
import { ProPlanCard } from "./pro-plan-card";
import { ResumeSubscription } from "./resume-subscription";

export const BillingPage = () => {
  const subscription = useSubscription();

  const [isYearly, setIsYearly] = useState(true);

  // Show loading while subscription data loads
  if (subscription.state === "loading") {
    return <SectionSpinner />;
  }

  // A subscription that needs a payment gives no Pro access, but it is still the
  // user's plan, and a second checkout is refused.
  const hasSubscription = subscription.state !== "free";
  const chosenInterval = isYearly ? "year" : "month";

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-8 p-6">
      <div>
        <h1 className="text-xl font-medium">Billing</h1>
      </div>

      {/* Current Plan Section */}
      <section className="space-y-4">
        <ManageSubscription />

        <CurrentPlan />
        <CancelSubscription />
        <ResumeSubscription />
      </section>

      {hasProAccess(subscription) && (
        <section className="space-y-4">
          <div className="text-lg font-medium">This is a Pro feature</div>
        </section>
      )}

      {/* Available Plans Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">Plans</h2>

          {!hasSubscription && (
            <div className="flex items-center gap-2">
              <Label
                className={cn(
                  "text-sm",
                  isYearly ? "text-muted-foreground" : "text-foreground"
                )}
                htmlFor="billing-toggle"
              >
                Monthly
              </Label>
              <Switch
                checked={isYearly}
                id="billing-toggle"
                onCheckedChange={setIsYearly}
              />
              <Label
                className={cn(
                  "text-sm",
                  isYearly ? "text-foreground" : "text-muted-foreground"
                )}
                htmlFor="billing-toggle"
              >
                Yearly
              </Label>
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <FreePlanCard isCurrentPlan={!hasSubscription} />
          <ProPlanCard
            billingInterval={
              subscription.state === "free"
                ? chosenInterval
                : subscription.interval
            }
            isCurrentPlan={hasSubscription}
          />
        </div>
      </section>
    </main>
  );
};
