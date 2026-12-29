import { randomUUID } from "node:crypto";
import type { PaseoApi } from "@getpaseo/client";
import type { PluginNotifications } from "@getpaseo/plugin/server";
import { isActive, type Cron, type Run } from "../shared/contracts";
import { nextRun } from "../shared/cron";
import { collectAvailableProviders, resolveAgent } from "../shared/models";
import type { Preferences } from "../shared/preferences";
import { describeError, text as phrase } from "../shared/texts";
import { fail, isLoose, MAX_RUNS, type Store } from "./store";

/** A run this late was missed: the computer slept or Paseo was closed. */
export const GRACE = 2 * 60_000;
/** Agents can answer again on their own, such as when a script in the background ends. Archiving would stop both. */
export const ARCHIVE_DELAY = 30 * 60_000;
/** Work in the background postpones archiving, but something like a dev server never ends. */
export const BACKGROUND_LIMIT = 6 * 60 * 60_000;
const SUMMARY = 600;

export interface SchedulerOptions {
  store: Store;
  api(): Promise<PaseoApi>;
  restoreWorkspace(id: string): Promise<void>;
  restoreAgent(id: string): Promise<void>;
  /** Removes the agent and its chat for good. */ deleteAgent(id: string): Promise<void>;
  daemonStart(): Promise<string>;
  preferences(): Promise<Preferences>;
  notify: PluginNotifications["send"];
  /** Between two looks at an agent that waits for the user or cannot be reached. */
  pause?: number;
}

const text = (error: unknown) => error instanceof Error ? error.message : String(error);
const shorten = (value: string) => value.length > SUMMARY ? `${value.slice(0, SUMMARY)}…` : value;

