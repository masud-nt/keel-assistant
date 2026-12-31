const DID = "(?:added|saved|set|moved|scheduled|rescheduled|created|updated|changed|pinned|flagged|marked|noted|recorded|filed|logged|put|included|linked)";
/** "I've set both reminders", "The proposal is flagged for Friday", "Done." */
const OWN = new RegExp(`^(?:done|all set|saved|got it|noted)[.!]?$|^(?:(?:done|okay|ok|sure|got it)[,.!:]? )?(?:I've|I have|I) (?:now |also |just )?${DID}\\b|^I(?:'ll| will) (?:now |also )?(?:remind|bring|keep|include|mention|notify|flag|ring|ping)\\b`, "i");
/** "The proposal is flagged for Friday." The same with a reason, a clash or a consequence is worth hearing. */
const STATE = new RegExp(`^(?:the|your|both|that|it|this|they) ?(?:[\\w'-]+ ){0,5}?(?:is|are|has been|have been) (?:now |both )?${DID}\\b(?! (?:by|up|to)\\b)`, "i");
const SAYS_MORE = /[,;:]|\b(?:so|but|which|because|while|same time|clash\w*|before|after|until|though|unless|leave|only)\b/i;
/** "Should I schedule this anyway?", when it is already in. */
const ASKS = /^(?:should|shall) I (?:still )?(?:schedule|add|save|book|set|put|file|keep) (?:it|this|that|them|both)(?: (?:anyway|then|still|in|for you|regardless)){0,2}\?$/i;
const END = /[.!?](?=\s)|\n/;

/**
 * Leaves out sentences in which the assistant reports its own work. It writes them before anything has happened, so they
 * can be wrong, and the card shows what really did. Whole sentences are held back, so nobody sees one disappear.
 */
export function withoutClaims(): { push(text: string): string; end(): string } {
  let held = "";
  const pass = (sentence: string) => {
    const s = sentence.trim().replace(/\u2019/g, "'");
    return OWN.test(s) || ASKS.test(s) || (STATE.test(s) && !SAYS_MORE.test(s)) ? "" : sentence;
  };
  return {
    push(text) {
      held += text;
      let out = "";
      for (let m = END.exec(held); m; m = END.exec(held)) {
        const cut = m.index + 1;
        // "8.30 a.m. on Friday": a small letter or a figure goes on with the sentence.
        const after = held.slice(cut).trimStart();
        if (m[0] !== "\n" && !after) break;
        if (m[0] !== "\n" && /^[a-z\d]/.test(after)) {
          const next = END.exec(held.slice(cut));
          if (!next) break;
          const all = cut + next.index + 1;
          if (next[0] !== "\n" && !held.slice(all).trimStart()) break;
          out += pass(held.slice(0, all));
          held = held.slice(all);
          continue;
        }
        out += pass(held.slice(0, cut));
        held = held.slice(cut);
      }
      return out;
    },
    end() {
      const rest = pass(held);
      held = "";
      return rest;
    },
  };
}
