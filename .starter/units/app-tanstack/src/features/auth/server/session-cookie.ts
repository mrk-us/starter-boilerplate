/**
 * Keeps at most `limit` of a response's session cookies, in order, and every
 * other cookie. AuthKit's middleware appends the refreshed incoming session
 * after the handler's, so when a handler signs in, signs out or switches
 * accounts, a later session cookie would bring the previous session back.
 */
export const limitSessionCookies = (
  response: Response,
  cookieName: string,
  limit: number
) => {
  const sessionCookiePrefix = `${cookieName}=`;
  const cookies = response.headers.getSetCookie();
  const sessionCookies = cookies.filter((cookie) =>
    cookie.startsWith(sessionCookiePrefix)
  );

  if (sessionCookies.length <= limit) {
    return response;
  }

  const keptSessionCookies = new Set(sessionCookies.slice(0, limit));
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  for (const cookie of cookies) {
    if (
      !cookie.startsWith(sessionCookiePrefix) ||
      keptSessionCookies.has(cookie)
    ) {
      headers.append("Set-Cookie", cookie);
    }
  }

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
};
