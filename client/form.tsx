import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, ScrollView } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MAX_NAME, previewCron, type Cron, type CronInput, type Target } from "../shared/contracts";
import { AUTOMATIC } from "../shared/models";
import { describeError } from "../shared/texts";
import { AgentSelect, useAgentLabel } from "./agent-select";
import { changeKind, dayName, HOUR_STEPS, MINUTE_STEPS, toExpression, toPlan, WEEK, type Plan, type PlanKind } from "./cadence";
import { toLocale, usePreferences, useProjectRef, type Places } from "./data";
import { formatDate } from "./date";
import { useMessages, type MessageKey } from "./messages";
import { Button, Field, IconButton, MenuItem, Notice, SwitchRow, useUi } from "./ui";

const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** What the form starts with. The target can still be missing. */
export type Draft = Omit<CronInput, "target"> & { target: Target | null; targetName: string };
export const emptyDraft = (target: Target | null, locale: string): Draft => ({
  name: "", prompt: "", expression: "0 9 * * *", timezone: deviceTimezone(), target, targetName: "", agent: null, hidden: true, archive: true, catchUp: true, locale: toLocale(locale),
});
export const toDraft = ({ name, prompt, expression, timezone, target, targetName, agent, hidden, archive, catchUp, locale }: Cron): Draft =>
  ({ name, prompt, expression, timezone, target, targetName, agent, hidden, archive, catchUp, locale });

type Problem = Extract<MessageKey, "requiredName" | "requiredPrompt" | "requiredTarget" | "requiredSchedule">;

export function CronForm({ hostId, initial, editing, places, pending, error, onSubmit, onCancel }: {
  hostId: string; initial: Draft; editing: boolean; places: Places; pending: boolean; error?: string; /** Only the changed fields matter for an existing cron. */ onSubmit(input: CronInput, changes: Partial<CronInput>): void; onCancel(): void;
}) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const [draft, setDraft] = useState(initial);
  const [plan, setPlan] = useState<Plan>(() => toPlan(initial.expression));
  const [problem, setProblem] = useState<Problem | null>(null);
  const defaults = usePreferences();
  const defaultAgent = useAgentLabel(defaults);
  const set = (fields: Partial<Draft>) => { setProblem(null); setDraft(current => ({ ...current, ...fields })); };
  const { target } = draft;
  const git = target?.kind === "project" && places.projects.some(project => project.id === target.id && project.git);

  const submit = () => {
    if (pending) return;
    const expression = toExpression(plan);
    if (!draft.name.trim()) return setProblem("requiredName");
    if (!draft.prompt.trim()) return setProblem("requiredPrompt");
    if (!target) return setProblem("requiredTarget");
    if (!expression) return setProblem("requiredSchedule");
    const { targetName: _name, ...fields } = draft;
    const input: CronInput = { ...fields, target, expression, locale: toLocale(locale) };
    // Compared with what the form started from, so that changes from another device in other fields survive.
    const changes = Object.fromEntries(Object.entries(input).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[key as keyof CronInput])));
    onSubmit(input, changes);
  };

  return <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: 16, paddingBottom: 32, gap: 18 }} keyboardShouldPersistTaps="handled">
    <Setting label={t("name")}>
      <Field label={t("name")} initialValue={draft.name} maxLength={MAX_NAME} onChangeText={name => set({ name })} placeholder={t("namePlaceholder")} disabled={pending} autoFocus={!editing && !ui.touch} />
    </Setting>
    <Setting label={t("prompt")}>
      <Field label={t("prompt")} initialValue={draft.prompt} onChangeText={prompt => set({ prompt })} placeholder={t("promptPlaceholder")} multiline minHeight={110} disabled={pending} />
    </Setting>
    <Setting label={t("where")} hint={target?.kind === "workspace" ? t("workspaceHint") : git && target?.worktree ? t("worktreeHint") : undefined}>
      <TargetPicker hostId={hostId} places={places} value={target} current={target ? places.nameOf({ target, targetName: draft.targetName }) : ""} disabled={pending} onChange={next => set({ target: next, targetName: "" })} />
      {git && <Chips label={t("place")} value={target.worktree ? "worktree" : "folder"} disabled={pending} onChange={place => set({ target: { ...target, worktree: place === "worktree" } })}
        options={[{ value: "folder", label: t("placeFolder") }, { value: "worktree", label: t("placeWorktree") }]} />}
    </Setting>
    <Schedule plan={plan} timezone={draft.timezone} disabled={pending} onPlan={next => { setProblem(null); setPlan(next); }} onTimezone={timezone => set({ timezone })} />
    <Setting label={t("afterRun")}>
      <SwitchRow label={t("hidden")} hint={t("hiddenHint")} value={draft.hidden} disabled={pending} onChange={hidden => set({ hidden })} />
      <SwitchRow label={t("archive")} hint={t("archiveHint")} value={draft.archive} disabled={pending} onChange={archive => set({ archive })} />
      <SwitchRow label={t("catchUp")} hint={t("catchUpHint")} value={draft.catchUp} disabled={pending} onChange={catchUp => set({ catchUp })} />
    </Setting>
    <Setting label={t("agent")}>
      <SwitchRow label={t("agentOwn")} hint={draft.agent ? undefined : defaultAgent === undefined ? " " : defaultAgent ? t("agentDefault", { model: defaultAgent }) : t("noProvider")}
        value={!!draft.agent} disabled={pending} onChange={own => set({ agent: own ? { model: defaults.model, thinking: defaults.thinking, mode: defaults.mode || AUTOMATIC } : null })} />
      {draft.agent && <AgentSelect values={draft.agent} disabled={pending} onChange={next => set({ agent: { ...draft.agent!, ...next } })} />}
    </Setting>
    {/* Beside the button that caused it: the field itself can be scrolled out of view. */}
    {error && <View style={{ marginHorizontal: -8 }}><Notice tone="danger" title={t("actionFailed")} detail={error} /></View>}
    {problem && <Text accessibilityRole="alert" style={{ ...ui.muted, color: ui.colors.statusDanger }}>{t(problem)}</Text>}
    <View style={{ flexDirection: "row", gap: 6 }}>
      <Button label={t(editing ? "save" : "create")} icon="Check" variant="primary" busy={pending} onPress={submit} />
      <Button label={t("cancel")} variant="ghost" disabled={pending} onPress={onCancel} />
    </View>
  </ScrollView>;
}

