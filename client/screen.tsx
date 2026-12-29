import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useRpc, useWorkspace, type PluginScreenProps, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { AgentChat, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { createCron, updateCron, type Cron, type CronInput, type Run } from "../shared/contracts";
import { useCrons, useErrorText, usePlaces, usePreferences } from "./data";
import { formatDate } from "./date";
import { ContinueButton, Dot, Entry, Kept, RunActions, stateColor } from "./entry";
import { CronForm, emptyDraft, toDraft, type Draft } from "./form";
import { useMessages } from "./messages";
import { Button, Empty, IconButton, Notice, PanelRoot, Spinner, Toolbar, UiProvider, useUi } from "./ui";

export function CronScreen({ theme, layout, host, params, navigation }: PluginScreenProps) {
  const { language } = usePreferences();
  const { cron, run } = params as { cron?: string; run?: string };
  return <PanelRoot theme={theme} layout={layout} language={language}>
    <Crons key={host.id} hostId={host.id} openAgent={navigation ? id => navigation.openAgent({ agentId: id }) : undefined} opened={cron && run ? `${cron} ${run}` : undefined} />
  </PanelRoot>;
}

/** The crons that work in the project of the workspace. */
export function ExplorerPanel({ theme, layout, host, workspaceId, openScreen, navigation }: PluginWorkspacePanelProps) {
  const { language } = usePreferences();
  const workspace = useWorkspace(workspaceId, ({ projectId, projectDisplayName }) => ({ projectId, projectDisplayName }));
  return <PanelRoot theme={theme} layout={layout} language={language}>
    {workspace && <Crons key={`${host.id} ${workspace.projectId}`} hostId={host.id} openAgent={navigation ? id => navigation.openAgent({ agentId: id }) : undefined}
      single={{ id: workspace.projectId ?? null, workspaceId, name: workspace.projectDisplayName ?? "", openAll: () => openScreen({ screenId: "crons" }) }} />}
  </PanelRoot>;
}

type Form = { /** Null creates a new cron. */ id: string | null; draft: Draft };

function Crons({ hostId, opened, single, openAgent }: { hostId: string; openAgent?(id: string): void; /** IDs of a cron and its run, from a notification. */ opened?: string; single?: { id: string | null; workspaceId: string; name: string; openAll(): void } }) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const { update, failed } = useCrons();
  const places = usePlaces();
  const errorText = useErrorText();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [chat, setChat] = useState<string | null>(opened ?? null);
  useEffect(() => { if (opened) setChat(opened); }, [opened]);
  const create = useRpc(createCron);
  const change = useRpc(updateCron);
  const save = useMutation({
    mutationFn: async ({ id, input, changes }: { id: string | null; input: CronInput; changes: Partial<CronInput> }) => {
      if (!id) return (await create(input)).id;
      await change({ id, ...changes });
      return id;
    },
    retry: false, onSuccess: id => { setForm(null); setExpanded(id); },
  });

  if (!update) return failed ? <Notice tone="danger" title={t("connectionFailed")} detail={failed} /> : <Spinner label={t("loading")} />;
  if (update.status === "unreadable") return <Notice tone="danger" title={t("unreadable")} detail={`${t("unreadableHint", { path: update.path })}\n\n${update.detail}`} />;

  const [cronId, runId] = chat?.split(" ") ?? [];
  const cron = update.crons.find(item => item.id === cronId);
  const run = cron?.runs.find(item => item.id === runId);
  if (cron && run) return <Chat cron={cron} run={run} openAgent={openAgent} onClose={() => setChat(null)} />;

  const open = (next: Form) => { save.reset(); setForm(next); };
  const close = () => { if (!save.isPending) setForm(null); };
  const title = t(form?.id ? "editCron" : "newCron");
  const editor = form && <CronForm key={form.id ?? "new"} hostId={hostId} initial={form.draft} editing={!!form.id} places={places} pending={save.isPending} error={save.error ? errorText(save.error) : undefined}
    onSubmit={(input, changes) => save.mutate({ id: form.id, input, changes })} onCancel={close} />;
  // A pointer edits in place. On touch the sheet keeps the focused field above the keyboard.
  if (editor && !ui.touch) return <>
    <Toolbar><IconButton icon="ArrowLeft" label={t("back")} disabled={save.isPending} onPress={close} /><Text numberOfLines={1} style={{ ...ui.small, flex: 1, minWidth: 0, paddingLeft: 4 }}>{title}</Text></Toolbar>
    {editor}
  </>;

  const crons = update.crons.filter(item => !single || (item.target.kind === "workspace" && item.target.id === single.workspaceId) || (single.id !== null && places.projectOf(item.target) === single.id))
    // What runs next comes first, paused ones last.
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? "~").localeCompare(b.nextRunAt ?? "~") || a.name.localeCompare(b.name));
  const active = crons.filter(item => item.enabled).length;
  const add = () => open({ id: null, draft: emptyDraft(!single ? null : single.id ? { kind: "project", id: single.id, worktree: false } : { kind: "workspace", id: single.workspaceId }, locale) });
  return <>
    <Toolbar>
      <Text numberOfLines={1} style={{ ...ui.muted, flex: 1, minWidth: 0, paddingLeft: 4 }}>{[single?.name, crons.length > 0 && t("activeCount", { count: active })].filter(Boolean).join(" · ")}</Text>
      {single && <IconButton icon="Maximize2" label={t("openCrons")} onPress={single.openAll} />}
      <IconButton icon="Plus" label={t("newCron")} onPress={add} />
    </Toolbar>
    <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ width: "100%", maxWidth: 820, alignSelf: "center", padding: 8, paddingBottom: 32, gap: 2 }} keyboardShouldPersistTaps="handled">
      {failed && <Notice tone="warning" title={t("connectionFailed")} detail={failed} />}
      {!crons.length && <Empty icon="AlarmClock" title={t(update.crons.length ? "emptyProject" : "empty")} detail={t("emptyHint")}><Button icon="Plus" variant="primary" label={t("newCron")} onPress={add} /></Empty>}
      {crons.map(item => <Entry key={item.id} openAgent={openAgent} narrow={!!single} cron={item} hostId={hostId} places={places} expanded={expanded === item.id} onToggle={() => setExpanded(current => current === item.id ? null : item.id)}
        onEdit={() => open({ id: item.id, draft: toDraft(item) })} onDuplicate={() => open({ id: null, draft: { ...toDraft(item), name: t("copyOf", { name: item.name }) } })} onOpen={next => setChat(`${item.id} ${next.id}`)} />)}
    </ScrollView>
    {editor && <Modal title={title} open onOpenChange={next => { if (!next) close(); }}>
      <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, gap: 0 }}><UiProvider theme={ui.theme} layout={ui.layout} language={ui.language}>{editor}</UiProvider></Modal.Content>
    </Modal>}
  </>;
}

