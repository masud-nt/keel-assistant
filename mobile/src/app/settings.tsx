import { Linking, View } from "react-native";
import { router } from "expo-router";
import { useStore } from "zustand";
import { rhythmOf } from "@pa/shared";
import { session, VERSION } from "../core/app";
import { useCore, useData } from "../core/context";
import { clock } from "../data/format";
import type { Prefs } from "../data/storage";
import { canProve, prove } from "../lock/LockGate";
import { askPermission, permission } from "../notify/expo";
import { leadLabel, openDayTime, openLead, openPrivacy } from "../settings/sheets";
import { Group, MenuRow, Segments, ToggleRow } from "../ui/bits";
import { Button } from "../ui/Button";
import { showToast } from "../ui/overlay";
import { Page } from "../ui/Page";
import { T } from "../ui/Text";

const THEMES = [
  { value: "system", label: "Like the phone" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

const VOICES = [
  { value: "manual", label: "I send it myself" },
  { value: "conversation", label: "Conversation" },
] as const;

export default function SettingsScreen() {
  const { data } = useCore();
  const prefs = useData((s) => s.prefs);
  const { brief, review } = rhythmOf(useData((s) => s.settings));
  const account = useStore(session.store, (s) => s.account);
  const { allowed, canAsk } = useStore(permission);
  const set = (p: Partial<Prefs>) => data.setPrefs(p);
  const setTime = (key: "brief_time" | "review_time") => (time: string) => data.apply([{ t: "settings", set: { [key]: time }, at: data.now().toISOString() }]);
  const toggle = (key: "alarms" | "capture" | "haptics") => ({ value: prefs[key], onChange: (on: boolean) => set({ [key]: on }), testID: `toggle-${key}` });

  const lock = async (on: boolean) => {
    if (on && !(await canProve())) return showToast("Set a screen lock on this phone first", { label: "Settings", run: () => void Linking.sendIntent("android.settings.SECURITY_SETTINGS").catch(() => {}) });
    // Turning it off needs the same proof as getting past it.
    if (await prove(on ? "Turn on the app lock" : "Turn off the app lock")) set({ lock: on });
  };

  return (
    <Page title="Settings">
      <Group>
        <MenuRow icon="account" label={account?.user.name ?? "Account"} sub={account?.user.email} onPress={() => router.push("/account")} testID="open-account" />
        {account?.access === "owner" ? <MenuRow icon="people" label="People" sub="Invite friends and family" onPress={() => router.push("/people")} testID="open-people" /> : null}
        <MenuRow icon="sparkle" label="What Keel knows about you" sub="Your ways of working, and people you mention" onPress={() => router.push("/knows")} testID="open-knows" />
      </Group>

      {allowed === false ? (
        <Group title="Reminders">
          <View style={{ paddingVertical: 14, gap: 12 }}>
            <T>Android doesn&apos;t let Keel ring yet, so reminders, the brief and the review stay silent.</T>
            <Button kind="primary" icon="bell" label="Allow notifications" onPress={() => void (canAsk ? askPermission() : Linking.openSettings())} testID="allow-notifications" />
          </View>
        </Group>
      ) : null}

      <Group title="Your day">
        <MenuRow icon="sunrise" label="Morning brief" value={brief ? clock(brief) : "Never"} onPress={() => openDayTime({ title: "Morning brief", text: "What matters today, in a few sentences.", value: brief, usual: ["07:00", "08:00", "09:00", "10:00"], onPick: setTime("brief_time") })} testID="set-brief" />
        <MenuRow icon="moon" label="Evening review" value={review ? clock(review) : "Never"} onPress={() => openDayTime({ title: "Evening review", text: "Two minutes to find a new place for what didn't get done.", value: review, usual: ["18:00", "20:00", "21:00", "22:00"], onPick: setTime("review_time") })} testID="set-review" />
        <MenuRow icon="bell" label="Before events" value={leadLabel(prefs.lead)} onPress={() => openLead(prefs.lead, (lead) => set({ lead }))} testID="set-lead" />
        <ToggleRow icon="alarm" label="Ring loudly for urgent items" sub="Like an alarm, also when the phone is silent" {...toggle("alarms")} />
        <ToggleRow icon="edit" label="Quick capture" sub="A quiet notification you can write into" {...toggle("capture")} />
      </Group>

      <Group title="Talking" note={prefs.voice === "conversation" ? "Keel listens, sends when you pause, and listens again. It stops by itself after half a minute of silence." : "Tap the microphone, talk, and tap the arrow to send."}>
        <View style={{ paddingVertical: 13 }}>
          <Segments<Prefs["voice"]> options={VOICES} value={prefs.voice} onChange={(voice) => set({ voice })} />
        </View>
        {prefs.voice === "conversation" ? <MenuRow icon="hourglass" label="Send after a pause of" value={`${prefs.pause} s`} onPress={() => set({ pause: prefs.pause >= 5 ? 1 : prefs.pause + 1 })} right={null} testID="set-pause" /> : null}
        {prefs.voice === "conversation" ? <ToggleRow icon="speaker" label="Read answers aloud" value={prefs.aloud} onChange={(aloud) => set({ aloud })} testID="toggle-aloud" /> : null}
      </Group>

      <Group title="This phone">
        <View style={{ paddingVertical: 13 }}>
          <Segments<Prefs["theme"]> options={THEMES} value={prefs.theme} onChange={(theme) => set({ theme })} />
        </View>
        <ToggleRow icon="lock" label="App lock" sub="Open Keel with your fingerprint or PIN" value={prefs.lock} onChange={(on) => void lock(on)} testID="toggle-lock" />
        <ToggleRow icon="vibrate" label="Vibration" {...toggle("haptics")} />
      </Group>

      <Group title="About">
        <MenuRow icon="shield" label="How your notes are kept" onPress={openPrivacy} testID="open-privacy" />
      </Group>
      <T v="small" c="ink3" center num style={{ marginTop: 22 }}>
        Keel {VERSION}
      </T>
    </Page>
  );
}
