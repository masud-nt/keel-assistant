import { useRef, useState } from "react";
import { Text } from "react-native";
import { useConfig } from "../config/ConfigContext";
import { useChat } from "../chat/useChat";
import { ChatView } from "../screens/ChatView";
import { MicButton } from "../components/MicButton";
import { useVoice } from "../voice/useVoice";
import { useExpoRecorder, useExpoSpeech } from "../voice/expoAdapters";
import { colors } from "../ui/theme";

export default function ChatScreen() {
  const { api } = useConfig();
  const chat = useChat(api);
  const [text, setText] = useState("");
  const base = useRef("");
  const speech = useExpoSpeech();
  const recorder = useExpoRecorder();
  const voice = useVoice({
    api,
    speech,
    recorder,
    onText: (t) => setText(base.current ? `${base.current} ${t}` : t),
  });
  const statusLine =
    voice.mode === "recording" ? "Recording… release to stop" : voice.mode === "transcribing" ? "Transcribing…" : voice.mode === "dictating" ? "Listening…" : voice.error;
  return (
    <ChatView
      items={chat.items}
      sending={chat.sending}
      error={chat.error}
      onSend={(t) => chat.send(t)}
      onUndo={chat.undo}
      text={text}
      setText={setText}
      composerTop={statusLine ? <Text style={{ color: colors.muted, paddingBottom: 6 }}>{statusLine}</Text> : null}
      composerLeft={() => (
        <MicButton
          mode={voice.mode}
          onTap={() => {
            base.current = text.trim();
            voice.tap();
          }}
          onHoldStart={() => {
            base.current = text.trim();
            voice.holdStart();
          }}
          onHoldEnd={voice.holdEnd}
        />
      )}
    />
  );
}
