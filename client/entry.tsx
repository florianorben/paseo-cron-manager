import { useState } from "react";
import { Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { archiveRun, continueRun, deleteCron, deleteRun, isActive, runCron, stopRun, updateCron, type Cron, type Run } from "../shared/contracts";
import { useAgentLabel } from "./agent-select";
import { describeCron } from "./cadence";
import { lastRun, useErrorText, usePreferences, type Places } from "./data";
import { formatDate } from "./date";
import { TargetIcon } from "./form";
import { useMessages } from "./messages";
import { Button, IconButton, ListRow, Notice, useUi, type Ui } from "./ui";

export const stateColor = (ui: Ui, status: Run["status"]) => ({
  running: ui.colors.accent, waiting: ui.colors.statusWarning, succeeded: ui.colors.statusSuccess, failed: ui.colors.statusDanger, canceled: ui.colors.foregroundMuted, skipped: ui.colors.foregroundMuted,
})[status];

export function Dot({ color, hollow }: { color: string; hollow?: boolean }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: color, backgroundColor: hollow ? "transparent" : color, flexShrink: 0 }} />;
}

function useDuration() {
  const { t } = useMessages();
  return (run: Run) => {
    if (!run.endedAt || run.status === "skipped") return null;
    const seconds = Math.max(0, Math.round((Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000));
    if (seconds < 60) return t("seconds", { count: seconds });
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? t("minutes", { count: minutes }) : t("hoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  };
}

export function Entry({ cron, expanded, places, hostId, onToggle, onEdit, onDuplicate, onOpen, openAgent, narrow }: {
  cron: Cron; expanded: boolean; places: Places; hostId: string; onToggle(): void; onEdit(): void; onDuplicate(): void; onOpen(run: Run): void; openAgent?(id: string): void; /** Beside a chat there is room for icons only. */ narrow: boolean;
}) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const toast = useToast();
  const errorText = useErrorText();
  const update = useRpc(updateCron);
  const start = useRpc(runCron);
  const onError = (error: unknown) => toast.error(errorText(error));
  const toggle = useMutation({ mutationFn: () => update({ id: cron.id, enabled: !cron.enabled }), retry: false, onError });
  const run = useMutation({ mutationFn: () => start({ id: cron.id }), retry: false, onError, onSuccess: () => toast.show(t("started"), { variant: "success" }) });
  const last = lastRun(cron);
  const active = !!last && isActive(last);
  const loud = last && ["running", "waiting", "failed"].includes(last.status) ? last.status : null;
  const target = places.nameOf(cron);
  return <View style={{ backgroundColor: expanded ? ui.colors.surface1 : "transparent", borderRadius: 8, overflow: "hidden" }}>
    <ListRow inset={12} minHeight={ui.touch ? 60 : 48} expanded={expanded} onPress={onToggle} label={`${cron.name}, ${loud ? t(loud) : cron.enabled ? describeCron(cron.expression, t, locale) : t("paused")}`} trailing={<>
      <IconButton icon="Play" label={t("runNow")} busy={run.isPending || active} onPress={() => run.mutate()} />
      <IconButton icon={cron.enabled ? "Pause" : "AlarmClock"} label={t(cron.enabled ? "pause" : "resume")} busy={toggle.isPending} onPress={() => toggle.mutate()} />
    </>}>
      <Dot color={loud ? stateColor(ui, loud) : cron.enabled ? ui.colors.statusSuccess : ui.colors.foregroundMuted} hollow={!cron.enabled && !loud} />
      <View style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 6 }}>
        <Text numberOfLines={1} style={{ ...ui.text, ...(cron.enabled ? {} : { color: ui.colors.foregroundMuted }) }}>{cron.name}</Text>
        <Text numberOfLines={1} style={ui.muted}>
          {loud && <Text style={{ color: stateColor(ui, loud) }}>{t(loud)} · </Text>}
          {[describeCron(cron.expression, t, locale), cron.enabled ? cron.nextRunAt && t("nextShort", { time: formatDate(cron.nextRunAt, locale) }) : t("paused"), target].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </ListRow>
    {expanded && <Details cron={cron} target={target} hostId={hostId} onEdit={onEdit} onDuplicate={onDuplicate} onOpen={onOpen} openAgent={openAgent} narrow={narrow || ui.layout.compact} running={run.isPending || active} onRun={() => run.mutate()} />}
  </View>;
}

const SHOWN = 5;

function Details({ cron, target, hostId, onEdit, onDuplicate, onOpen, openAgent, narrow, running, onRun }: {
  cron: Cron; target: string; hostId: string; onEdit(): void; onDuplicate(): void; onOpen(run: Run): void; openAgent?(id: string): void; narrow: boolean; running: boolean; onRun(): void;
}) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const errorText = useErrorText();
  const [deleting, setDeleting] = useState(false);
  const [all, setAll] = useState(false);
  const toast = useToast();
  const remove = useRpc(deleteCron);
  const removal = useMutation({ mutationFn: () => remove({ id: cron.id }), retry: false,
    onSuccess: ({ remaining }) => { if (remaining) { setDeleting(false); setAll(true); toast.error(t("deleteRemaining", { count: remaining })); } } });
  const defaults = usePreferences();
  const agent = useAgentLabel(cron.agent ?? defaults);
  const options = (["hidden", "archive", "catchUp"] as const).filter(key => cron[key]).map(key => t(key));
  const rows: [string, string][] = [
    [t("schedule"), [describeCron(cron.expression, t, locale), cron.expression, cron.timezone].filter((value, index, list) => list.indexOf(value) === index).join(" · ")],
    [t("where"), cron.target.kind === "project" && cron.target.worktree ? t("worktreeOf", { name: target }) : target],
    [t("agent"), agent === undefined ? "…" : agent ?? t("noProvider")],
    ...(options.length ? [[t("settings"), options.join(" · ")] as [string, string]] : []),
  ];
  return <View style={{ paddingLeft: ui.touch ? 16 : 28, paddingRight: 12, paddingTop: 10, paddingBottom: 14, gap: 12 }}>
    <Markdown>{cron.prompt}</Markdown>
    <View style={{ gap: 4 }}>{rows.map(([label, value]) => <View key={label} style={{ flexDirection: "row", gap: 8 }}>
      <Text style={{ ...ui.muted, width: 96 }}>{label}</Text>
      {label === t("where") && <TargetIcon hostId={hostId} target={cron.target} name={target} />}
      <Text selectable style={{ ...ui.small, flex: 1, minWidth: 0 }}>{value}</Text>
    </View>)}</View>
    <View style={{ gap: 2 }}>
      <Text style={{ ...ui.muted, paddingBottom: 2 }}>{t("runs")}</Text>
      {!cron.runs.length && <Text style={ui.muted}>{t("noRuns")}</Text>}
      {cron.runs.slice(0, all ? undefined : SHOWN).map(run => <RunRow key={run.id} cronId={cron.id} run={run} openAgent={openAgent} narrow={narrow} onOpen={() => onOpen(run)} />)}
      {!all && cron.runs.length > SHOWN && <View style={{ flexDirection: "row", paddingTop: 4 }}><Button variant="ghost" label={t("moreRuns", { count: cron.runs.length })} onPress={() => setAll(true)} /></View>}
    </View>
    {deleting ? <View style={{ marginHorizontal: -8 }}><Notice tone="danger" title={t("deleteConfirm")} detail={removal.error ? errorText(removal.error) : t("deleteHint")}>
      <Button variant="danger" label={t("delete")} busy={removal.isPending} onPress={() => removal.mutate()} />
      <Button variant="ghost" label={t("cancel")} disabled={removal.isPending} onPress={() => setDeleting(false)} />
    </Notice></View> : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      <Button variant="primary" icon="Play" label={t("runNow")} busy={running} onPress={onRun} />
      <Button icon="Pencil" label={t("edit")} onPress={onEdit} />
      <Button icon="Copy" label={t("duplicate")} onPress={onDuplicate} />
      <Button icon="Trash2" label={t("delete")} onPress={() => setDeleting(true)} />
    </View>}
  </View>;
}

