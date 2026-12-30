import type { ReactNode } from "react";
import { View } from "react-native";
import { clock } from "../data/format";
import { Rich } from "../ui/bits";
import { Button, Chip } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { closeSheet, openSheet } from "../ui/overlay";
import { pickTime } from "../ui/sheets";
import { T } from "../ui/Text";

const Ask = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <View>
    <T v="title">{title}</T>
    <T c="ink2" style={{ marginTop: 8, marginBottom: 18 }}>
      {text}
    </T>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>
  </View>
);
const choose = (run: () => void) => () => {
  closeSheet();
  haptic();
  run();
};

/** When something happens every day. "" is never. */
export function openDayTime(p: { title: string; text: string; value: string; usual: string[]; onPick(time: string): void }): void {
  const other = !!p.value && !p.usual.includes(p.value);
  openSheet(
    <Ask title={p.title} text={p.text}>
      <Chip label="Never" on={!p.value} onPress={choose(() => p.onPick(""))} />
      {p.usual.map((t) => (
        <Chip key={t} label={clock(t)} on={t === p.value} onPress={choose(() => p.onPick(t))} />
      ))}
      <Chip icon="clock" label={other ? clock(p.value) : "Other"} on={other} onPress={() => pickTime(p.value || p.usual[0], (t) => choose(() => p.onPick(t))())} />
    </Ask>,
  );
}

export const leadLabel = (min: number): string => (min === 0 ? "Off" : min === 60 ? "An hour" : `${min} min`);
export const openLead = (value: number, onPick: (min: number) => void) =>
  openSheet(
    <Ask title="Before events" text="How long before a meeting or an appointment should Keel tell you?">
      {[0, 5, 10, 15, 30, 60].map((min) => (
        <Chip key={min} label={leadLabel(min)} on={min === value} onPress={choose(() => onPick(min))} />
      ))}
    </Ask>,
  );

/** What happens to someone's notes, without the small print. */
export const openPrivacy = () =>
  openSheet(
    <View>
      <T v="title" style={{ marginBottom: 14 }}>
        How your notes are kept
      </T>
      <Rich
        text={[
          "**On this phone and on Keel's server.** Nobody else who uses Keel can see them. Whoever runs the server could open its database, so treat it like a notebook you keep at a friend's place.",
          "**The assistant.** When you talk to Keel, your message and the items that matter for it go to an AI model at Cloudflare. Cloudflare says it doesn't keep them or train models with them.",
          "**Your voice.** Android turns speech into text, and may use Google's servers for that. Where Android can't, Keel sends the recording to a model at Cloudflare and keeps only the words.",
          "**Your way out.** Under Account you can take everything with you, or delete it all.",
        ].join("\n")}
      />
      <Button label="Good to know" onPress={closeSheet} style={{ marginTop: 22 }} />
    </View>,
  );
