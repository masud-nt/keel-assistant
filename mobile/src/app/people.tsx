import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useStore } from "zustand";
import type { Invite, Person } from "../account/api";
import { openInvite, openResetCode } from "../account/sheets";
import { explain } from "../account/words";
import { accounts, session } from "../core/app";
import { useDay, useNow } from "../core/context";
import { inWords, shortDate } from "../data/format";
import { Empty, Group, MenuRow, Working } from "../ui/bits";
import { Button } from "../ui/Button";
import { openConfirm } from "../ui/confirm";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { Page } from "../ui/Page";
import { T } from "../ui/Text";

/** For whoever runs this Keel: who uses it, and who may. */
export default function PeopleScreen() {
  const token = useStore(session.store, (s) => s.token) ?? "";
  const now = useNow();
  const day = useDay();
  const [found, setFound] = useState<{ people: Person[]; invites: Invite[] }>();
  const [problem, setProblem] = useState<string>();
  const load = useCallback(
    () =>
      void accounts.people(token).then(
        (all) => {
          setFound(all);
          setProblem(undefined);
        },
        (e: unknown) => setProblem(explain(e).text),
      ),
    [token],
  );
  useEffect(load, [load]);

  const act = (work: Promise<unknown>, done: string) =>
    void work.then(
      () => {
        load();
        showToast(done);
      },
      (e: unknown) => showToast(explain(e).text),
    );
  const openPerson = (p: Person) =>
    openSheet(
      <View>
        <T v="title">{p.name}</T>
        <T c="ink2" num style={{ marginTop: 4, marginBottom: 10 }}>
          {p.email}
          {"\n"}Joined {shortDate(p.joined.slice(0, 10), day)}, {p.today} {p.today === 1 ? "message" : "messages"} today
        </T>
        <MenuRow
          icon="key"
          label="Make a reset code"
          sub="For a forgotten password"
          onPress={() => {
            closeSheet();
            accounts.resetCode(token, p.id).then((code) => openResetCode(p.name, code), (e: unknown) => showToast(explain(e).text));
          }}
          testID="make-reset"
        />
        {p.role === "owner" ? null : (
          <MenuRow
            icon={p.blocked ? "play" : "pause"}
            label={p.blocked ? "Let them back in" : "Pause their access"}
            sub={p.blocked ? undefined : "Their notes stay where they are"}
            onPress={() => {
              closeSheet();
              act(accounts.block(token, p.id, !p.blocked), p.blocked ? `${p.name} is back in` : `${p.name} is paused`);
            }}
            testID="block"
          />
        )}
      </View>,
    );
  const withdraw = (i: Invite) =>
    openConfirm({ title: `Withdraw ${i.name || "this"}${i.name ? "'s" : ""} invite?`, text: "The code stops working.", yes: "Withdraw it", danger: true, onYes: () => act(accounts.withdraw(token, i.id), "Invite withdrawn") });

  return (
    <Page title="People">
      <T c="ink2" style={{ marginHorizontal: 4, marginTop: 2, marginBottom: 18 }}>
        Everyone shares one free daily allowance for the assistant, so Keel is open by invite only.
      </T>
      <Button kind="primary" icon="plus" label="Invite someone" onPress={() => openInvite(load)} testID="invite" />
      {problem ? <Empty icon="cloudOff" title="Not available right now" text={problem} action="Try again" onAction={load} /> : null}
      {!found && !problem ? (
        <View style={{ alignItems: "center", paddingVertical: 40 }}>
          <Working />
        </View>
      ) : null}
      {found?.invites.length ? (
        <Group title="Invited">
          {found.invites.map((i) => (
            <MenuRow key={i.id} icon="mail" label={i.name || "No name"} value={`until ${shortDate(i.expires.slice(0, 10), day)}`} onPress={() => withdraw(i)} />
          ))}
        </Group>
      ) : null}
      {found?.people.length ? (
        <Group title="Using Keel">
          {found.people.map((p) => (
            <MenuRow key={p.id} icon="person" label={p.name} sub={p.role === "owner" ? "You run this Keel" : p.blocked ? "Paused" : p.email} value={p.seen ? inWords(p.seen, now) : undefined} onPress={() => openPerson(p)} testID={`person-${p.email}`} />
          ))}
        </Group>
      ) : null}
    </Page>
  );
}
