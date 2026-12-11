import { createServerFn } from "@tanstack/react-start";
import { getAuthorizationUrl } from "@workos/authkit-tanstack-react-start";

import { getReturnPath } from "../return-path";

const GOOGLE_OAUTH_PROVIDER = "GoogleOAuth";

/**
 * `getAuthorizationUrl` writes the PKCE verifier cookie that `/callback`
 * checks, so call this only when the browser is about to be redirected. It
 * takes no screen hint because WorkOS rejects one for a social provider.
 */
export const getGoogleOAuthAuthorizationUrl = createServerFn({
  method: "POST",
})
  .validator(getReturnPath)
  .handler(async ({ data }) => {
    const authorizationUrl = new URL(
      await getAuthorizationUrl({ data: { state: data } })
    );
    authorizationUrl.searchParams.set("provider", GOOGLE_OAUTH_PROVIDER);

    return authorizationUrl.toString();
  });
