import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PaseoApi } from "@getpaseo/client";
import type { Cron, Run } from "../shared/contracts";
import { preferencesSchema, type Preferences } from "../shared/preferences";
import { ARCHIVE_DELAY, BACKGROUND_LIMIT, createScheduler } from "../server/scheduler";
import { createStore, MAX_RUNS } from "../server/store";

type Finish = { status: "idle" | "error" | "permission" | "timeout"; lastMessage?: string | null; error?: string | null; final?: { archivedAt?: string } };

async function setup(t: { after(fn: () => unknown): void }) {
  const directory = await mkdtemp(join(tmpdir(), "cron-"));
  const path = join(directory, "data", "crons.json");
  const state = {
    time: Date.parse("2026-01-01T09:00:00Z"), daemon: "one", offline: false, warnings: [] as string[], failCreate: false, busy: new Set<string>(), background: 0, updated: 0, others: [] as any[], archived: new Set<string>(),
    calls: [] as string[], workspaces: [] as any[], agents: [] as any[], notes: [] as any[], preferences: {} as Partial<Preferences>,
    results: [] as (Finish | Promise<Finish>)[],
  };
  const agent = (id: string) => ({
    id, waitForFinish: async () => ({ lastMessage: null, error: null, final: null, ...await (state.results.shift() ?? { status: "idle", lastMessage: "All good" }) }),
    refresh: async () => ({ agent: { pendingPermissions: [], updatedAt: new Date(state.updated).toISOString(), backgroundWork: { count: state.background }, status: state.busy.has(id) ? "running" : "idle", workspaceId: "mine", archivedAt: state.archived.has(id) ? "x" : null } }), archive: async () => { state.calls.push(`archive ${id}`); return { archivedAt: "x" }; },
  });
  const create = async (input: any) => { if (state.failCreate) throw new Error("no credits"); state.agents.push(input); return agent(`agent-${state.agents.length}`); };
  const workspace = (id: string) => ({
    id, agents: { create }, refresh: async () => id === "gone" || state.archived.has(id) ? null : { id, name: id },
    archive: async ({ force }: { force: boolean }) => {
      if (state.warnings.length && !force) return { archivedAt: null, error: null, warnings: state.warnings.map(message => ({ message })) };
      state.calls.push(`archive ${id}`); return { archivedAt: "x", error: null };
    },
  });
  const paseo = {
    projects: { list: async () => ({ projects: [{ projectId: "p", projectRootPath: "/work/shop", projectKind: "git" }, { projectId: "n", projectRootPath: "/work/notes", projectKind: "non_git" }] }) },
    providers: { waitForReady: async () => ({ entries: [{ provider: "claude", status: "ready", modes: [{ id: "auto", label: "Auto" }], models: [{ id: "opus", isDefault: true, thinkingOptions: [{ id: "medium", label: "Medium" }] }] }] }) },
    workspaces: { create: async (input: any) => { state.workspaces.push(input); return workspace(`ws-${state.workspaces.length}`); }, ref: workspace },
    agents: { ref: agent, list: async () => ({ entries: state.others.map(item => ({ agent: item })), pageInfo: {} }) },
  } as unknown as PaseoApi;
  const store = createStore(path, () => new Date(state.time));
  const open = () => createScheduler({
    store, api: async () => { if (state.offline) throw new Error("offline"); return paseo; }, restoreWorkspace: async id => { state.calls.push(`restore ${id}`); state.archived.delete(id); }, deleteAgent: async id => { state.calls.push(`delete ${id}`); }, restoreAgent: async id => { state.calls.push(`restore ${id}`); state.archived.delete(id); }, daemonStart: async () => state.daemon, pause: 1,
    preferences: async () => preferencesSchema.parse(state.preferences), notify: async input => { state.notes.push(input); return { status: "sent", notificationId: "n" }; },
  });
  const scheduler = open();
  // The timers of the scheduler do not keep a process alive. In Paseo the plugin host does that.
  const alive = setInterval(() => {}, 1000);
  t.after(async () => { clearInterval(alive); scheduler.stop(); await store.close(); await rm(directory, { recursive: true }); });
  const cron = (fields: Partial<Cron> = {}): Cron => ({
    id: "c", name: "Check", prompt: "Look", expression: "0 9 * * *", timezone: "UTC", target: { kind: "project", id: "p", worktree: false }, targetName: "shop", agent: null,
    hidden: true, archive: true, catchUp: true, enabled: true, locale: "en", createdAt: "", updatedAt: "", nextRunAt: "2026-01-01T09:00:00.000Z", runs: [], ...fields,
  });
  const get = () => store.get("c");
  /** Waits until the background work has reached a state. */
  const until = async (check: (cron: Cron) => boolean) => {
    for (let round = 0; round < 400; round++) { if (check(await get())) return get(); await new Promise(resolve => setTimeout(resolve, 5)); }
    assert.fail(`never reached: ${JSON.stringify(await get())}`);
  };
  /** Lets the first run end and the waiting time before archiving pass. */
  const quiet = async (runner = scheduler) => {
    await until(item => !!item.runs[0]?.endedAt);
    state.time += ARCHIVE_DELAY;
    await runner.tick();
    return get();
  };
  return { state, store, scheduler, open, cron, get, until, quiet, path };
}
const run = (fields: Partial<Run> = {}): Run => ({
  id: "r", trigger: "schedule", status: "running", scheduledFor: "2026-01-01T08:00:00.000Z", startedAt: "2026-01-01T08:00:00.000Z", endedAt: null, agentId: "agent-0", workspaceId: null, worktree: false,
  hidden: true, archive: true, archived: false, kept: null, summary: "", error: null, continued: false, archiveAt: null, daemon: "one", ...fields,
});

