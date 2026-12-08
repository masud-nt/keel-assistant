import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, Pressable, View } from "react-native";
import { ApiError, type Api, type ApiConfig } from "../api/client";
import { colors, ui } from "../ui/theme";

type Props = {
  initial: ApiConfig | null;
  makeApi: (c: ApiConfig) => Pick<Api, "getSettings" | "putSettings">;
  onSave: (c: ApiConfig) => Promise<void> | void;
};

export function SettingsView({ initial, makeApi, onSave }: Props) {
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? "");
  const [token, setToken] = useState(initial?.token ?? "");
  const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const [tz, setTz] = useState("");
  const [brief, setBrief] = useState("");
  const [review, setReview] = useState("");
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  const cfg = () => ({ baseUrl: baseUrl.trim(), token: token.trim() });

  async function loadPrefs(api: Pick<Api, "getSettings">) {
    const s = await api.getSettings();
    setTz(s.tz);
    setBrief(s.brief_time ?? "");
    setReview(s.review_time ?? "");
  }

  useEffect(() => {
    if (initial) loadPrefs(makeApi(initial)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function test() {
    setStatus(null);
    try {
      await loadPrefs(makeApi(cfg()));
      setStatus({ text: "Connected", ok: true });
    } catch (e) {
      const st = e instanceof ApiError ? e.status : -1;
      setStatus({ text: st === 401 ? "Check your token" : st === 0 ? "Can't reach server" : `Error ${st}`, ok: false });
    }
  }

  async function save() {
    await onSave(cfg());
    setStatus({ text: "Saved", ok: true });
    loadPrefs(makeApi(cfg())).catch(() => {});
  }

  async function savePrefs() {
    setPrefsMsg(null);
    try {
      await makeApi(cfg()).putSettings({ tz: tz.trim(), ...(brief ? { brief_time: brief.trim() } : {}), ...(review ? { review_time: review.trim() } : {}) });
      setPrefsMsg("Preferences saved");
    } catch (e) {
      setPrefsMsg(e instanceof ApiError && e.status === 400 ? "Check timezone (e.g. Asia/Dhaka) and times (HH:MM)" : "Couldn't save");
    }
  }

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Text style={ui.h1}>Connection</Text>
      <Text style={ui.label}>Server URL</Text>
      <TextInput style={ui.input} value={baseUrl} onChangeText={setBaseUrl} placeholder="https://…workers.dev" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Text style={ui.label}>Token</Text>
      <TextInput style={ui.input} value={token} onChangeText={setToken} placeholder="API token" autoCapitalize="none" autoCorrect={false} secureTextEntry />
      <Pressable style={ui.ghostButton} onPress={test}>
        <Text style={ui.ghostText}>Test connection</Text>
      </Pressable>
      <Pressable style={ui.button} onPress={save}>
        <Text style={ui.buttonText}>Save connection</Text>
      </Pressable>
      {status && <Text style={{ marginTop: 10, color: status.ok ? colors.ok : colors.danger }}>{status.text}</Text>}

      <View style={{ height: 24 }} />
      <Text style={ui.h1}>Preferences</Text>
      <Text style={ui.label}>Timezone</Text>
      <TextInput style={ui.input} value={tz} onChangeText={setTz} placeholder="Asia/Dhaka" autoCapitalize="none" autoCorrect={false} />
      <Text style={ui.label}>Morning brief (HH:MM)</Text>
      <TextInput style={ui.input} value={brief} onChangeText={setBrief} placeholder="08:00" keyboardType="numbers-and-punctuation" />
      <Text style={ui.label}>Evening review (HH:MM)</Text>
      <TextInput style={ui.input} value={review} onChangeText={setReview} placeholder="21:00" keyboardType="numbers-and-punctuation" />
      <Pressable style={ui.button} onPress={savePrefs}>
        <Text style={ui.buttonText}>Save preferences</Text>
      </Pressable>
      {prefsMsg && <Text style={{ marginTop: 10, color: colors.muted }}>{prefsMsg}</Text>}
    </ScrollView>
  );
}
