import { useState } from "react";
import { Share, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import { accounts, home, session } from "../core/app";
import type { State } from "../data/data";
import { shortDate } from "../data/format";
import { useColors } from "../theme/theme";
import { MenuRow } from "../ui/bits";
import { Button } from "../ui/Button";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { T } from "../ui/Text";
import type { Code } from "./api";
import { asJson, asText, exportFile } from "./export";
import { Failure, InputBox, useSubmit } from "./Form";

const Head = ({ title, text }: { title: string; text?: string }) => (
  <View style={{ marginBottom: 20 }}>
    <T v="title">{title}</T>
    {text ? (
      <T c="ink2" style={{ marginTop: 8 }}>
        {text}
      </T>
    ) : null}
  </View>
);

export const openEmail = (email: string) => openSheet(<EmailSheet email={email} />);
function EmailSheet({ email: before }: { email: string }) {
  const [email, setEmail] = useState(before);
  const { busy, failure, field, submit } = useSubmit();
  const save = async () => {
    if (email.trim() === before) return closeSheet();
    if (!(await submit({ email }, () => session.changeEmail(email)))) return;
    closeSheet();
    showToast("Email changed");
  };
  return (
    <View>
      <Head title="Change your email" text="You sign in with this address." />
      <View style={{ gap: 16 }}>
        <InputBox testID="email" label="Email" {...field("email", email, setEmail)} autoFocus keyboardType="email-address" autoComplete="email" maxLength={200} returnKeyType="done" onSubmitEditing={() => void save()} />
        <Failure text={failure} />
        <Button kind="primary" label="Save" busy={busy} onPress={() => void save()} testID="submit" />
      </View>
    </View>
  );
}

export const openPassword = () => openSheet(<PasswordSheet />);
function PasswordSheet() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const { busy, failure, field, submit } = useSubmit();
  const save = async () => {
    if (!(await submit({ current, password }, () => session.changePassword(current, password)))) return;
    closeSheet();
    showToast("Password changed. Other devices are signed out.");
  };
  return (
    <View>
      <Head title="Change your password" text="Every other device is signed out." />
      <View style={{ gap: 16 }}>
        <InputBox testID="current-password" label="Current password" secret {...field("current", current, setCurrent)} autoFocus autoComplete="current-password" maxLength={128} />
        <InputBox testID="new-password" label="New password" secret {...field("password", password, setPassword)} autoComplete="new-password" placeholder="At least 8 characters" maxLength={128} returnKeyType="done" onSubmitEditing={() => void save()} />
        <Failure text={failure} />
        <Button kind="primary" label="Save" busy={busy} onPress={() => void save()} testID="submit" />
      </View>
    </View>
  );
}

export const openDelete = (hasPassword: boolean) => openSheet(<DeleteSheet hasPassword={hasPassword} />);
function DeleteSheet({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const { busy, failure, field, submit } = useSubmit();
  const remove = async () => {
    if (!(await submit(hasPassword ? { current } : {}, () => accounts.deleteAccount(session.token() ?? "", current || undefined)))) return;
    closeSheet();
    home.leave();
    showToast("Your account is deleted");
  };
  return (
    <View>
      <Head title="Delete your account?" text="All your items, photos and conversations are deleted for good, here and on the server. Nobody can bring them back." />
      <View style={{ gap: 12 }}>
        {hasPassword ? <InputBox testID="current-password" label="Your password" secret {...field("current", current, setCurrent)} autoComplete="current-password" maxLength={128} /> : null}
        <Failure text={failure} />
        <Button kind="danger" label="Delete everything" busy={busy} onPress={() => void remove()} testID="delete-yes" style={{ marginTop: 6 }} />
        <Button kind="plain" label="Keep my account" onPress={closeSheet} />
      </View>
    </View>
  );
}

/** Hands everything to another app as a file. */
export const openExport = (state: () => State) => {
  const send = async (kind: "text" | "data") => {
    closeSheet();
    const now = new Date();
    try {
      const file = exportFile(`keel-${now.toISOString().slice(0, 10)}.${kind === "text" ? "md" : "json"}`, kind === "text" ? asText(state(), now) : asJson(state(), now));
      await Sharing.shareAsync(file.uri, { mimeType: kind === "text" ? "text/markdown" : "application/json", dialogTitle: "Take your notes with you" });
    } catch (e) {
      console.warn("export failed", e instanceof Error ? e.message : e);
      showToast("The file couldn't be made");
    }
  };
  openSheet(
    <View>
      <Head title="Take everything with you" text="Items, notes and conversations in one file. Photos aren't in it." />
      <MenuRow icon="note" label="A document to read" sub="Sorted by project" onPress={() => void send("text")} testID="export-text" />
      <MenuRow icon="layers" label="Data for another program" sub="Every detail, as JSON" onPress={() => void send("data")} testID="export-data" />
    </View>,
  );
};

/** A code to pass on, big enough to read out. */
function CodeView({ code, message }: { code: string; message: string }) {
  const c = useColors();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ backgroundColor: c.field, borderRadius: 18, paddingVertical: 22, alignItems: "center", marginBottom: 8 }}>
        <T v="display" selectable num testID="code" style={{ letterSpacing: 2 }}>
          {code}
        </T>
      </View>
      <Button kind="primary" icon="share" label="Send it" onPress={() => void Share.share({ message })} testID="share-code" />
      <Button icon="copy" label="Copy the code" onPress={() => void Clipboard.setStringAsync(code).then(() => showToast("Copied"))} />
    </View>
  );
}
const until = (iso: string) => shortDate(iso.slice(0, 10), new Date().toISOString().slice(0, 10));

export const openInvite = (onMade: () => void) => openSheet(<InviteSheet onMade={onMade} />);
function InviteSheet({ onMade }: { onMade(): void }) {
  const [name, setName] = useState("");
  const [made, setMade] = useState<Code>();
  const { busy, failure, field, submit } = useSubmit();
  const make = () =>
    submit({ name }, async () => {
      setMade(await accounts.invite(session.token() ?? "", name));
      onMade();
    });
  const theirName = field("name", name, setName);
  if (made) {
    const text = `Hi ${name.trim()}, here's your invite to Keel, the assistant I keep track of things with.\n\n1. Install the app I'm sending you.\n2. Create an account.\n3. Enter this code: ${made.code}\n\nIt works once, until ${until(made.expires)}.`;
    return (
      <View>
        <Head title={`${name.trim()}'s invite`} text={`Works once, until ${until(made.expires)}. Keel shows it only now, so send it before you close this.`} />
        <CodeView code={made.code} message={text} />
      </View>
    );
  }
  return (
    <View>
      <Head title="Invite someone" text="They get their own Keel. You can't see their notes in the app, and they can't see yours." />
      <View style={{ gap: 16 }}>
        <InputBox testID="invite-name" label="Their name" {...theirName} error={theirName.error && "Who is it for?"} autoFocus autoCapitalize="words" maxLength={80} returnKeyType="done" onSubmitEditing={() => void make()} />
        <Failure text={failure} />
        <Button kind="primary" label="Make a code" busy={busy} onPress={() => void make()} testID="submit" />
      </View>
    </View>
  );
}

/** Shows a code that lets someone choose a new password. */
export const openResetCode = (name: string, { code, expires }: Code) =>
  openSheet(
    <View>
      <Head title={`Reset code for ${name}`} text={`With it they can choose a new password. It works once, until ${until(expires)}.`} />
      <CodeView code={code} message={`Here's your code to set a new Keel password: ${code}\n\nIn the app, tap "I have an account", then "Forgot your password?". It works once, for a day.`} />
    </View>,
  );
