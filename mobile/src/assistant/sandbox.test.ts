import { sandboxed } from "./sandbox";

const theme = { ink: "#111111", ink2: "#555555", line: "#dddddd", surface: "#ffffff" };

it("allows styling and nothing else", () => {
  const page = sandboxed("<b>Hi</b>", theme);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)![1];
  expect(policy).toContain("default-src 'none'");
  expect(policy).not.toMatch(/script|connect|frame|http/);
  // The policy has to come before anything the model wrote.
  expect(page.indexOf("Content-Security-Policy")).toBeLessThan(page.indexOf("<b>Hi</b>"));
});
it("takes scripts, handlers and redirects out as well", () => {
  const page = sandboxed(`<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://x.y"><base href="https://x.y"></head><body><script>alert(1)</script><SCRIPT src=x></SCRIPT><p onclick="go()" class="a">Text</p><iframe src="https://x.y"></iframe></body></html>`, theme);
  const body = page.slice(page.indexOf("</style>"));
  expect(body).toContain('<p class="a">Text</p>');
  expect(body).not.toMatch(/<script|onclick|<iframe|refresh|<base/i);
});
const bodyOf = (html: string) => {
  const page = sandboxed(html, theme);
  return page.slice(page.indexOf("<body>") + 6, page.indexOf("</body>"));
};
it("leaves nothing that could open another page, however it is hidden", () => {
  const tricks = [
    '<me<meta>ta http-equiv="refresh" content="0;url=https://x.y/?q=secret">',
    '<META\nHTTP-EQUIV=refresh content="0;url=https://x.y">',
    '<svg><a xlink:href="https://x.y"><animate attributeName="href" values="https://x.y"/></a></svg>',
    '<scr<script></script>ipt>location="https://x.y"</script>',
    '<img src="https://x.y/?q=secret" srcset="https://x.y 2x" onerror=go()>',
    '<div <meta http-equiv=refresh content="0;url=https://x.y">',
    '<form action="https://x.y"><button formaction="https://x.y">Go</button></form>',
    '<!--><meta http-equiv=refresh content="0;url=https://x.y">-->',
    '<style></style><meta http-equiv=refresh content="0;url=https://x.y"></style>',
  ];
  for (const html of tricks) {
    const tags = bodyOf(html).match(/<[^>]*>/g) ?? [];
    expect(tags.filter((t) => /meta|script|form|button|animate|href|srcset|action|onerror|https:/i.test(t))).toEqual([]);
  }
});
it("keeps what a drawing or a table is made of", () => {
  const table = '<style>.a > b { color: red }</style><table class="a"><tr><td colspan="2" style="color:red">1 &lt; 2</td></tr></table>';
  expect(bodyOf(table)).toBe(table);
  const drawing = '<svg viewBox="0 0 10 10" width="100%"><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><path d="M0 0L10 10" fill="url(#g)" stroke-width="2"/></svg><br><img src="data:image/png;base64,AAAA" alt="">';
  expect(bodyOf(drawing)).toBe(drawing);
  expect(bodyOf("<p>5 < 6 and 7 > 6</p>")).toBe("<p>5 &lt; 6 and 7 > 6</p>");
  expect(bodyOf('<a href="https://x.y">A page</a>')).toBe("<a>A page</a>");
});
