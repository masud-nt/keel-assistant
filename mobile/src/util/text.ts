export type Span = { text: string; bold?: true };
export type RichLine = { type: "p"; spans: Span[] } | { type: "li"; mark: string; spans: Span[] };

/** Reads the little Markdown models can't resist: bold, bullets and headings. */
export function parseRich(source: string): RichLine[] {
  return source.split("\n").flatMap((raw): RichLine[] => {
    const line = raw.trim();
    if (!line) return [];
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) return [{ type: "p", spans: [{ text: plain(heading[1].replace(/\*\*/g, "")), bold: true }] }];
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (bullet) return [{ type: "li", mark: "•", spans: spansOf(bullet[1]) }];
    const numbered = /^(\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (numbered) return [{ type: "li", mark: numbered[1], spans: spansOf(numbered[2]) }];
    return [{ type: "p", spans: spansOf(line) }];
  });
}

function spansOf(text: string): Span[] {
  const spans: Span[] = [];
  text.split(/(\*\*.+?\*\*)/).forEach((part) => {
    if (!part) return;
    if (/^\*\*.+\*\*$/.test(part)) spans.push({ text: plain(part.slice(2, -2)), bold: true });
    else spans.push({ text: plain(part.replace(/\*\*/g, "")) });
  });
  return spans;
}

const plain = (s: string): string => s.replace(/`([^`]+)`/g, "$1").replace(/(^|[\s(])[*_](\S[^*_]*?)[*_](?=[\s).,!?:;]|$)/g, "$1$2");

/** The same text without any markup, for reading aloud and for notifications. */
export const plainText = (source: string): string =>
  parseRich(source)
    .map((l) => l.spans.map((s) => s.text).join(""))
    .join("\n");

/** Web addresses in a text, without the punctuation that follows them. */
export const linksIn = (text: string): string[] => [...new Set((text.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((u) => u.replace(/[).,;:!?\]]+$/, "")))];
