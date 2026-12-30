/** Reads the address the browser came back with. Signing in brings a token, connecting an account brings nothing. */
export function readReturn(url: string): { token?: string; error?: string } {
  const query = new Map(
    (url.split("?")[1] ?? "").split("&").map((pair) => {
      const [key, value = ""] = pair.split("=");
      return [key, decodeURIComponent(value)] as const;
    }),
  );
  const error = query.get("error");
  if (error) return { error };
  const signed = /session_token=([^;,]+)/.exec(query.get("cookie") ?? "")?.[1];
  // "token.signature": the app sends only the first part.
  return signed ? { token: decodeURIComponent(signed).split(".")[0] } : {};
}
