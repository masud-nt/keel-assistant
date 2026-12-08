import { useCallback, useEffect, useRef, useState } from "react";
import type { Receipt } from "@pa/shared";
import type { Api, Attachment } from "../api/client";
import { friendlyError } from "./errors";

export type ChatItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  receipt?: Receipt;
  /** User message id to undo (set on assistant items that carry a receipt). */
  undoId?: string;
  undo?: "idle" | "undoing" | "undone" | "error";
  undoError?: string;
  status?: "sending" | "queued" | "failed";
  attachments?: number;
};

let seq = 0;
const localId = () => `local-${Date.now()}-${seq++}`;

export function useChat(api: Pick<Api, "messages" | "chat" | "undo"> | null) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = (id: string, p: Partial<ChatItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  useEffect(() => {
    if (!api) return;
    api
      .messages(50)
      .then((msgs) => {
        let lastUser: string | undefined;
        setItems(
          msgs.map((m) => {
            if (m.role === "user") {
              lastUser = m.id;
              return { id: m.id, role: "user", content: m.content, status: m.processed ? undefined : "queued" };
            }
            const hasReceipt = !!m.receipt?.summary;
            return { id: m.id, role: "assistant", content: m.content, receipt: m.receipt, undoId: hasReceipt ? lastUser : undefined, undo: hasReceipt ? "idle" : undefined };
          }),
        );
      })
      .catch((e) => setError(friendlyError(e)));
  }, [api]);

  const send = useCallback(
    async (text: string, attachments?: Attachment[]): Promise<"ok" | "queued" | "failed"> => {
      if (!api) return "failed";
      const uid = localId();
      setError(null);
      setSending(true);
      setItems((xs) => [...xs, { id: uid, role: "user", content: text, status: "sending", attachments: attachments?.length }]);
      try {
        const r = await api.chat(text, attachments);
        if ("queued" in r) {
          patch(uid, { status: "queued" });
          return "queued";
        }
        patch(uid, { status: undefined });
        const hasReceipt = !!r.receipt?.summary;
        setItems((xs) => [
          ...xs,
          { id: localId(), role: "assistant", content: r.reply, receipt: r.receipt, undoId: hasReceipt ? r.message_id : undefined, undo: hasReceipt ? "idle" : undefined },
        ]);
        return "ok";
      } catch (e) {
        patch(uid, { status: "failed" });
        setError(friendlyError(e));
        return "failed";
      } finally {
        setSending(false);
      }
    },
    [api],
  );

  const undo = useCallback(
    async (itemId: string) => {
      const it = itemsRef.current.find((x) => x.id === itemId);
      if (!api || !it?.undoId) return;
      patch(itemId, { undo: "undoing", undoError: undefined });
      try {
        await api.undo(it.undoId);
        patch(itemId, { undo: "undone" });
      } catch (e) {
        patch(itemId, { undo: "error", undoError: friendlyError(e) });
      }
    },
    [api],
  );

  return { items, send, undo, sending, error };
}
