import { randomUUID } from "node:crypto";
import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { archiveRun, continueRun, createCron, deleteCron, deleteRun, previewCron, runCron, stopRun, updateCron, watchCrons, type CronInput, type Target } from "./shared/contracts";
import { isTimezone, nextRun, nextRuns } from "./shared/cron";
import { preferences, preferencesSchema } from "./shared/preferences";
import { createConnection, daemonStart } from "./server/connection";
import { createScheduler } from "./server/scheduler";
import { createStore, fail } from "./server/store";

async function nameOf(paseo: Pick<PaseoApi, "projects" | "workspaces">, target: Target): Promise<string> {
  if (target.kind === "workspace") return (await paseo.workspaces.ref(target.id).refresh())?.name ?? fail("workspace-missing");
  const project = (await paseo.projects.list()).projects.find(item => item.projectId === target.id) ?? fail("project-missing");
  return project.projectCustomName || project.projectDisplayName;
}

function timeOf({ expression, timezone }: Pick<CronInput, "expression" | "timezone">, now: Date): string {
  if (!isTimezone(timezone)) fail("timezone-invalid");
  return (nextRun(expression, timezone, now) ?? fail("cron-invalid")).toISOString();
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const store = createStore();
  const connection = createConnection((server as { paseo?: PaseoApi }).paseo);
  const scheduler = createScheduler({
    store, api: connection.api, restoreWorkspace: connection.restoreWorkspace, restoreAgent: connection.restoreAgent, deleteAgent: connection.deleteAgent, daemonStart, notify: input => server.notifications.send(input),
    preferences: async () => {
      const state = await settings.read();
      return state.status === "ready" ? state.values : preferencesSchema.parse({});
    },
  });

  server.handle(watchCrons, (_input, { push }) =>
    store.subscribe(update => { push(update).catch(error => console.error("Update failed:", error)); }));
  server.handle(previewCron, ({ expression, timezone }) => {
    const valid = isTimezone(timezone);
    return { timezone: valid, runs: nextRuns(expression, valid ? timezone : "UTC", store.now(), 3).map(date => date.toISOString()) };
  });
  server.handle(createCron, async (input, { paseo }) => {
    const id = randomUUID();
    const now = store.now();
    await store.add({
      ...input, id, targetName: await nameOf(paseo, input.target), enabled: true, createdAt: now.toISOString(), updatedAt: now.toISOString(), nextRunAt: timeOf(input, now), runs: [],
    });
    return { id };
  });
  server.handle(updateCron, async ({ id, ...fields }, { paseo }) => {
    const targetName = fields.target ? { targetName: await nameOf(paseo, fields.target) } : {};
    await store.edit(id, cron => {
      const next = { ...cron, ...fields, ...targetName, updatedAt: store.now().toISOString() };
      // A change of the prompt must not move or drop a run that is due.
      const moved = next.expression !== cron.expression || next.timezone !== cron.timezone || next.enabled !== cron.enabled;
      if (moved) timeOf(next, store.now());
      return moved ? { ...next, nextRunAt: next.enabled ? timeOf(next, store.now()) : null } : next;
    });
    return {};
  });
  server.handle(deleteCron, async ({ id }) => ({ remaining: await scheduler.remove(id) }));
  server.handle(runCron, async ({ id }) => { await scheduler.runNow(id); return {}; });
  server.handle(stopRun, async ({ id, runId }) => { await scheduler.stopRun(id, runId); return {}; });
  server.handle(continueRun, async ({ id, runId }) => ({ agentId: await scheduler.continueRun(id, runId) }));
  server.handle(deleteRun, async ({ id, runId }) => ({ kept: await scheduler.removeRun(id, runId) }));
  server.handle(archiveRun, async ({ id, runId, force }) => ({ kept: await scheduler.archive(id, runId, force) }));

  server.addHook("agent.turn.before", async ({ agent }) => { await scheduler.reopen(agent.id); });

  void scheduler.start();
  return async () => { scheduler.stop(); await store.close(); await connection.close(); };
}