export function createScheduler({ store, api, restoreWorkspace, restoreAgent, deleteAgent, daemonStart, preferences, notify, pause = 3_000 }: SchedulerOptions) {
  let stopped = false;
  let ticking = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let unreachable = false;
  /** Runs this process follows. */
  const followed = new Set<string>();
  /** Runs the user is stopping. The archived agent then reports a normal end, which must not count. */
  const stopping = new Set<string>();
  const sleep = (time: number) => new Promise<void>(resolve => { setTimeout(resolve, time).unref?.(); });
  const following = (cronId: string, run: Run) => {
    if (followed.has(run.id)) return;
    followed.add(run.id);
    void follow(cronId, run).catch(error => console.error("A run could not be followed:", error)).finally(() => followed.delete(run.id));
  };

  async function send(cron: Cron, run: Run) {
    // Paseo itself reports on agents in the workspace list.
    if (!run.hidden && run.agentId) return;
    const { notify: wanted, language } = await preferences();
    if (wanted === "none" || (wanted === "problems" && run.status === "succeeded")) return;
    const locale = language === "auto" ? cron.locale : language;
    const body = run.status === "waiting" ? phrase(locale, "waiting") : run.error ? describeError(locale, run.error) : run.summary || phrase(locale, "succeeded");
    await notify({ title: cron.name, body, key: `${run.id}:${run.status}`, open: { type: "screen", screenId: "crons", params: { cron: cron.id, run: run.id } } });
  }
  const report = (...input: Parameters<typeof send>) => send(...input).catch(error => console.error("The notification failed:", error));

  /** Creates the agent. Every ID is stored at once, so that a crash loses nothing. */
  async function launch(cron: Cron, run: Run): Promise<Run> {
    const paseo = await api();
    const { entries } = await paseo.providers.waitForReady({ timeoutMs: 60_000 }).catch(() => paseo.providers.snapshot());
    const { provider, mode, thinking } = resolveAgent(cron.agent ?? await preferences(), collectAvailableProviders(entries)) ?? fail("provider-missing");
    const agent = {
      config: { provider, ...(mode ? { modeId: mode.id } : {}), ...(thinking ? { thinkingOptionId: thinking.id } : {}) },
      title: cron.name, prompt: cron.prompt, background: run.hidden, labels: { "cron-manager.cron": cron.id, "cron-manager.run": run.id },
    };
    const save = async (fields: Partial<Run>) => { run = { ...run, ...fields }; await store.editRun(cron.id, run.id, fields); };

    if (cron.target.kind === "workspace") {
      const workspace = paseo.workspaces.ref(cron.target.id);
      const found = await workspace.refresh();
      if (!found || found.archivingAt) fail("workspace-missing");
      await save({ agentId: (await workspace.agents.create(agent)).id });
      return run;
    }
    const { id, worktree } = cron.target;
    const project = (await paseo.projects.list()).projects.find(item => item.projectId === id) ?? fail("project-missing");
    const branch = worktree && project.projectKind === "git";
    const workspace = await paseo.workspaces.create({
      title: cron.name, background: run.hidden,
      // Branches off the default branch. Paseo names the new branch after the prompt, as for its own worktrees.
      ...(branch ? {
        source: { kind: "worktree", cwd: project.projectRootPath, projectId: id, action: "branch-off" }, firstAgentContext: { prompt: cron.prompt, attachments: [] },
      } : { source: { kind: "directory", path: project.projectRootPath, projectId: id } }),
    });
    await save({ workspaceId: workspace.id, worktree: branch });
    try {
      await save({ agentId: (await workspace.agents.create(agent)).id });
    } catch (error) {
      // An empty workspace is of no use. The reason of the failure matters more than a failed cleanup.
      const result = await workspace.archive({ force: true }).catch(() => null);
      if (result?.archivedAt) await save({ archived: true });
      throw error;
    }
    return run;
  }

  async function finish(cronId: string, run: Run, fields: Pick<Run, "status"> & Partial<Run>) {
    const now = store.now();
    const ended = { ...run, ...fields, endedAt: now.toISOString() };
    // Without a living agent there is nothing to wait for.
    const later = ended.archive && (ended.status === "succeeded" || (ended.status === "failed" && !!ended.agentId && ended.error !== "daemon-restarted"));
    // False when it was stopped in the meantime or the cron is gone.
    if (!await store.editRun(cronId, run.id, { ...fields, endedAt: ended.endedAt, archiveAt: later ? new Date(now.getTime() + ARCHIVE_DELAY).toISOString() : null }, isActive)) return;
    const cron = await store.get(cronId).catch(() => null);
    if (cron && ended.status !== "canceled") await report(cron, ended);
    if (ended.archive && !later && !(await store.list()).some(item => item.runs.some(entry => entry.id === run.id && entry.continued))) await archive(cronId, run.id, false);
    await tidy(cronId);
  }

  async function start(cron: Cron, run: Run) {
    try { following(cron.id, await launch(cron, run)); }
    catch (error) {
      const latest = (await store.list()).find(item => item.id === cron.id)?.runs.find(item => item.id === run.id) ?? run;
      await finish(cron.id, latest, { status: "failed", error: text(error) });
    }
  }

  /** Waits for the agent. Survives lost connections, and reports once when the agent needs an answer. */
  async function follow(cronId: string, run: Run) {
    if (!run.agentId) return finish(cronId, run, { status: "failed", error: "agent-missing" });
    const { agentId } = run;
    let failures = 0;
    let closed = 0;
    while (!stopped) {
      try {
        const agent = (await api()).agents.ref(agentId);
        const result = await agent.waitForFinish(60_000);
        if (stopped) return;
        failures = 0;
        if (stopping.has(run.id)) { await sleep(pause); continue; }
        if (result.status === "timeout") continue;
        if (result.status === "permission") {
          if (await store.editRun(cronId, run.id, { status: "waiting" }, item => item.status === "running")) {
            const cron = await store.get(cronId).catch(() => null);
            if (cron) await report(cron, { ...run, status: "waiting" });
          }
          do {
            await sleep(pause);
            if (stopped) return;
          } while ((await agent.refresh())?.agent.pendingPermissions?.length);
          await store.editRun(cronId, run.id, { status: "running" }, item => item.status === "waiting");
          continue;
        }
        // Paseo closes agents when it quits, which looks like a normal end. If it does, this process ends too.
        if (result.final?.status === "closed" && !result.final.archivedAt && ++closed <= 3) { await sleep(pause); continue; }
        const summary = shorten((result.lastMessage ?? "").trim());
        if (result.final?.archivedAt) return await finish(cronId, run, {
          // Archived by the user. A hidden workspace without its agent is of no use.
          status: "canceled", summary, archived: !run.workspaceId, archive: run.archive || run.hidden,
        });
        return await finish(cronId, run, result.status === "error" ? { status: "failed", summary, error: result.error ?? "agent-missing" } : { status: "succeeded", summary });
      } catch (error) {
        if (stopped) return;
        failures += 1;
        if (failures === 1) console.error("An agent could not be reached:", error);
        if (failures >= 20) return finish(cronId, run, { status: "failed", error: text(error) });
        await sleep(pause);
      }
    }
  }

  /** Archives what a run created. Without `force`, uncommitted changes in a worktree keep it, and the reason is stored. */
  async function archive(cronId: string, runId: string, force: boolean): Promise<string | null> {
    const run = (await store.get(cronId)).runs.find(item => item.id === runId) ?? fail("cron-missing");
    if (run.archived || !(run.agentId || run.workspaceId)) return null;
    if (isActive(run)) fail("still-running");
    const kept = await discard(run, force);
    await store.editRun(cronId, runId, kept === null ? { archived: true, kept: null, continued: false, archiveAt: null } : { kept, archiveAt: null });
    return kept;
  }
  /** Marked first, so that a run that ends right now is not archived under the user's hands. */
  async function continueRun(cronId: string, runId: string): Promise<string> {
    const run = (await store.get(cronId)).runs.find(item => item.id === runId) ?? fail("cron-missing");
    const agentId = run.agentId ?? fail("agent-missing");
    const agent = (await api()).agents.ref(agentId);
    const workspaceId = run.workspaceId ?? (await agent.refresh())?.agent.workspaceId ?? fail("agent-missing");
    const workspace = (await api()).workspaces.ref(workspaceId);
    await store.editRun(cronId, runId, { continued: true, archiveAt: null });
    try {
      // Asks Paseo itself, because the agent can also be archived or restored outside of the plugin.
      if (!await workspace.refresh()) {
        // An open workspace that the user has archived stays that way.
        if (!run.workspaceId) fail("workspace-missing");
        await restoreWorkspace(workspaceId);
      }
      if ((await agent.refresh() ?? fail("agent-missing")).agent.archivedAt) await restoreAgent(agentId);
      await store.editRun(cronId, runId, { archived: false, kept: null });
    } catch (error) {
      await store.editRun(cronId, runId, { continued: run.continued, archiveAt: run.archiveAt });
      throw error;
    }
    return agentId;
  }
  /** Paseo ends the turn of an agent when it is archived. Uncommitted changes in a worktree stay. */
  async function stopRun(cronId: string, runId: string) {
    const run = (await store.get(cronId)).runs.find(item => item.id === runId) ?? fail("cron-missing");
    if (!isActive(run)) return;
    if (!run.agentId) return fail("agent-missing");
    stopping.add(runId);
    try {
      await (await api()).agents.ref(run.agentId).archive();
      await finish(cronId, run, { status: "canceled", archive: true });
    } finally { stopping.delete(runId); }
  }
  /** The workspace goes first: when it holds uncommitted changes, nothing is deleted. */
  async function removeRun(cronId: string, runId: string): Promise<string | null> {
    const run = (await store.get(cronId)).runs.find(item => item.id === runId);
    if (!run) return null;
    if (isActive(run)) fail("already-running");
    const paseo = await api();
    const agent = run.agentId ? (await paseo.agents.ref(run.agentId).refresh())?.agent : undefined;
    if (agent && !agent.archivedAt && (agent.status === "running" || agent.status === "initializing")) fail("agent-busy");
    // Someone may have started other agents in a visible workspace. It then stays.
    const shared = !run.hidden && !!run.workspaceId && (await paseo.agents.list({ filter: { includeBackground: true } })).entries
      .some(entry => entry.agent.workspaceId === run.workspaceId && entry.agent.id !== run.agentId && !entry.agent.archivedAt);
    if (run.workspaceId && !shared) {
      const kept = await archive(cronId, runId, false);
      if (kept !== null) return kept;
    }
    if (run.agentId) await deleteAgent(run.agentId);
    await store.removeRun(cronId, runId);
    return null;
  }
  async function discard(run: Run, force: boolean): Promise<string | null> {
    try {
      const paseo = await api();
      if (run.workspaceId) {
        const workspace = paseo.workspaces.ref(run.workspaceId);
        // Only a worktree can lose work. The folder of a project stays as it is.
        const result = await workspace.archive({ force: force || !run.worktree });
        if (result.archivedAt || !await workspace.refresh()) return null;
        return result.warnings?.map(warning => warning.message).join(" ") || result.error || "–";
      }
      const agent = paseo.agents.ref(run.agentId!);
      const found = await agent.refresh();
      if (found && !found.agent.archivedAt) await agent.archive();
      return null;
    } catch (error) {
      console.error("Archiving failed:", error);
      return text(error);
    }
  }
  /** Archives hidden agents that are about to leave the history. */
  async function tidy(cronId: string) {
    const cron = await store.get(cronId).catch(() => null);
    for (const run of cron?.runs.slice(MAX_RUNS) ?? []) if (!isActive(run) && isLoose(run) && !run.kept && !run.continued && !run.archiveAt) await archive(cronId, run.id, false);
  }

  function newRun(cron: Cron, trigger: Run["trigger"], scheduledFor: string, daemon: string): Run {
    return {
      id: randomUUID(), trigger, status: "running", scheduledFor, startedAt: store.now().toISOString(), endedAt: null, agentId: null, workspaceId: null, worktree: false,
      hidden: cron.hidden, archive: cron.archive, archived: false, kept: null, summary: "", error: null, continued: false, archiveAt: null, daemon,
    };
  }

  /** Moves a due cron to its next time and decides in the same step what happens with this one. */
  async function claim(id: string, daemon: string): Promise<{ cron: Cron; run: Run } | null> {
    let started: Run | null = null;
    const cron = await store.edit(id, current => {
      started = null;
      const now = store.now();
      if (!current.enabled || !current.nextRunAt || Date.parse(current.nextRunAt) > now.getTime()) return null;
      const run = newRun(current, "schedule", current.nextRunAt, daemon);
      const next = { ...current, nextRunAt: nextRun(current.expression, current.timezone, now)?.toISOString() ?? null };
      const reason = current.runs.some(isActive) ? "still-running" : !current.catchUp && now.getTime() - Date.parse(current.nextRunAt) > GRACE ? "missed" : null;
      if (!reason) { started = run; return { ...next, runs: [run, ...current.runs] }; }
      // One entry stands for a series, so that it does not push the real runs out of the history.
      const [last, ...rest] = current.runs;
      const earlier = last?.status === "skipped" && last.error === reason ? rest : current.runs;
      return { ...next, runs: [{ ...run, status: "skipped", error: reason, endedAt: run.startedAt }, ...earlier] };
    });
    return cron && started ? { cron, run: started } : null;
  }

  /** Archives agents that have been quiet for long enough. */
  async function sweep(now: number) {
    for (const cron of await store.list()) for (const run of cron.runs) {
      if (!run.archiveAt || Date.parse(run.archiveAt) > now || isActive(run)) continue;
      const agent = run.agentId ? (await (await api()).agents.ref(run.agentId).refresh())?.agent : undefined;
      const wait = (time: number) => store.editRun(cron.id, run.id, { archiveAt: new Date(time).toISOString() }, item => item.archiveAt === run.archiveAt);
      if (agent && !agent.archivedAt) {
        // Any sign of life counts, also a message that the user wrote in the chat.
        const quiet = Date.parse(agent.updatedAt) + ARCHIVE_DELAY;
        if (quiet > now) { await wait(quiet); continue; }
        if (agent.status === "running" || agent.status === "initializing" || agent.pendingPermissions.length) { await wait(now + ARCHIVE_DELAY); continue; }
        if ((agent.backgroundWork?.count ?? 0) > 0 && now - Date.parse(run.endedAt ?? run.startedAt) < BACKGROUND_LIMIT) { await wait(now + 5 * 60_000); continue; }
      }
      await archive(cron.id, run.id, false);
      await tidy(cron.id);
    }
  }

  /** The agent of a finished run works again before it was archived. The run goes on, with everything that belongs to it. */
  async function reopen(agentId: string) {
    for (const cron of await store.list()) for (const run of cron.runs) {
      if (run.agentId !== agentId || !run.archiveAt || run.continued) continue;
      const again: Partial<Run> = { status: "running", endedAt: null, archiveAt: null, error: null };
      if (!await store.editRun(cron.id, run.id, again, item => !isActive(item) && !!item.archiveAt)) continue;
      // Paseo reports the turn a moment before the agent counts as working.
      await sleep(Math.min(pause, 1_000));
      following(cron.id, { ...run, ...again });
    }
  }

  async function tick() {
    if (ticking || stopped) return;
    ticking = true;
    try {
      const now = store.now().getTime();
      const due = (await store.list()).filter(cron => cron.enabled && cron.nextRunAt && Date.parse(cron.nextRunAt) <= now);
      if (!due.length) return await sweep(now);
      // Without a connection the time stays due and is tried again.
      await api();
      const daemon = await daemonStart();
      unreachable = false;
      for (const { id } of due) {
        const claimed = await claim(id, daemon);
        if (claimed) void start(claimed.cron, claimed.run).catch(error => console.error("A run failed:", error));
      }
    } catch (error) {
      if (!unreachable) console.error("Crons cannot run right now:", error);
      unreachable = true;
    } finally { ticking = false; }
  }

  /** Continues after a reload of the plugin. Agents end with the daemon, so after a restart their runs have failed. */
  async function recover() {
    const daemon = await daemonStart();
    for (const cron of await store.list()) for (const run of cron.runs) {
      if (isActive(run)) {
        if (run.daemon === daemon && run.agentId) following(cron.id, { ...run, status: "running" });
        else await finish(cron.id, run, { status: "failed", error: run.daemon === daemon ? "agent-missing" : "daemon-restarted" });
      } else if (run.archive && !run.archived && !run.kept && !run.continued && !run.archiveAt && (run.agentId || run.workspaceId)) {
        // Was about to be archived, or comes from a version that had no waiting time.
        await store.editRun(cron.id, run.id, { archiveAt: new Date(store.now().getTime() + ARCHIVE_DELAY).toISOString() });
      }
    }
  }

  return {
    tick,
    /** Plugins load before Paseo accepts connections, so the first attempts can fail. */
    async start() {
      for (let attempt = 1; !stopped; attempt++) {
        try { await api(); await recover(); break; }
        catch (error) {
          if (attempt === 10) console.error("Paseo cannot be reached yet:", error);
          await sleep(1_000);
        }
      }
      if (!stopped) timer = setInterval(() => void tick(), 1_000);
    },
    recover,
    async runNow(id: string) {
      const daemon = await daemonStart();
      let run!: Run;
      const cron = await store.edit(id, current => {
        if (current.runs.some(isActive)) fail("already-running");
        run = newRun(current, "manual", store.now().toISOString(), daemon);
        return { ...current, runs: [run, ...current.runs] };
      });
      void start(cron!, run).catch(error => console.error("A run failed:", error));
    },
    stopRun,
    archive,
    continueRun,
    reopen,
    removeRun,
    /** Returns how many runs could not be deleted. The cron then stays, paused, because it is the only way to them. */
    async remove(id: string): Promise<number> {
      const { runs } = await store.get(id);
      // Checked before anything changes: without a connection the cron stays as it is.
      const paseo = await api();
      await store.edit(id, cron => ({ ...cron, enabled: false, nextRunAt: null }));
      for (const run of runs) {
        try {
          if (isActive(run)) await stopRun(id, run.id);
          await removeRun(id, run.id);
        } catch (error) { console.error("A run could not be deleted:", error); }
      }
      const remaining = (await store.get(id)).runs;
      // Older runs are no longer in the history. Agents that are still open belong to the user and stay.
      const labels = { "cron-manager.cron": id };
      for (let cursor: string | undefined; ;) {
        const page = await paseo.agents.list({ filter: { labels, includeArchived: true, includeBackground: true }, page: { limit: 100, ...(cursor ? { cursor } : {}) } });
        for (const { agent } of page.entries) if (agent.archivedAt && !remaining.some(run => run.agentId === agent.id)) await deleteAgent(agent.id);
        cursor = page.pageInfo.nextCursor ?? undefined;
        if (!cursor) break;
      }
      if (!remaining.length) await store.remove(id);
      return remaining.length;
    },
    stop() { stopped = true; clearInterval(timer); },
  };
}
export type Scheduler = ReturnType<typeof createScheduler>;
