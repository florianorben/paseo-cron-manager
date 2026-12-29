import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { AUTOMATIC, formatModelSelection, parseModelSelection, resolveAgent, resolveModel, type AgentSettings, type Option } from "../shared/models";
import { useProviders } from "./data";
import { useMessages } from "./messages";

/** Provider, model, thinking level and permissions, in the settings and in the form of a cron. */
export function AgentSelect({ values, disabled, onChange }: { values: AgentSettings; disabled: boolean; onChange(values: Partial<AgentSettings>): void }) {
  const { t } = useMessages();
  const { providers, loading } = useProviders();
  const { provider, model } = parseModelSelection(values.model);
  const current = providers.find(item => item.id === provider);
  const agent = resolveAgent(values, providers);
  const effective = parseModelSelection(agent?.provider ?? "");
  const used = providers.find(item => item.id === effective.provider);
  const choices = (options: readonly Option[] = []) => [{ label: t("modelDefault"), value: "" }, ...options.map(item => ({ label: item.label, value: item.id }))];
  /** A choice that is offline right now stays selected instead of silently showing another one. */
  const keep = (options: { label: string; value: string }[], selected: string) =>
    options.some(option => option.value === selected) ? options : [...options, { label: loading ? selected : t("modelUnavailable", { name: selected }), value: selected }];
  return <SettingsCard>
    <SettingsSelect label={t("modelProvider")} value={provider} disabled={disabled}
      hint={values.model || loading ? undefined : t("modelAutoHint", { model: resolveModel("", providers) ?? "–" })}
      options={keep([{ label: t("modelAuto"), value: "" }, ...providers.map(item => ({ label: item.label, value: item.id }))], provider)}
      onValueChange={next => onChange({ model: formatModelSelection(next, providers.find(item => item.id === next)?.defaultModelId ?? ""), /* The modes of another provider have other names. */ mode: AUTOMATIC })} />
    {!!provider && <SettingsSelect label={t("modelModel")} value={model} disabled={disabled}
      options={keep([{ label: t("modelDefault"), value: "" }, ...(current?.models ?? []).map(item => ({ label: item.label, value: item.id }))], model)}
      onValueChange={next => onChange({ model: formatModelSelection(provider, next) })} />}
    {/* Show what really applies, so a level that this model lacks reads as the default. */}
    {!!used && <SettingsSelect label={t("thinking")} value={agent?.thinking?.id ?? ""} disabled={disabled}
      options={choices(used.models.find(item => item.id === effective.model)?.thinking)} onValueChange={thinking => onChange({ thinking })} />}
    {!!used && <SettingsSelect label={t("mode")} value={agent?.mode?.id ?? ""} disabled={disabled} options={choices(used.modes)} onValueChange={mode => onChange({ mode })} />}
  </SettingsCard>;
}

/** Such as "claude/opus · Medium · Auto mode". Null when no provider is ready, undefined while they load. */
export function useAgentLabel(values: AgentSettings): string | null | undefined {
  const { providers, loading } = useProviders();
  if (loading) return undefined;
  const agent = resolveAgent(values, providers);
  return agent && [agent.provider, agent.thinking?.label, agent.mode?.label].filter(Boolean).join(" · ");
}