function Setting({ label, hint, danger, children }: { label: string; hint?: string; danger?: boolean; children: ReactNode }) {
  const ui = useUi();
  return <View style={{ gap: 8 }}>
    <Text style={{ ...ui.small, fontWeight: "500" }}>{label}</Text>
    {children}
    {!!hint && <Text style={{ ...ui.muted, ...(danger ? { color: ui.colors.statusDanger } : {}) }}>{hint}</Text>}
  </View>;
}

function Chips<Value extends string | number>({ label, value, options, disabled, onChange }: {
  label: string; value: Value | readonly Value[]; options: readonly { value: Value; label: string }[]; disabled?: boolean; onChange(value: Value): void;
}) {
  const selected = Array.isArray(value) ? value : [value];
  return <View accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
    {options.map(option => <Button key={option.value} label={option.label} selected={selected.includes(option.value)} disabled={disabled} onPress={() => onChange(option.value)} />)}
  </View>;
}

const KINDS: [PlanKind, MessageKey][] = [["minutes", "kindMinutes"], ["hours", "kindHours"], ["daily", "kindDaily"], ["weekly", "kindWeekly"], ["monthly", "kindMonthly"], ["custom", "kindCustom"]];

function Schedule({ plan, timezone, disabled, onPlan, onTimezone }: { plan: Plan; timezone: string; disabled: boolean; onPlan(plan: Plan): void; onTimezone(value: string): void }) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const preview = useRpc(previewCron);
  const expression = toExpression(plan);
  const { data } = useQuery({
    queryKey: ["cron-manager", "preview", expression, timezone.trim()], enabled: !!expression, placeholderData: keepPreviousData, staleTime: 30_000, retry: 1,
    queryFn: () => preview({ expression: expression!, timezone: timezone.trim() }),
  });
  const problem = !!expression && !!data && (!data.timezone || !data.runs.length);
  const next = data && expression ? problem ? data.timezone ? t("neverRuns") : undefined : t("next", { times: data.runs.map(time => formatDate(time, locale)).join(" · ") }) : undefined;
  const small = { width: ui.touch ? 110 : 90 };
  return <>
    <Setting label={t("schedule")} hint={next} danger={problem}>
      <Chips label={t("schedule")} value={plan.kind} disabled={disabled} options={KINDS.map(([value, key]) => ({ value, label: t(key) }))} onChange={kind => { if (kind !== plan.kind) onPlan(changeKind(plan, kind)); }} />
      {plan.kind === "minutes" && <Chips label={t("every")} value={plan.every} disabled={disabled} options={MINUTE_STEPS.map(count => ({ value: count, label: t("minutesShort", { count }) }))} onChange={every => onPlan({ ...plan, every })} />}
      {plan.kind === "hours" && <Chips label={t("every")} value={plan.every} disabled={disabled} options={HOUR_STEPS.map(count => ({ value: count, label: t("hoursShort", { count }) }))} onChange={every => onPlan({ ...plan, every })} />}
      {plan.kind === "weekly" && <Chips label={t("kindWeekly")} value={plan.days} disabled={disabled} options={WEEK.map(day => ({ value: day, label: dayName(day, locale) }))}
        onChange={day => onPlan({ ...plan, days: plan.days.includes(day) ? plan.days.filter(item => item !== day) : [...plan.days, day] })} />}
      {plan.kind === "custom" && <>
        <Field label={t("kindCustom")} initialValue={plan.expression} onChangeText={value => onPlan({ ...plan, expression: value })} placeholder="0 9 * * 1-5" mono disabled={disabled} />
        <Text style={ui.muted}>{t("cronHelp")}</Text>
      </>}
      {(plan.kind === "monthly" || "time" in plan) && <View style={{ flexDirection: "row", gap: 12 }}>
        {plan.kind === "monthly" && <View style={{ gap: 4 }}><Text style={ui.muted}>{t("dayOfMonth")}</Text>
          <View style={small}><Field label={t("dayOfMonth")} initialValue={plan.day ? String(plan.day) : ""} maxLength={2} numeric disabled={disabled} onChangeText={value => onPlan({ ...plan, day: /^\d+$/.test(value) ? Number(value) : 0 })} /></View></View>}
        {"time" in plan && <View style={{ gap: 4 }}><Text style={ui.muted}>{t("time")}</Text>
          <View style={small}><Field label={t("time")} initialValue={plan.time} maxLength={5} placeholder={t("timePlaceholder")} disabled={disabled} onChangeText={time => onPlan({ ...plan, time })} /></View></View>}
      </View>}
      {plan.kind === "monthly" && plan.day > 28 && <Text style={ui.muted}>{t("monthHint")}</Text>}
    </Setting>
    <Setting label={t("timezone")} danger hint={data && !data.timezone ? describeError(toLocale(locale), "timezone-invalid") : undefined}>
      <Field label={t("timezone")} initialValue={timezone} onChangeText={onTimezone} placeholder="Europe/Berlin" disabled={disabled} />
    </Setting>
  </>;
}