/** The only place where the agent of a hidden run can be seen, answered and continued. */
function Chat({ cron, run, openAgent, onClose }: { cron: Cron; run: Run; openAgent?(id: string): void; onClose(): void }) {
  const ui = useUi();
  const { t, locale } = useMessages();
  const errorText = useErrorText();
  return <>
    <Toolbar>
      <IconButton icon="ArrowLeft" label={t("back")} onPress={onClose} />
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4 }}>
        <Dot color={stateColor(ui, run.status)} />
        <Text numberOfLines={1} style={{ ...ui.small, flexShrink: 1 }}>{cron.name}</Text>
        <Text numberOfLines={1} style={{ ...ui.muted, flexShrink: 1 }}>{[t(run.status), formatDate(run.startedAt, locale), run.archived ? t("archived") : run.archiveAt && t("archivesAt", { time: formatDate(run.archiveAt, locale) })].filter(Boolean).join(" · ")}</Text>
      </View>
      <ContinueButton size={ui.layout.compact ? "icon" : "full"} cronId={cron.id} run={run} openAgent={openAgent} />
      <RunActions cronId={cron.id} run={run} />
    </Toolbar>
    {!!run.error && <Notice tone="danger" title={t(run.status)} detail={errorText(run.error)} />}
    {!!run.kept && <View style={{ paddingHorizontal: 8 }}><Kept cronId={cron.id} run={run} /></View>}
    {run.agentId && <View style={{ flex: 1, minHeight: 0 }}><AgentChat agentId={run.agentId} composer={run.archived ? false : { controls: "none" }} /></View>}
  </>;
}
