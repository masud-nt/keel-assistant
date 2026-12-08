import { useRef, useState, type ReactNode } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { useKeyboardInset } from "../ui/useKeyboardInset";
import { stripMarkdown } from "../util/text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Composer } from "../components/Composer";
import { ReceiptCard } from "../components/ReceiptCard";
import type { ChatItem } from "../chat/useChat";
import { colors } from "../ui/theme";

type Props = {
  items: ChatItem[];
  sending: boolean;
  error: string | null;
  /** Resolve "failed" to keep the composer text (so nothing typed is lost). */
  onSend(text: string): Promise<"ok" | "queued" | "failed" | void> | void;
  onUndo(id: string): void;
  composerLeft?: (setText: (t: string) => void) => ReactNode;
  composerTop?: ReactNode;
  hasAttachments?: boolean;
  text: string;
  setText(t: string): void;
  /** Height of UI below this screen that the keyboard also covers (e.g. the tab bar). */
  bottomInset?: number;
};

export function ChatView({ items, sending, error, onSend, onUndo, composerLeft, composerTop, hasAttachments, text, setText, bottomInset = 0 }: Props) {
  const kb = useKeyboardInset();
  const safe = useSafeAreaInsets();
  const list = useRef<FlatList<ChatItem>>(null);
  const [atBottom] = useState(true);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: kb > 0 ? Math.max(0, kb + safe.bottom - bottomInset) : 0 }}>
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        onContentSizeChange={() => atBottom && list.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={<Text style={s.empty}>Tell me about a task, an idea, a decision… I'll remember it.</Text>}
        renderItem={({ item }) => (
          <View style={[s.bubble, item.role === "user" ? s.user : s.bot]}>
            {!!item.content && <Text style={item.role === "user" ? s.userText : s.botText}>{item.role === "assistant" ? stripMarkdown(item.content) : item.content}</Text>}
            {!!item.attachments && <Text style={s.meta}>📎 {item.attachments} photo(s)</Text>}
            {item.status === "sending" && <Text style={s.meta}>Sending…</Text>}
            {item.status === "queued" && <Text style={s.meta}>Queued — will process later</Text>}
            {item.status === "failed" && <Text style={s.meta}>Not sent</Text>}
            {item.receipt?.summary ? (
              <ReceiptCard summary={item.receipt.summary} state={item.undo ?? "idle"} error={item.undoError} onUndo={() => onUndo(item.id)} />
            ) : null}
          </View>
        )}
      />
      {error && <Text style={s.error}>{error}</Text>}
      <Composer
        value={text}
        onChange={setText}
        sending={sending}
        canSend={text.trim().length > 0 || !!hasAttachments}
        onSend={async () => {
          const result = await onSend(text.trim());
          if (result !== "failed") setText("");
        }}
        left={composerLeft?.(setText)}
        top={composerTop}
      />
    </View>
  );
}

const s = StyleSheet.create({
  bubble: { maxWidth: "88%", borderRadius: 14, padding: 10 },
  user: { alignSelf: "flex-end", backgroundColor: colors.userBubble },
  bot: { alignSelf: "flex-start", backgroundColor: colors.botBubble, borderWidth: 1, borderColor: colors.border },
  userText: { color: "#fff", fontSize: 15 },
  botText: { color: colors.text, fontSize: 15 },
  meta: { fontSize: 12, color: "#C7D2FE", marginTop: 4 },
  empty: { textAlign: "center", color: colors.muted, marginTop: 40, paddingHorizontal: 24 },
  error: { color: colors.danger, paddingHorizontal: 12, paddingBottom: 4 },
});
