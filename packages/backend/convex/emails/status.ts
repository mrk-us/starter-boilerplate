import type { EmailStatus } from "convex-cloudflare-email";

export const outcome = (email: EmailStatus, recipient: string) => {
  if (email.status !== "sent") {
    return email.status;
  }
  const matches = (address: string) =>
    address.toLowerCase() === recipient.toLowerCase();
  if (email.result?.permanentBounces.some(matches)) {
    return "bounced";
  }
  if (email.result?.suppressedRecipients.some(matches)) {
    return "suppressed";
  }
  if (email.result?.delivered.some(matches)) {
    return "delivered";
  }
  if (email.result?.queued.some(matches)) {
    return "queued";
  }
  return "unknown";
};