test("starts a hidden agent in a hidden workspace and archives both", async t => {
  const { state, store, scheduler, cron, until, quiet } = await setup(t);
  await store.add(cron());
  await scheduler.tick();
  const { runs, nextRunAt } = await quiet();
  assert.equal(nextRunAt, "2026-01-02T09:00:00.000Z");
  assert.deepEqual([runs.length, runs[0].status, runs[0].summary, runs[0].agentId, runs[0].workspaceId], [1, "succeeded", "All good", "agent-1", "ws-1"]);
  assert.deepEqual(state.workspaces, [{ title: "Check", background: true, source: { kind: "directory", path: "/work/shop", projectId: "p" } }]);
  assert.deepEqual([state.agents[0].background, state.agents[0].prompt, state.agents[0].config], [true, "Look", { provider: "claude/opus", modeId: "auto", thinkingOptionId: "medium" }]);
  assert.deepEqual(state.calls, ["archive ws-1"]);
  assert.equal(state.notes.length, 0);
  await scheduler.tick();
  assert.equal((await until(() => true)).runs.length, 1);
});

test("keeps the agent and shows it when the cron says so", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  await store.add(cron({ hidden: false, archive: false }));
  await scheduler.tick();
  const { runs } = await until(item => item.runs[0]?.status === "succeeded");
  assert.equal(runs[0].archived, false);
  assert.deepEqual([state.workspaces[0].background, state.agents[0].background, state.calls], [false, false, []]);
});

test("adds only an agent to an existing workspace and never archives that workspace", async t => {
  const { state, store, scheduler, cron, until, quiet } = await setup(t);
  await store.add(cron({ target: { kind: "workspace", id: "mine" } }));
  await scheduler.tick();
  await quiet();
  assert.deepEqual([state.workspaces.length, state.calls], [0, ["archive agent-1"]]);
  await store.edit("c", item => ({ ...item, target: { kind: "workspace", id: "gone" }, nextRunAt: item.createdAt || "2026-01-01T09:00:00.000Z" }));
  await scheduler.tick();
  assert.equal((await until(item => item.runs[0].status === "failed")).runs[0].error, "workspace-missing");
});

test("uncommitted changes in a worktree survive until they are discarded on request", async t => {
  const { state, store, scheduler, cron, quiet, get } = await setup(t);
  state.warnings = ["2 uncommitted files"];
  await store.add(cron({ target: { kind: "project", id: "p", worktree: true } }));
  await scheduler.tick();
  const { runs: [first] } = await quiet();
  assert.equal(state.workspaces[0].source.kind, "worktree");
  assert.deepEqual([first.kept, first.archived, state.calls], ["2 uncommitted files", false, []]);
  assert.equal(await scheduler.archive("c", first.id, true), null);
  assert.deepEqual([(await get()).runs[0].archived, (await get()).runs[0].kept], [true, null]);
});