/** Opens in place, because the form can sit in a sheet, where a second sheet would cover it. */
function TargetPicker({ hostId, places, value, current, disabled, onChange }: { hostId: string; places: Places; value: Target | null; current: string; disabled: boolean; onChange(target: Target): void }) {
  const ui = useUi();
  const { t } = useMessages();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase().split(/\s+/);
  const matches = (...names: (string | null)[]) => words.every(word => names.join(" ").toLowerCase().includes(word));
  const projects = places.projects.filter(project => matches(project.name));
  const workspaces = places.workspaces.filter(workspace => matches(workspace.name, workspace.project));
  const toggle = () => { setSearch(""); setOpen(shown => !shown); };
  const pick = (target: Target) => { onChange(target); toggle(); };
  const heading = (label: string) => <Text style={{ ...ui.muted, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>{label}</Text>;
  return <View style={{ borderWidth: 1, borderColor: ui.edge, borderRadius: 8, paddingVertical: 2 }}>
    <MenuItem icon={value ? <TargetIcon hostId={hostId} target={value} name={current} /> : "Folder"} label={value ? current : t("chooseTarget")} disabled={disabled} onPress={toggle}
      trailing={<IconButton icon={open ? "ChevronUp" : "ChevronDown"} label={t("chooseTarget")} disabled={disabled} onPress={toggle} />} />
    {open && <>
      <View style={{ paddingHorizontal: 6, paddingVertical: 4 }}><Field label={t("targetSearch")} initialValue={search} onChangeText={setSearch} autoFocus={!ui.touch} /></View>
      <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {projects.length > 0 && heading(t("projects"))}
        {projects.map(project => { const target: Target = { kind: "project", id: project.id, worktree: false };
          return <MenuItem key={project.id} icon={<TargetIcon hostId={hostId} target={target} name={project.name} />} label={project.name} selected={value?.kind === "project" && value.id === project.id} onPress={() => pick(target)} />; })}
        {workspaces.length > 0 && heading(t("workspaces"))}
        {workspaces.map(workspace => <MenuItem key={workspace.id} icon="PanelsTopLeft" label={workspace.name} detail={workspace.project ?? undefined} selected={value?.kind === "workspace" && value.id === workspace.id}
          onPress={() => pick({ kind: "workspace", id: workspace.id })} />)}
        {!projects.length && !workspaces.length && <Text style={{ ...ui.muted, padding: 12 }}>{t("noMatch")}</Text>}
      </ScrollView>
    </>}
  </View>;
}

export function TargetIcon({ hostId, target, name }: { hostId: string; target: Target; name: string }) {
  const ui = useUi();
  const reference = useProjectRef(hostId, target.kind === "project" ? target.id : null);
  if (reference) return <ProjectIcon project={reference} displayName={name} size={14} />;
  return <Icon size={14} name={target.kind === "workspace" ? "PanelsTopLeft" : "Folder"} color={ui.colors.foregroundMuted} />;
}
