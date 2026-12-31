import { useState } from "react";
import { Linking, View } from "react-native";
import { fieldKey, fieldKind, fieldsOf, typesOf, type Entry } from "@pa/shared";
import { useCore, useData } from "../core/context";
import { EDGE, radius, useColors } from "../theme/theme";
import { EditText, Field, Rule } from "../ui/bits";
import { Button, Chip, IconButton } from "../ui/Button";
import type { IconName } from "../ui/icons";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { T } from "../ui/Text";

const TAPS: Record<string, { icon: IconName; label: string; url(v: string): string } | undefined> = {
  phone: { icon: "phone", label: "Call", url: (v) => `tel:${v.replace(/[^\d+]/g, "")}` },
  email: { icon: "mail", label: "Write to", url: (v) => `mailto:${v.trim()}` },
  link: { icon: "link", label: "Open", url: (v) => (/^https?:/i.test(v) ? v : `https://${v}`) },
};

/** Facts with a name of their own. Changed where they stand, and a phone number can be called. */
export function OwnFields({ e }: { e: Entry }) {
  const { edits } = useCore();
  const c = useColors();
  const entries = useData((s) => s.entries);
  const fields = fieldsOf(e);
  const usual = typesOf(entries.values()).find((t) => t.name.toLowerCase() === e.kind)?.fields ?? (e.kind === "person" ? ["Phone", "Email"] : []);
  const missing = usual.filter((label) => !fields.some((f) => f.key === fieldKey(label)));
  const add = (label = "") => openSheet(<NewField label={label} onAdd={(l, v) => edits.set(e.id, { attrs: { [fieldKey(l)]: v } })} />);
  return (
    <View style={{ marginTop: 18 }}>
      {fields.length ? (
        <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 2 }}>
          {fields.map((f, i) => {
            const tap = TAPS[fieldKind(f.label, f.value)];
            return (
              <View key={f.key}>
                {i ? <Rule /> : null}
                <View style={{ flexDirection: "row", alignItems: "center", minHeight: 54 }}>
                  <View style={{ flex: 1, paddingVertical: 8 }}>
                    <T v="small" c="ink3">
                      {f.label}
                    </T>
                    <EditText v="item" testID={`field-${f.key}`} value={f.value} maxLength={500} accessibilityLabel={f.label} onSave={(v) => edits.set(e.id, { attrs: { [f.key]: v || null } })} />
                  </View>
                  {tap ? <IconButton icon={tap.icon} size={19} label={`${tap.label} ${f.value}`} onPress={() => void Linking.openURL(tap.url(f.value)).catch(() => showToast("No app can do that"))} /> : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: fields.length ? 12 : 0, marginRight: -EDGE }}>
        {missing.map((label) => (
          <Chip key={label} icon="plus" label={label} onPress={() => add(label)} />
        ))}
        <Chip icon="plus" label="Own field" onPress={() => add()} testID="add-field" />
      </View>
    </View>
  );
}

function NewField({ label: given, onAdd }: { label: string; onAdd(label: string, value: string): void }) {
  const [label, setLabel] = useState(given);
  const [value, setValue] = useState("");
  const ready = fieldKey(label).length > 2 && !!value.trim();
  const add = () => {
    if (!ready) return;
    closeSheet();
    onAdd(label, value.trim());
  };
  return (
    <View>
      <Field testID="field-name" v="label" autoFocus={!given} value={label} onChangeText={setLabel} placeholder="Name, such as birthday or price" maxLength={40} />
      <Field testID="field-value" v="title" autoFocus={!!given} value={value} onChangeText={setValue} placeholder={given || "What it is"} maxLength={500} onSubmitEditing={add} returnKeyType="done" style={{ marginTop: 12, minHeight: 36 }} />
      <Button kind="primary" label="Add" testID="field-add" disabled={!ready} onPress={add} style={{ marginTop: 22 }} />
    </View>
  );
}

/** What an own type is made of: the facts its items usually have. */
export function TypeFields({ e }: { e: Entry }) {
  const { edits } = useCore();
  const [name, setName] = useState("");
  const fields = typesOf([e])[0]?.fields ?? [];
  const save = (list: string[]) => edits.set(e.id, { attrs: { fields: list } });
  const add = () => {
    const label = name.trim();
    if (fieldKey(label).length > 2 && !fields.some((f) => fieldKey(f) === fieldKey(label))) save([...fields, label[0].toUpperCase() + label.slice(1)]);
    setName("");
  };
  return (
    <View style={{ marginTop: 18, gap: 14 }}>
      <T c="ink2">Keel files every {e.title} with these facts, when you mention them.</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {fields.map((f) => (
          <Chip key={f} label={f} onClear={() => save(fields.filter((x) => x !== f))} />
        ))}
      </View>
      <Field testID="type-field" value={name} onChangeText={setName} placeholder="Add a fact, such as price" maxLength={40} onSubmitEditing={add} submitBehavior="submit" returnKeyType="done" />
    </View>
  );
}
