import { describe, it, expect, beforeEach } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";
import { localNow, buildSystemPrompt } from "../../src/assistant/prompt";
import { runAssistant, ModelUnavailableError } from "../../src/assistant/run";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const text = (t: string) => ({ content: [{ type: "text", text: t }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });
const call = (toolName: string, input: unknown, id = "c1") => ({
  content: [{ type: "tool-call", toolCallId: id, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls", raw: undefined },
  usage,
  warnings: [],
});
function scripted(steps: Array<object | Error>) {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const s = steps[Math.min(i++, steps.length - 1)];
      if (s instanceof Error) throw s;
      return s as never;
    },
  });
}

const embed = async (t: string) => {
  const v = new Array(768).fill(0);
  let h = 7;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  v[h % 768] = 1;
  return v;
};

let repo: SurrealRepository;
beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
});
const base = () => ({ repo, embed, owner: "a", messageId: "m1", history: [], tz: "Asia/Dhaka", now: new Date("2026-12-08T17:30:00Z") });

describe("prompt", () => {
  it('localNow("Asia/Dhaka", 2026-12-08T17:30Z) → date 2026-12-08, time 23:30, iso ends +06:00', () => {
    const n = localNow("Asia/Dhaka", new Date("2026-12-08T17:30:00Z"));
    expect(n.date).toBe("2026-12-08");
    expect(n.time).toBe("23:30");
    expect(n.weekday).toBe("Tuesday");
    expect(n.iso).toBe("2026-12-08T23:30:00+06:00");
  });

  it("buildSystemPrompt contains Tuesday 2026-12-08, Asia/Dhaka and project titles", () => {
    const p = buildSystemPrompt({
      now: localNow("Asia/Dhaka", new Date("2026-12-08T17:30:00Z")),
      tz: "Asia/Dhaka",
      kinds: [{ name: "supplier", description: "A vendor" }],
      projects: [{ id: "p1", title: "Startup B" }],
    });
    expect(p).toContain("Tuesday 2026-12-08");
    expect(p).toContain("Asia/Dhaka");
    expect(p).toContain("Startup B");
    expect(p).toContain("p1");
    expect(p).toContain("supplier");
  });
});

describe("runAssistant", () => {
  it("model that calls remember then answers → reply text + receipt with 1 created", async () => {
    const model = scripted([call("remember", { kind: "task", title: "Ship beta" }), text("Saved your task.")]);
    const r = await runAssistant({ ...base(), model, userText: "remind me to ship beta" });
    expect(r.reply).toBe("Saved your task.");
    expect(r.receipt.changes.map((c) => c.op)).toEqual(["created"]);
    expect(r.receipt.summary).toBe("Saved: 1 task");
    expect(r.partial).toBe(false);
    expect(r.steps).toBe(2);
  });

  it("model that returns text only → empty receipt, reply passthrough", async () => {
    const r = await runAssistant({ ...base(), model: scripted([text("Hello!")]), userText: "hi" });
    expect(r.reply).toBe("Hello!");
    expect(r.receipt).toEqual({ changes: [], summary: "" });
  });

  it("invalid tool args → loop continues, no entry written", async () => {
    const model = scripted([call("remember", { kind: "task" }), text("Sorry, what should I call it?")]);
    const r = await runAssistant({ ...base(), model, userText: "add a task" });
    expect(r.reply).toBe("Sorry, what should I call it?");
    expect(r.receipt.changes).toEqual([]);
    expect(await repo.listEntries("a", {})).toHaveLength(0);
  });

  it("writes on step 1 then throws on step 2 → partial true, receipt has the write", async () => {
    const model = scripted([call("remember", { kind: "idea", title: "Loyalty" }), new Error("quota exceeded")]);
    const r = await runAssistant({ ...base(), model, userText: "idea: loyalty" });
    expect(r.partial).toBe(true);
    expect(r.receipt.changes.map((c) => c.op)).toEqual(["created"]);
    expect(r.reply).toBe("I saved part of that — please check the receipt.");
  });

  it("throws on step 1 → ModelUnavailableError", async () => {
    await expect(runAssistant({ ...base(), model: scripted([new Error("quota exceeded")]), userText: "x" })).rejects.toBeInstanceOf(
      ModelUnavailableError,
    );
  });

  it("caps at 5 steps", async () => {
    const steps = Array.from({ length: 8 }, (_, i) => call("recall", { query: `q${i}` }, `c${i}`));
    const r = await runAssistant({ ...base(), model: scripted(steps), userText: "loop" });
    expect(r.steps).toBe(5);
  });
});

