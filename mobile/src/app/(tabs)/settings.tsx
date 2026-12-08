import { createApi } from "../../api/client";
import { useConfig } from "../../config/ConfigContext";
import { SettingsView } from "../../screens/SettingsView";

export default function SettingsScreen() {
  const { config, save, ready } = useConfig();
  if (!ready) return null;
  return <SettingsView initial={config} makeApi={createApi} onSave={save} />;
}
