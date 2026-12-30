import { readReturn } from "./google";

it("reads who came back from the browser", () => {
  const cookie = "__Secure-better-auth.session_token=abc123.c2lnbmF0dXJl%2B%3D; Max-Age=7776000; Path=/; HttpOnly; Secure; SameSite=Lax, __Secure-better-auth.state=; Max-Age=0";
  expect(readReturn(`keel://signed-in?cookie=${encodeURIComponent(cookie)}`)).toEqual({ token: "abc123" });
});
it("reads what went wrong", () => {
  expect(readReturn("keel://signed-in?error=account_not_linked")).toEqual({ error: "account_not_linked" });
  expect(readReturn("keel://signed-in?error=access_denied&cookie=x")).toEqual({ error: "access_denied" });
});
it("connecting an account brings nothing back, and that is fine", () => {
  expect(readReturn("keel://signed-in")).toEqual({});
  expect(readReturn(`keel://signed-in?cookie=${encodeURIComponent("better-auth.state=; Max-Age=0")}`)).toEqual({});
});
