import { View } from "react-native";
import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Loading, SettingsAction, SettingsCard, SettingsSection, SettingsSelect, useToast } from "@getpaseo/plugin/client/ui";
import { preferences, type preferencesSchema, type Preferences } from "../shared/preferences";
import { AgentSelect } from "./agent-select";
import { useMessages } from "./messages";
import { UiProvider } from "./ui";

type Ready = Extract<ReturnType<typeof useSettings<typeof preferencesSchema>>, { status: "ready" }>;

export function PreferencesScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(preferences);
  const { t } = useMessages();
  if (settings.status === "loading") return <Loading />;
  if (settings.status !== "ready") return <SettingsSection title={t("settings")}><SettingsCard>
    <SettingsAction label={t("settingsError")} hint={settings.error} actionLabel={t("retry")} onPress={() => void settings.reload()} />
    {settings.status === "invalid" && <SettingsAction label={t("resetHint")} actionLabel={t("reset")} onPress={() => void settings.reset()} />}
  </SettingsCard></SettingsSection>;
  return <UiProvider theme={theme} layout={layout} language={settings.values.language}><Editor settings={settings} /></UiProvider>;
}

/** Every change is saved at once, as in Paseo's own settings. */
function Editor({ settings }: { settings: Ready }) {
  const { t } = useMessages();
  const toast = useToast();
  const { values, saving } = settings;
  const patch = async (partial: Partial<Preferences>) => {
    if (!await settings.save({ ...values, ...partial }, settings.revision)) toast.error(t("settingsError"));
  };
  return <View style={{ gap: 20 }}>
    <SettingsSection title={t("agent")} info={t("agentInfo")}><AgentSelect values={values} disabled={saving} onChange={next => void patch(next)} /></SettingsSection>
    <SettingsSection title={t("notifications")}><SettingsCard>
      <SettingsSelect<Preferences["notify"]> label={t("notify")} hint={t("notifyHint")} value={values.notify} disabled={saving}
        options={[{ label: t("notifyProblems"), value: "problems" }, { label: t("notifyAll"), value: "all" }, { label: t("notifyNone"), value: "none" }]}
        onValueChange={notify => void patch({ notify })} />
    </SettingsCard></SettingsSection>
    <SettingsSection title={t("appearance")}><SettingsCard>
      <SettingsSelect<Preferences["language"]> label={t("language")} hint={t("languageHint")} value={values.language} disabled={saving}
        options={[{ label: t("languageAuto"), value: "auto" }, { label: "English", value: "en" }, { label: "Deutsch", value: "de" }]}
        onValueChange={language => void patch({ language })} />
    </SettingsCard></SettingsSection>
    <SettingsSection title={t("settings")}><SettingsCard>
      <SettingsAction label={t("resetHint")} actionLabel={t("reset")} disabled={saving} onPress={() => {
        void settings.reset().then(done => { if (done) toast.show(t("savedSettings"), { variant: "success" }); else toast.error(t("settingsError")); });
      }} />
    </SettingsCard></SettingsSection>
  </View>;
}
