import { useRef, useState } from "react";
import { useBottomTabBarHeight } from "expo-router/tabs";
import { Text, View } from "react-native";
import { useConfig } from "../../config/ConfigContext";
import { useChat } from "../../chat/useChat";
import { ChatView } from "../../screens/ChatView";
import { MicButton } from "../../components/MicButton";
import { AttachmentBar, PhotoButtons } from "../../components/AttachmentBar";
import { useVoice } from "../../voice/useVoice";
import { useExpoRecorder, useExpoSpeech } from "../../voice/expoAdapters";
import { useAttachments, MAX_ATTACHMENTS } from "../../media/useAttachments";
import { expoMediaDeps, pickFromCamera, pickFromLibrary } from "../../media/expoMedia";
import { colors } from "../../ui/theme";

export default function ChatScreen() {
  const { api } = useConfig();
  const chat = useChat(api);
  const [text, setText] = useState("");
  const base = useRef("");
  const voice = useVoice({ api, speech: useExpoSpeech(), recorder: useExpoRecorder(), onText: (t) => setText(base.current ? `${base.current} ${t}` : t) });
  const att = useAttachments(api, expoMediaDeps);
  const tabBarHeight = useBottomTabBarHeight();

  async function addPicked(list: Array<{ uri: string; width: number; height: number }> | null) {
    if (list === null) return att.setError("Camera permission needed");
    for (const p of list) await att.add(p);
  }

  async function send(t: string): Promise<"ok" | "queued" | "failed"> {
    let attachments;
    if (att.items.length) {
      try {
        attachments = await att.uploadAll();
      } catch {
        att.setError("Couldn't upload photos");
        return "failed";
      }
    }
    const result = await chat.send(t, attachments);
    // Keep the photos (and, in ChatView, the text) when sending failed so nothing has to be redone.
    if (result !== "failed") att.clear();
    return result;
  }

  const status =
    voice.mode === "recording" ? "Recording… release to stop" : voice.mode === "transcribing" ? "Transcribing…" : voice.mode === "dictating" ? "Listening…" : att.busy ? "Uploading photos…" : voice.error ?? att.error;

  return (
    <ChatView
      items={chat.items}
      sending={chat.sending || att.busy}
      error={chat.error}
      onSend={send}
      onUndo={chat.undo}
      text={text}
      setText={setText}
      hasAttachments={att.items.length > 0}
      bottomInset={tabBarHeight}
      composerTop={
        <View>
          <AttachmentBar items={att.items} onRemove={att.remove} />
          {status ? <Text style={{ color: colors.muted, paddingBottom: 6 }}>{status}</Text> : null}
        </View>
      }
      composerLeft={() => (
        <>
          <PhotoButtons onCamera={async () => addPicked(await pickFromCamera())} onLibrary={async () => addPicked(await pickFromLibrary(MAX_ATTACHMENTS - att.items.length))} />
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
        </>
      )}
    />
  );
}
