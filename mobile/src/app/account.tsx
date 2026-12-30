import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useStore } from "zustand";
import type { Device } from "../account/api";
import { connectGoogle } from "../account/browser";
import { useGoogle } from "../account/GoogleButton";
import { openDelete, openEmail, openExport, openPassword } from "../account/sheets";
import { explain } from "../account/words";
import { accounts, home, session } from "../core/app";
import { useCore, useDay, useNow } from "../core/context";
import { inWords, shortDate } from "../data/format";
import { EditText, Group, MenuRow } from "../ui/bits";
import { Button } from "../ui/Button";
import { openConfirm } from "../ui/confirm";
import { showToast } from "../ui/overlay";
import { Page } from "../ui/Page";
import { T } from "../ui/Text";

const say = (e: unknown) => showToast(explain(e).text);

export default function AccountScreen() {
  const { data } = useCore();
  const account = useStore(session.store, (s) => s.account);
  const offered = useGoogle();
  const day = useDay();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => void session.refresh(), []);
  if (!account) return null;
  const { user, password, google, today } = account;

  const signOut = async () => {
    setLeaving(true);
    await data.sync();
    setLeaving(false);
    const waiting = data.get().pending + [...data.get().messages.values()].filter((m) => m.state).length;
    openConfirm(
      waiting
        ? { title: "Sign out anyway?", text: `${waiting === 1 ? "One change hasn't" : `${waiting} changes haven't`} reached the server yet. Signing out now loses ${waiting === 1 ? "it" : "them"}.`, yes: "Sign out and lose them", danger: true, onYes: home.leave }
        : { title: "Sign out?", text: "Everything stays in your account, and leaves this phone until you sign in again.", yes: "Sign out", onYes: home.leave },
    );
  };

  return (
    <Page title="Account">
      <View style={{ marginTop: 6, marginHorizontal: 4 }}>
        <EditText v="title" value={user.name} required maxLength={80} accessibilityLabel="Your name" autoCapitalize="words" returnKeyType="done" onSave={(name) => void session.rename(name).catch(say)} testID="account-name" />
        <T v="label" c="ink2" num style={{ marginTop: 5 }}>
          Here since {shortDate(user.joined.slice(0, 10), day)}
          {today?.limit ? `. ${today.used} of ${today.limit} messages today` : today?.used ? `. ${today.used} ${today.used === 1 ? "message" : "messages"} today` : ""}
        </T>
      </View>
      <Group title="Signing in">
        <MenuRow icon="mail" label="Email" value={user.email} onPress={password ? () => openEmail(user.email) : undefined} testID="change-email" />
        {password ? <MenuRow icon="key" label="Password" value="Change" onPress={openPassword} testID="change-password" /> : null}
        {google || offered ? <MenuRow icon="link" label="Google" value={google ? "Connected" : "Connect"} onPress={google ? undefined : () => void connectGoogle().catch(say)} testID="connect-google" /> : null}
      </Group>
      <Devices />
      <Group title="Your things">
        <MenuRow icon="download" label="Take everything with you" onPress={() => openExport(data.get)} testID="export" />
      </Group>
      <View style={{ gap: 8, marginTop: 30 }}>
        <Button icon="leave" label="Sign out" busy={leaving} onPress={() => void signOut()} testID="sign-out" />
        <Button kind="danger" label="Delete account" onPress={() => openDelete(password)} testID="delete-account" />
      </View>
    </Page>
  );
}

/** Everywhere this account is open, so a lost phone can be shut out. */
function Devices() {
  const now = useNow();
  const token = useStore(session.store, (s) => s.token);
  const [devices, setDevices] = useState<Device[]>();
  const load = useCallback(() => void (token && accounts.devices(token).then(setDevices, () => {})), [token]);
  useEffect(load, [load]);
  if (!devices || !token) return null;
  const close = (d: Device) =>
    openConfirm({
      title: `Sign out ${d.name}?`,
      text: "It keeps what it has until it is next online. Then it asks for your password.",
      yes: "Sign it out",
      onYes: () => void accounts.signOutDevice(token, d.token).then(load, say),
    });
  return (
    <Group title="Signed in on">
      {devices.map((d) => (
        <MenuRow key={d.token} icon="phone" label={d.name} value={d.here ? "Now" : inWords(d.seen, now)} onPress={d.here ? undefined : () => close(d)} />
      ))}
    </Group>
  );
}
