/** A piece of a model's output: an action, the next bit of the reply, or a page it drew itself. */
export type Piece = { json: Record<string, unknown> } | { text: string } | { html: string };

const REF_ONLY = /^\[\d+(?:\s*,\s*\d+)*\]\s*/;
const REFS = /\s*\[\d+(?:\s*,\s*\d+)*\]/g;
/** The start of an action on a line of its own. The one before it was never closed. */
const NEXT_ACTION = /^\s*\{\s*"(?:do|show)"/;
/** The end of a line that can't be shown yet: spaces, or what may become an item number. */
const HOLD = /(?:\s*\[[\d,\s]*|\s+)$/;

/**
 * Reads the assistant's output while it is still being written.
 * Lines that are JSON objects are actions; everything else is the reply. Small models add code fences, bullets,
 * brackets and stray commas around the JSON, so all of those are accepted.
 */
export function createOutputParser(): {
  push(chunk: string): Piece[];
  /** `limited` means the model was stopped, not finished. An action it was in the middle of is left out then. */
  end(limited?: boolean): Piece[];
  /** Whether that happened. */
  readonly cut: boolean;
} {
  let buf = "";
  let lineStart = true;
  let mode: "normal" | "thinking" | "html" = "normal";
  let spoken = false;
  let space = "";
  let limited = false;
  let cut = false;

  function run(final: boolean): Piece[] {
    const out: Piece[] = [];
    const say = (text: string) => {
      if (!text) return;
      out.push({ text: (spoken ? space : "") + text });
      space = "";
      spoken = true;
    };

    while (buf) {
      if (mode === "thinking") {
        const end = buf.indexOf("</think>");
        if (end < 0) {
          buf = final ? "" : buf.slice(-8);
          return out;
        }
        buf = buf.slice(end + 8);
        mode = "normal";
        lineStart = true;
        continue;
      }

      if (mode === "html") {
        const end = buf.indexOf("```");
        if (end < 0 && !final) return out;
        const html = (end < 0 ? buf : buf.slice(0, end)).trim();
        if (html) out.push({ html });
        buf = end < 0 ? "" : buf.slice(end + 3);
        mode = "normal";
        lineStart = true;
        space = "";
        continue;
      }

      if (lineStart) {
        const blank = /^\s*/.exec(buf)![0];
        space += blank.replace(/[^\n]/g, "");
        buf = buf.slice(blank.length);
        if (!buf) return out;
        // Not enough characters yet to know what kind of line this is.
        if (!final && (["<think>", "```"].some((s) => s.startsWith(buf)) || /^(?:[-*•]|\d+[.)]?)?\s*$|^\[[\d,\s]*\]?\s*$/.test(buf))) return out;

        if (buf.startsWith("<think>")) {
          mode = "thinking";
          continue;
        }
        if (buf.startsWith("```")) {
          const eol = buf.indexOf("\n");
          if (eol < 0 && !final) return out;
          const info = (eol < 0 ? buf : buf.slice(0, eol)).slice(3).trim().toLowerCase();
          buf = eol < 0 ? "" : buf.slice(eol + 1);
          if (info.startsWith("html")) mode = "html";
          continue;
        }
        if (/^[\],]/.test(buf)) {
          buf = buf.slice(1);
          continue;
        }
        const lead = /^(?:(?:[-*•]|\d+[.)])\s+|\[\s*)?(?=\{)/.exec(buf);
        if (lead) {
          buf = buf.slice(lead[0].length);
          const end = objectEnd(buf);
          if (end < 0 && !final) return out;
          if (end < 0 && limited) {
            cut = true;
            buf = "";
            return out;
          }
          const json = readObject(end < 0 ? buf : buf.slice(0, end));
          if (json) out.push({ json });
          buf = end < 0 ? "" : buf.slice(end);
          space = "";
          continue;
        }
        buf = buf.replace(REF_ONLY, "");
        lineStart = false;
        continue;
      }

      const eol = buf.indexOf("\n");
      if (eol >= 0) {
        say(buf.slice(0, eol).replace(REFS, "").trimEnd());
        buf = buf.slice(eol);
        lineStart = true;
        continue;
      }
      const held = final ? "" : (HOLD.exec(buf)?.[0] ?? "");
      const ready = buf.slice(0, buf.length - held.length).replace(REFS, "");
      say(final ? ready.trimEnd() : ready);
      buf = held;
      return out;
    }
    return out;
  }

  return {
    push(chunk) {
      buf += chunk;
      return run(false);
    },
    end(stopped = false) {
      limited = stopped;
      return run(true);
    },
    get cut() {
      return cut;
    },
  };
}

/** Index just past the object that starts at 0, or -1 while it is unfinished. A line break inside a string ends a broken one, and so does the next action. */
function objectEnd(s: string): number {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      else if (c === "\n") return i;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
    else if (c === "\n" && NEXT_ACTION.test(s.slice(i, i + 40))) return i;
  }
  return -1;
}

function readObject(s: string): Record<string, unknown> | null {
  const attempts = [
    () => s,
    () => tidy(s),
    () => close(tidy(s)),
    () => close(tidy(s.replace(/'/g, '"'))),
  ];
  for (const attempt of attempts) {
    try {
      const v: unknown = JSON.parse(attempt());
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // Try the next repair.
    }
  }
  return null;
}

const tidy = (s: string) =>
  s
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')
    .replace(/,\s*([}\]])/g, "$1");

/** Closes whatever was still open when the output stopped. */
function close(s: string): string {
  const stack: string[] = [];
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if (c === "}" || c === "]") stack.pop();
  }
  return (inString ? `${s}"` : s.replace(/[,:\s]+$/, "")) + stack.reverse().join("");
}