function RunRow({ cronId, run, openAgent, narrow, onOpen }: { cronId: string; run: Run; openAgent?(id: string): void; narrow: boolean; onOpen(): void }) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const errorText = useErrorText();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const remove = useRpc(deleteRun);
  const removal = useMutation({ mutationFn: () => remove({ id: cronId, runId: run.id }), retry: false, onError: error => toast.error(errorText(error)),
    // The reason why it stays then shows at the run.
    onSuccess: ({ kept }) => { if (kept) { setDeleting(false); toast.error(t("keptTitle")); } } });
  const duration = useDuration()(run);
  const detail = run.error ? errorText(run.error) : run.summary.replace(/[#*`>_]/g, "").replace(/\s+/g, " ");
  return <View>
    <ListRow inset={0} minHeight={ui.touch ? 48 : 30} onPress={run.agentId ? onOpen : undefined} label={`${t(run.status)}, ${formatDate(run.startedAt, locale)}`} trailing={<><ContinueButton size={narrow ? "icon" : "short"} cronId={cronId} run={run} openAgent={openAgent} /><RunActions cronId={cronId} run={run} />
      {!isActive(run) && <IconButton icon="Trash2" tone="danger" label={t("deleteRun")} active={deleting} onPress={() => setDeleting(value => !value)} />}</>}>
      <View style={{ paddingLeft: 6 }}><Dot color={stateColor(ui, run.status)} hollow={run.status === "skipped" || run.status === "canceled"} /></View>
      <Text style={{ ...ui.small, flexShrink: 0, fontVariant: ["tabular-nums"] }}>{formatDate(run.scheduledFor, locale)}</Text>
      <Text numberOfLines={1} style={{ ...ui.muted, flex: 1, minWidth: 0 }}>
        {[t(run.status), duration, run.trigger === "manual" && t("manual"), detail].filter(Boolean).join(" · ")}
      </Text>
    </ListRow>
    {deleting && <View style={{ marginHorizontal: -8 }}><Notice tone="danger" title={t("deleteRunConfirm")} detail={t(run.agentId ? "deleteChatHint" : "deleteRunHint")}>
      <Button variant="danger" label={t("delete")} busy={removal.isPending} onPress={() => removal.mutate()} />
      <Button variant="ghost" label={t("cancel")} disabled={removal.isPending} onPress={() => setDeleting(false)} />
    </Notice></View>}
    {!!run.kept && <Kept cronId={cronId} run={run} />}
  </View>;
}

/** Opens the chat in Paseo itself. An archived agent is restored first. */
export function ContinueButton({ cronId, run, openAgent, size }: { cronId: string; run: Run; openAgent?(id: string): void; size: "icon" | "short" | "full" }) {
  const { t } = useMessages();
  const toast = useToast();
  const errorText = useErrorText();
  const resume = useRpc(continueRun);
  const opening = useMutation({ mutationFn: () => resume({ id: cronId, runId: run.id }), retry: false, onSuccess: ({ agentId }) => openAgent?.(agentId), onError: error => toast.error(errorText(error)) });
  if (!run.agentId || !openAgent) return null;
  return size === "icon" ? <IconButton icon="MessageSquare" label={run.archived ? `${t("continueChat")}. ${t("continueHint")}` : t("continueChat")} busy={opening.isPending} onPress={() => opening.mutate()} />
    : <Button variant={size === "short" ? "ghost" : "primary"} icon="MessageSquare" label={t(size === "short" ? "continueShort" : "continueChat")} busy={opening.isPending} onPress={() => opening.mutate()} />;
}

function useArchive(cronId: string, run: Run) {
  const toast = useToast();
  const errorText = useErrorText();
  const archive = useRpc(archiveRun);
  return useMutation({ mutationFn: (force: boolean) => archive({ id: cronId, runId: run.id, force }), retry: false, onError: error => toast.error(errorText(error)) });
}

/** A worktree with work in it is only discarded on request. */
export function Kept({ cronId, run }: { cronId: string; run: Run }) {
  const { t } = useMessages();
  const archive = useArchive(cronId, run);
  return <View style={{ marginHorizontal: -8 }}><Notice tone="warning" title={t("keptTitle")} detail={run.kept ?? undefined}>
    <Button label={t("retry")} busy={archive.isPending && !archive.variables} disabled={archive.isPending} onPress={() => archive.mutate(false)} />
    {run.worktree && <Button variant="danger" label={t("discard")} busy={archive.isPending && archive.variables} disabled={archive.isPending} onPress={() => archive.mutate(true)} />}
  </Notice></View>;
}

export function RunActions({ cronId, run }: { cronId: string; run: Run }) {
  const { t } = useMessages();
  const toast = useToast();
  const errorText = useErrorText();
  const stop = useRpc(stopRun);
  const stopping = useMutation({ mutationFn: () => stop({ id: cronId, runId: run.id }), retry: false, onError: error => toast.error(errorText(error)) });
  const archive = useArchive(cronId, run);
  if (isActive(run)) return run.agentId ? <IconButton icon="Square" label={`${t("stop")}. ${t("stopHint")}`} busy={stopping.isPending} onPress={() => stopping.mutate()} /> : null;
  if (run.archived || run.kept || !run.agentId) return null;
  return <IconButton icon="Archive" label={t("archiveNow")} busy={archive.isPending} onPress={() => archive.mutate(false)} />;
}
