import { useEffect, useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { EntryPatch, EntryStatus } from "@pa/shared";
import type { Api, EntryDetail } from "../api/client";
import { friendlyError } from "../chat/errors";
import { fromLocalInput, toLocalInput } from "../util/dates";
import { colors, ui } from "../ui/theme";

type Props = { api: Pick<Api, "entry" | "patchEntry" | "fileUrl" | "authHeaders"> | null; id: string; onOpen(id: string): void };
const STATUSES: EntryStatus[] = ["open", "waiting", "done", "dropped"];

export function ItemView({ api, id, onOpen }: Props) {
  const [d, setD] = useState<EntryDetail | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<EntryStatus | undefined>();
  const [due, setDue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [full, setFull] = useState<string | null>(null);

  useEffect(() => {
    if (!api) return;
    api
      .entry(id)
      .then((x) => {
        setD(x);
        setTitle(x.entry.title);
        setBody(x.entry.body ?? "");
        setStatus(x.entry.status);
        setDue(x.entry.due_at ? toLocalInput(x.entry.due_at) : "");
      })
      .catch((e) => setMsg(friendlyError(e)));
  }, [api, id]);

  async function save() {
    if (!api || !d) return;
    const patch: EntryPatch = {};
    if (title !== d.entry.title) patch.title = title;
    if (body !== (d.entry.body ?? "")) patch.body = body;
    if (status !== d.entry.status) patch.status = status;
    const origDue = d.entry.due_at ? toLocalInput(d.entry.due_at) : "";
    if (due !== origDue) {
      if (!due.trim()) patch.due_at = null;
      else {
        const iso = fromLocalInput(due);
        if (!iso) return setMsg("Due must look like 2026-12-10 15:00");
        patch.due_at = iso;
      }
    }
    if (!Object.keys(patch).length) return setMsg("No changes");
    try {
      await api.patchEntry(id, patch);
      setD({ ...d, entry: { ...d.entry, ...patch } as EntryDetail["entry"] });
      setMsg("Saved");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  }

  if (!d) return <View style={[ui.screen, ui.pad]}>{msg ? <Text style={{ color: colors.danger }}>{msg}</Text> : <Text style={ui.muted}>Loading…</Text>}</View>;
  const headers = api?.authHeaders();
  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Text style={ui.muted}>{d.entry.kind}</Text>
      <TextInput style={[ui.input, { fontSize: 18, fontWeight: "600" }]} value={title} onChangeText={setTitle} />
      <Text style={ui.label}>Notes</Text>
      <TextInput style={[ui.input, { minHeight: 80, textAlignVertical: "top" }]} value={body} onChangeText={setBody} multiline />
      <Text style={ui.label}>Status</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {STATUSES.map((s) => (
          <Pressable key={s} onPress={() => setStatus(s)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: status === s ? colors.accent : colors.border, backgroundColor: status === s ? "#EEF2FF" : colors.card }}>
            <Text>{s}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={ui.label}>Due (YYYY-MM-DD HH:MM)</Text>
      <TextInput style={ui.input} value={due} onChangeText={setDue} placeholder="2026-12-10 15:00" />
      <Pressable style={ui.button} onPress={save}>
        <Text style={ui.buttonText}>Save</Text>
      </Pressable>
      {msg && <Text style={[ui.muted, { marginTop: 8 }]}>{msg}</Text>}

      {d.links.length > 0 && <Text style={ui.h2}>Linked</Text>}
      {d.links
        .filter((l) => !(l.relation === "attached_to" && l.other.kind === "image"))
        .map((l) => (
          <Pressable key={l.id} onPress={() => onOpen(l.other.id)} style={{ paddingVertical: 8 }}>
            <Text style={{ color: colors.accent }}>
              {l.relation.replace(/_/g, " ")} {l.direction === "out" ? "→" : "←"} {l.other.title}
            </Text>
          </Pressable>
        ))}

      {d.images.length > 0 && <Text style={ui.h2}>Photos</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {d.images.map((im) =>
          im.file ? (
            <Pressable key={im.id} onPress={() => setFull(im.file!.key)} accessibilityLabel={`Photo ${im.title}`}>
              <Image source={{ uri: api!.fileUrl(im.file.thumb_key ?? im.file.key), headers }} style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: colors.border }} />
            </Pressable>
          ) : null,
        )}
      </View>
      <Modal visible={!!full} transparent onRequestClose={() => setFull(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "#000c", justifyContent: "center" }} onPress={() => setFull(null)}>
          {full && <Image source={{ uri: api!.fileUrl(full), headers }} style={{ width: "100%", height: "80%" }} resizeMode="contain" />}
        </Pressable>
      </Modal>
    </ScrollView>
  );
}
