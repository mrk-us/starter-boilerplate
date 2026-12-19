import { registerRoutes } from "@convex-dev/stripe";
import { httpRouter } from "convex/server";

import { components } from "./_generated/api";
import { authKit } from "./auth/index";
import { STRIPE_API_VERSION } from "./billing/constants";
import { onStripeEvent, stripeEventHandlers } from "./billing/events";
import { handleResendWebhook } from "./emails/index";

const http = httpRouter();

authKit.registerRoutes(http);

http.route({
  handler: handleResendWebhook,
  method: "POST",
  path: "/resend/webhooks",
});

registerRoutes(http, components.stripe, {
  apiVersion: STRIPE_API_VERSION,
  events: stripeEventHandlers,
  onEvent: onStripeEvent,
  webhookPath: "/stripe/webhooks",
});

export default http;
