import { useState } from "react";
import { useConfig } from "../config/ConfigContext";
import { useChat } from "../chat/useChat";
import { ChatView } from "../screens/ChatView";

export default function ChatScreen() {
  const { api } = useConfig();
  const chat = useChat(api);
  const [text, setText] = useState("");
  return <ChatView items={chat.items} sending={chat.sending} error={chat.error} onSend={(t) => chat.send(t)} onUndo={chat.undo} text={text} setText={setText} />;
}
