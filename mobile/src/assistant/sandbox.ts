type Theme = { ink: string; ink2: string; line: string; surface: string };

/** What cards, tables and drawings are made of. None of these can load, send or open anything. */
const TAGS = new Set(
  "a abbr article aside b blockquote br caption circle clippath code col colgroup dd defs details div dl dt ellipse em figcaption figure footer g h1 h2 h3 h4 h5 h6 header hr i img li line lineargradient main mark ol p path polygon polyline pre radialgradient rect s section small span stop strong style sub summary sup svg table tbody td text tfoot th thead tr tspan u ul".split(
    " ",
  ),
);
/** Not even what stands between these is meant to be read. */
const HIDDEN = /<!--[\s\S]*?(?:-->|$)|<!doctype[^>]*>|<(script|iframe|object|noscript|template|title|textarea|select)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*(\/?)>/gi;
const ATTRIBUTE = /([a-z][\w:.-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>=`]+))?/gi;
/** Holds an address, or something to run. */
const RISKY = /^on|href$|^src|action$|^(ping|background|poster|data|target)$/i;

const asText = (s: string) => s.replace(/</g, "&lt;");
const harmless = (attributes: string) =>
  [...attributes.matchAll(ATTRIBUTE)]
    .filter(([, name, value = ""]) => !RISKY.test(name) || (name.toLowerCase() === "src" && /^["']?data:image\//i.test(value)))
    .map(([whole]) => ` ${asText(whole)}`)
    .join("");

/** Builds the page anew from tags that are known to be harmless. Every other "<" becomes text, so nothing can be put together from pieces. */
function clean(html: string): string {
  const shown = html.replace(HIDDEN, "");
  let out = "";
  let from = 0;
  for (const m of shown.matchAll(TAG)) {
    const [whole, end, name, attributes, closed] = m;
    out += asText(shown.slice(from, m.index));
    from = m.index + whole.length;
    if (TAGS.has(name.toLowerCase())) out += end ? `</${name}>` : `<${name}${harmless(attributes)}${closed}>`;
  }
  return out + asText(shown.slice(from));
}

/**
 * Wraps HTML written by the model so it can only be looked at. The policy keeps it from running or loading anything. It
 * doesn't keep a page from leaving for another address, with someone's notes in it, so nothing that could do that gets in.
 */
export function sandboxed(html: string, t: Theme): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;display:flow-root;font:15px/1.5 sans-serif;color:${t.ink};background:${t.surface};overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{padding:6px 8px;border-bottom:1px solid ${t.line};text-align:left}small{color:${t.ink2}}img,svg{max-width:100%}</style></head><body>${clean(html)}</body></html>`;
}
