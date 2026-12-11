import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Section,
  Tailwind,
  Text,
} from "@react-email/components";
import { APP_NAME } from "@repo/config";

import { emailTailwindConfig } from "../tailwind-config";

interface BillingCleanupFailureEmailProps {
  attempts: number;
  authId: string;
  failedAt: string;
  // Absent when the failure could not be recorded, with its subscriptions
  failureId?: string;
  lastErrorSummary: string;
  stripeCustomerId: string;
  stripeCustomerUrl: string;
  subscriptionIds?: readonly string[];
}

const subscriptionsText = (subscriptionIds: readonly string[] | undefined) => {
  if (subscriptionIds === undefined) {
    return "Unknown, since the failure could not be recorded. Check the customer in Stripe.";
  }
  return subscriptionIds.length > 0
    ? subscriptionIds.join(", ")
    : `None stored in ${APP_NAME}. Check the customer in Stripe.`;
};

const Detail = ({ label, value }: { label: string; value: string }) => (
  <Text className="text-secondary m-0 mt-2 text-[14px]">
    <span className="text-primary font-medium">{label}:</span> {value}
  </Text>
);

export default function BillingCleanupFailureEmail({
  attempts,
  authId,
  failedAt,
  failureId,
  lastErrorSummary,
  stripeCustomerId,
  stripeCustomerUrl,
  subscriptionIds,
}: BillingCleanupFailureEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>
        Cancel the Stripe billing of customer {stripeCustomerId} by hand
      </Preview>
      <Tailwind config={emailTailwindConfig()}>
        <Body className="font-sans">
          <Container className="mx-auto px-0 py-5">
            <Section className="mt-0">
              <Heading className="text-primary mx-0 mb-8 p-0 text-[20px] font-medium">
                A deleted user may still be charged
              </Heading>
              <Text className="text-secondary text-[16px]">
                A user was deleted outside {APP_NAME}, such as in the WorkOS
                dashboard. {APP_NAME} tried {attempts}{" "}
                {attempts === 1 ? "time" : "times"} to cancel their Stripe
                billing and stopped, so the customer may still be charged.
              </Text>
            </Section>

            <Section className="mt-4">
              <Text className="text-primary m-0 text-[16px] font-medium">
                What to do
              </Text>
              <Text className="text-secondary m-0 mt-2 text-[16px]">
                1. Open the customer in Stripe, cancel every subscription that
                can still charge, and expire any open Checkout session.
              </Text>
              {failureId === undefined ? (
                <Text className="text-secondary m-0 mt-2 text-[16px]">
                  2. {APP_NAME} could not record this failure, so the Convex
                  dashboard has no record of it to resolve. Keep this email
                  until the billing is cancelled.
                </Text>
              ) : (
                <Text className="text-secondary m-0 mt-2 text-[16px]">
                  2. In the Convex dashboard, run
                  billing/mutations:resolveBillingCleanupFailure with failureId{" "}
                  {failureId}.
                </Text>
              )}
            </Section>

            <Section className="mt-4">
              <Link
                className="bg-primary inline-block rounded-lg px-6 py-3 text-[16px] font-medium text-white no-underline"
                href={stripeCustomerUrl}
              >
                Open customer {stripeCustomerId} in Stripe
              </Link>
            </Section>

            <Section className="border-border bg-card mt-6 rounded-2xl border p-4">
              <Detail label="Stripe customer" value={stripeCustomerId} />
              <Detail
                label="Subscriptions that can still charge"
                value={subscriptionsText(subscriptionIds)}
              />
              <Detail label="Deleted user (WorkOS ID)" value={authId} />
              <Detail label="Attempts" value={String(attempts)} />
              <Detail label="Stopped at" value={failedAt} />
              <Detail label="Last error" value={lastErrorSummary} />
              <Detail
                label="Failure record"
                value={failureId ?? "Not recorded, see the function's log"}
              />
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}