test("does not start a second agent while one is running", async t => {
  const { state, store, scheduler, cron, get } = await setup(t);
  await store.add(cron({ runs: [run()] }));
  await scheduler.tick();
  assert.deepEqual((await get()).runs.map(item => [item.status, item.error]), [["skipped", "still-running"], ["running", null]]);
  state.time += 86_400_000;
  await scheduler.tick();
  assert.equal((await get()).runs.length, 2, "a series of skipped runs is one entry");
  await assert.rejects(scheduler.runNow("c"), /already-running/);
  assert.equal(state.agents.length, 0);
});

test("a missed run is made up for once, or left out", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  state.time = Date.parse("2026-01-04T12:00:00Z");
  await store.add(cron());
  await scheduler.tick();
  await until(item => !!item.runs[0]?.endedAt);
  await scheduler.tick();
  assert.equal(state.agents.length, 1);
  await store.remove("c");
  await store.add(cron({ catchUp: false }));
  await scheduler.tick();
  const { runs, nextRunAt } = await until(item => item.runs.length === 1);
  assert.deepEqual([runs[0].status, runs[0].error, nextRunAt, state.agents.length], ["skipped", "missed", "2026-01-05T09:00:00.000Z", 1]);
});

test("a run stays due while Paseo cannot be reached", async t => {
  const { state, store, scheduler, cron, get, until } = await setup(t);
  t.mock.method(console, "error", () => undefined);
  await store.add(cron());
  state.offline = true;
  await scheduler.tick();
  assert.equal((await get()).runs.length, 0);
  state.offline = false;
  await scheduler.tick();
  await until(item => item.runs[0]?.status === "succeeded");
});

test("a failed start is reported and leaves no workspace behind", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  state.failCreate = true;
  await store.add(cron());
  await scheduler.tick();
  const { runs } = await until(item => item.runs[0]?.status === "failed");
  assert.deepEqual([runs[0].error, runs[0].archived, state.calls], ["no credits", true, ["archive ws-1"]]);
  assert.deepEqual([state.notes[0].title, state.notes[0].body, state.notes[0].open.params.run], ["Check", "no credits", runs[0].id]);
});

test("tells the user once when a hidden agent waits, and goes on afterwards", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  state.results = [{ status: "permission" }, { status: "permission" }, { status: "timeout" }, { status: "idle", lastMessage: "Done" }];
  await store.add(cron({ locale: "de" }));
  await scheduler.tick();
  assert.equal((await until(item => item.runs[0]?.status === "succeeded")).runs[0].summary, "Done");
  assert.ok(state.notes.every(note => note.body === "Der Agent wartet auf deine Antwort."));
  assert.equal(new Set(state.notes.map(note => note.key)).size, 1);
});

test("archives half an hour after the last sign of life, not before", async t => {
  const { state, store, scheduler, cron, get, until } = await setup(t);
  await store.add(cron({ nextRunAt: "2026-01-02T09:00:00.000Z" }));
  const start = state.time;
  await scheduler.runNow("c");
  await until(item => !!item.runs[0]?.endedAt);
  const at = async (time: number) => { state.time = start + time; await scheduler.tick(); return (await get()).runs[0]; };
  assert.equal((await at(ARCHIVE_DELAY - 1)).archived, false);
  state.updated = start + 60_000;
  assert.equal((await at(ARCHIVE_DELAY)).archived, false);
  assert.deepEqual(state.calls, []);
  assert.equal((await at(ARCHIVE_DELAY + 60_000)).archived, true);
});

test("waits for scripts in the background, but not for ever", async t => {
  const { state, store, scheduler, cron, get, until } = await setup(t);
  await store.add(cron({ expression: "0 9 1 1 *", nextRunAt: "2027-01-01T09:00:00.000Z" }));
  state.background = 1;
  const start = state.time;
  await scheduler.runNow("c");
  await until(item => !!item.runs[0]?.endedAt);
  for (let time = 0; time < BACKGROUND_LIMIT; time += 5 * 60_000) { state.time = start + time; await scheduler.tick(); }
  assert.equal((await get()).runs[0].archived, false);
  state.time = start + BACKGROUND_LIMIT + 5 * 60_000;
  await scheduler.tick();
  assert.equal((await get()).runs[0].archived, true);
});

