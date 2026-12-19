import { httpRouter } from "convex/server";

import { authKit } from "./auth/index";
import { handleResendWebhook } from "./emails/index";

const http = httpRouter();

authKit.registerRoutes(http);

http.route({
  handler: handleResendWebhook,
  method: "POST",
  path: "/resend/webhooks",
});

export default http;