describe("prompt calendar and empty replies", () => {
  it("system prompt lists the next days with weekday names (Tuesday 2026-12-08 → Friday 2026-12-11)", () => {
    const p = buildSystemPrompt({ now: localNow("Asia/Dhaka", new Date("2026-12-08T04:00:00Z")), tz: "Asia/Dhaka", kinds: [], projects: [] });
    expect(p).toContain("Friday 2026-12-11");
    expect(p).toContain("Monday 2026-12-14");
    expect(p).toContain("Tuesday 2026-12-22");
  });

  it("empty model text after writes → reply falls back to 'Done.'", async () => {
    const model = scripted([call("remember", { kind: "idea", title: "x" }), text("")]);
    const r = await runAssistant({ ...base(), model, userText: "idea x" });
    expect(r.reply).toBe("Done.");
  });
});

describe("attachments in the loop", () => {
  it("preChanges appear first in receipt and summary counts 1 image", async () => {
    const model = scripted([text("Filed.")]);
    const r = await runAssistant({
      ...base(),
      model,
      userText: "photo",
      preChanges: [{ op: "created", entry_id: "img1", kind: "image", title: "Photo" }],
    });
    expect(r.receipt.changes[0]).toMatchObject({ op: "created", kind: "image" });
    expect(r.receipt.summary).toBe("Saved: 1 image");
  });

  it("attachments add the attach paragraph to the system prompt", async () => {
    const model = scripted([text("ok")]);
    await runAssistant({ ...base(), model, userText: "see photo", attachments: [{ id: "img1", title: "Photo" }] });
    const prompt = JSON.stringify((model as unknown as { doGenerateCalls: Array<{ prompt: unknown }> }).doGenerateCalls[0].prompt);
    expect(prompt).toContain("attached 1 image(s) with ids img1");
    expect(prompt).toContain("attached_to");
  });
});

describe("prompt formatting rule", () => {
  it("asks for plain text replies (the app does not render Markdown)", () => {
    const p = buildSystemPrompt({ now: localNow("UTC", new Date("2026-12-08T04:00:00Z")), tz: "UTC", kinds: [], projects: [] });
    expect(p).toMatch(/plain text/i);
    expect(p).toMatch(/no markdown/i);
  });
});

describe("attachment fallback linking", () => {
  it("links unlinked attached images to the first item the message created", async () => {
    const img = await repo.createEntry("a", { kind: "image", title: "Photo" });
    const model = scripted([call("remember", { kind: "idea", title: "Checkout sketch" }), text("Saved.")]);
    const r = await runAssistant({
      ...base(),
      model,
      userText: "sketch",
      attachments: [{ id: img.id, title: "Photo" }],
      preChanges: [{ op: "created", entry_id: img.id, kind: "image", title: "Photo" }],
    });
    const idea = (await repo.listEntries("a", { kind: "idea" }))[0];
    expect(await repo.linksOf("a", img.id)).toEqual([expect.objectContaining({ from: img.id, to: idea.id, relation: "attached_to" })]);
    expect(r.receipt.changes.some((c) => c.op === "linked" && c.entry_id === img.id)).toBe(true);
  });

  it("does not double-link when the model already linked the image", async () => {
    const img = await repo.createEntry("a", { kind: "image", title: "Photo" });
    const t = await repo.createEntry("a", { kind: "task", title: "Existing task" });
    const model = scripted([call("link_items", { from_id: img.id, to_id: t.id, relation: "attached_to" }), text("Linked.")]);
    await runAssistant({ ...base(), model, userText: "for that task", attachments: [{ id: img.id, title: "Photo" }] });
    expect(await repo.linksOf("a", img.id)).toHaveLength(1);
  });

  it("leaves the image standalone when nothing was created", async () => {
    const img = await repo.createEntry("a", { kind: "image", title: "Photo" });
    await runAssistant({ ...base(), model: scripted([text("Nice photo.")]), userText: "", attachments: [{ id: img.id, title: "Photo" }] });
    expect(await repo.linksOf("a", img.id)).toEqual([]);
  });
});