test("a run goes on when its agent answers again on its own", async t => {
  const { state, store, scheduler, cron, get, until } = await setup(t);
  await store.add(cron());
  state.results = [{ status: "idle", lastMessage: "Script is running" }, { status: "idle", lastMessage: "Script is done" }];
  await scheduler.tick();
  assert.equal((await until(item => !!item.runs[0]?.endedAt)).runs[0].summary, "Script is running");
  state.time += 20 * 60_000;
  await scheduler.reopen("someone-else");
  await scheduler.reopen("agent-1");
  const { runs: [again] } = await until(item => item.runs[0].summary === "Script is done");
  assert.deepEqual([again.status, again.archiveAt], ["succeeded", new Date(state.time + ARCHIVE_DELAY).toISOString()]);
  await scheduler.continueRun("c", again.id);
  await scheduler.reopen("agent-1");
  assert.deepEqual([(await get()).runs[0].status, (await get()).runs[0].archiveAt], ["succeeded", null], "a chat of the user is left alone");
});

test("stopping ends the run, also when the agent then reports an end", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  let end!: (result: Finish) => void;
  state.results = [new Promise(resolve => { end = resolve; })];
  await store.add(cron({ archive: false }));
  await scheduler.tick();
  const { runs: [first] } = await until(item => !!item.runs[0]?.agentId);
  await scheduler.stopRun("c", first.id);
  end({ status: "idle", lastMessage: "late" });
  await new Promise(resolve => setTimeout(resolve, 20));
  const { runs } = await until(item => item.runs[0].archived);
  assert.deepEqual([runs[0].status, runs[0].summary, state.calls], ["canceled", "", ["archive agent-1", "archive ws-1"]]);
});

test("goes on after a reload of the plugin, but not after a restart of Paseo", async t => {
  const { state, store, cron, open, until } = await setup(t);
  await store.add(cron({ nextRunAt: "2026-01-02T09:00:00.000Z", runs: [run()] }));
  const reloaded = open();
  await reloaded.recover();
  assert.equal((await until(item => !!item.runs[0].endedAt)).runs[0].status, "succeeded");
  await store.edit("c", item => ({ ...item, runs: [run({ id: "r2" }), run({ id: "r3", status: "succeeded", agentId: "agent-9", daemon: "zero" })] }));
  state.daemon = "two";
  await open().recover();
  const { runs } = await until(item => item.runs[0].archived);
  assert.deepEqual(runs.map(item => [item.status, item.error, !!item.archiveAt]), [["failed", "daemon-restarted", false], ["succeeded", null, true]]);
  reloaded.stop();
});

test("the history is limited, and hidden agents that leave it are archived", async t => {
  const { state, store, scheduler, cron, until } = await setup(t);
  const old = Array.from({ length: MAX_RUNS }, (_, index) => run({ id: `old${index}`, agentId: `old${index}`, status: "succeeded", archive: false, endedAt: "x" }));
  await store.add(cron({ archive: false, runs: old }));
  await scheduler.tick();
  const { runs } = await until(item => item.runs[0].status === "succeeded" && item.runs.length === MAX_RUNS);
  assert.equal(runs.at(-1)?.id, `old${MAX_RUNS - 2}`);
  assert.deepEqual(state.calls, [`archive old${MAX_RUNS - 1}`]);
});

test("continuing a run restores what is archived and keeps the plugin from archiving it again", async t => {
  const { state, store, cron, get, open } = await setup(t);
  const old = run({ id: "r1", agentId: "a", workspaceId: "ws", status: "succeeded", archived: true, endedAt: "x" });
  await store.add(cron({ runs: [old, run({ id: "r2", agentId: "b", status: "succeeded", archived: true, endedAt: "x" }), run({ id: "r3", agentId: "c", status: "succeeded", archive: false, endedAt: "x" })] }));
  state.archived = new Set(["ws", "a", "b"]);
  const scheduler = open();
  assert.equal(await scheduler.continueRun("c", "r1"), "a");
  assert.equal(await scheduler.continueRun("c", "r2"), "b");
  assert.equal(await scheduler.continueRun("c", "r3"), "c");
  assert.deepEqual(state.calls, ["restore ws", "restore a", "restore b"]);
  await scheduler.recover();
  assert.ok((await get()).runs.every(item => item.continued && !item.archived));
  await scheduler.archive("c", "r1", false);
  assert.deepEqual([(await get()).runs[0].archived, (await get()).runs[0].continued], [true, false]);
  state.archived = new Set(["b", "mine"]);
  await store.editRun("c", "r2", { archived: true, continued: false });
  await assert.rejects(scheduler.continueRun("c", "r2"), /workspace-missing/);
  assert.deepEqual([(await get()).runs[1].archived, (await get()).runs[1].continued], [true, false]);
});

