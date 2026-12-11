import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";
import { getConfig } from "@workos/authkit-session";
import { authkitMiddleware } from "@workos/authkit-tanstack-react-start";

import { OAUTH_ERROR_REDIRECT } from "@/features/auth/return-path";
import { limitSessionCookies } from "@/features/auth/server/session-cookie";

// Registering our own request middleware opts the app out of the CSRF
// middleware Start applies by default, so it has to be added back explicitly.
// It must run before AuthKit so cross-site requests are rejected before any
// session work happens.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// AuthKit's middleware appends the refreshed incoming session after the
// handler's own session cookie, so only the handler's is kept. AuthKit also
// queues the session before the OAuth callback's onSuccess runs, so the
// failure redirect keeps none.
const keepHandlerSession = createMiddleware().server(async ({ next }) => {
  // oxlint-disable-next-line node/callback-return -- TanStack's `next` resolves to the downstream response, which this middleware rewrites before returning it.
  const result = await next();
  const { response } = result;
  const isOAuthFailure =
    response.status === 302 &&
    response.headers.get("Location") === OAUTH_ERROR_REDIRECT;

  return {
    ...result,
    response: limitSessionCookies(
      response,
      getConfig("cookieName"),
      isOAuthFailure ? 0 : 1
    ),
  };
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware, keepHandlerSession, authkitMiddleware()],
}));