test("deletes single runs with their chats, but none that is active or holds uncommitted changes", async t => {
  const { state, store, scheduler, cron, get } = await setup(t);
  const done = (id: string, fields: Partial<Run> = {}) => run({ id, agentId: id, status: "succeeded", endedAt: "x", ...fields });
  await store.add(cron({ runs: [run(), done("a", { archived: true }), done("b"), done("c", { hidden: false }), done("d", { workspaceId: "ws", worktree: true })] }));
  state.warnings = ["1 file"];
  await assert.rejects(scheduler.removeRun("c", "r"), /already-running/);
  assert.deepEqual([await scheduler.removeRun("c", "a"), await scheduler.removeRun("c", "b"), await scheduler.removeRun("c", "c"), await scheduler.removeRun("c", "d")], [null, null, null, "1 file"]);
  assert.deepEqual((await get()).runs.map(item => [item.id, item.kept]), [["r", null], ["d", "1 file"]]);
  assert.deepEqual(state.calls, ["delete a", "delete b", "delete c"]);
  state.warnings = [];
  state.busy.add("d");
  await assert.rejects(scheduler.removeRun("c", "d"), /agent-busy/);
  state.busy.clear();
  assert.equal(await scheduler.removeRun("c", "d"), null);
  assert.deepEqual(state.calls.slice(3), ["archive ws", "delete d"]);
  state.others = [{ id: "mine", workspaceId: "ws2", archivedAt: null }];
  await store.edit("c", item => ({ ...item, runs: [done("e", { hidden: false, workspaceId: "ws2" }), done("f", { status: "skipped", agentId: null })] }));
  await scheduler.removeRun("c", "e");
  await scheduler.removeRun("c", "f");
  assert.deepEqual([state.calls.slice(5), (await get()).runs], [["delete e"], []], "a visible workspace with other agents stays");
});

test("deleting a cron deletes all its chats, also those of older runs", async t => {
  const { state, store, scheduler, cron } = await setup(t);
  await store.add(cron({ runs: [run({ id: "a", agentId: "a" }), run({ id: "b", agentId: "b", status: "succeeded", archived: true }), run({ id: "d", agentId: "d", status: "succeeded", hidden: false }), run({ id: "s", agentId: null, status: "skipped" })] }));
  state.others = [{ id: "older", archivedAt: "x" }, { id: "open", archivedAt: null }];
  assert.equal(await scheduler.remove("c"), 0);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(state.calls.filter(call => call.startsWith("delete")), ["delete a", "delete b", "delete d", "delete older"]);
  assert.equal(state.calls[0], "archive a", "a running agent is stopped first");
});

test("a cron stays paused while a run holds uncommitted changes, and is untouched without a connection", async t => {
  const { state, store, scheduler, cron, get } = await setup(t);
  t.mock.method(console, "error", () => undefined);
  await store.add(cron({ runs: [run({ id: "a", agentId: "a", workspaceId: "ws", worktree: true, status: "succeeded" }), run({ id: "b", agentId: "b", status: "succeeded" })] }));
  state.offline = true;
  await assert.rejects(scheduler.remove("c"), /offline/);
  assert.equal((await get()).enabled, true);
  state.offline = false;
  state.warnings = ["1 file"];
  state.others = [{ id: "a", archivedAt: "x" }];
  assert.equal(await scheduler.remove("c"), 1);
  const left = await get();
  assert.deepEqual([left.enabled, left.nextRunAt, left.runs.map(item => [item.id, item.kept]), state.calls], [false, null, [["a", "1 file"]], ["delete b"]]);
});

test("never overwrites a damaged file and accepts a repaired one", async t => {
  const { store, cron, path } = await setup(t);
  t.mock.method(console, "error", () => undefined);
  await store.add(cron());
  const good = await readFile(path, "utf8");
  for (const bad of ["{", '{"version":2,"crons":[]}', '{"version":1,"crons":[{"id":1}]}']) {
    await writeFile(path, bad);
    const damaged = createStore(path);
    assert.equal((await damaged.read()).status, "unreadable");
    await assert.rejects(damaged.add(cron()), /list-unreadable/);
    assert.equal(await readFile(path, "utf8"), bad);
    await writeFile(path, good);
    assert.equal((await damaged.list()).length, 1);
  }
});
