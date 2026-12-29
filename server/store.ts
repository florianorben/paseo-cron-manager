import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { cronSchema, isActive, type Cron, type ErrorCode, type Run, type Update } from "../shared/contracts";
import { paseoHome } from "./connection";

const fileSchema = z.object({ version: z.literal(1), crons: z.array(cronSchema) });
export const MAX_RUNS = 20;

/** Paseo keeps this folder when the plugin is updated or removed. */
export const cronsFile = () => join(paseoHome(), "plugin-data", "cron-manager", "crons.json");
export const fail = (code: ErrorCode): never => { throw new Error(code); };

/** Written beside the file and then moved over it, so a crash leaves the old or the new list, never half of one. */
async function replaceFile(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    const handle = await open(temporary, "w", 0o600);
    try { await handle.writeFile(text); await handle.sync(); }
    finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** A hidden agent that is not archived could not be found again without its run. */
export const isLoose = (run: Run) => run.hidden && !run.archived && !!(run.agentId || run.workspaceId);
const prune = (runs: readonly Run[]) => runs.filter((run, index) => index < MAX_RUNS || isActive(run) || isLoose(run));

export function createStore(path = cronsFile(), now = () => new Date()) {
  const listeners = new Set<(update: Update) => void>();
  let state: Update | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<Update> {
    try {
      return { status: "ready", crons: fileSchema.parse(JSON.parse(await readFile(path, "utf8"))).crons };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "ready", crons: [] };
      // The timer asks every second.
      if (!state) console.error("The list could not be read:", error);
      return { status: "unreadable", path, detail: error instanceof z.ZodError ? z.prettifyError(error).slice(0, 500) : String(error) };
    }
  }
  /** One after the other. A failed change must not stop the ones behind it. */
  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = queue.then(run);
    queue = result.catch(() => undefined);
    return result;
  }
  /** An unreadable file is read again each time, so a repaired one works without a reload of the plugin. */
  async function current(): Promise<Update> {
    if (state?.status !== "ready") state = await load();
    return state;
  }
  const change = <T>(edit: (crons: readonly Cron[]) => { crons: Cron[]; result: T }): Promise<T> => enqueue(async () => {
    const before = await current();
    // Writing now would destroy the entries in the damaged file.
    if (before.status !== "ready") return fail("list-unreadable");
    const { crons, result } = edit(before.crons);
    await replaceFile(path, `${JSON.stringify({ version: 1, crons }, null, 2)}\n`);
    state = { status: "ready", crons };
    for (const listener of listeners) listener(state);
    return result;
  });

  return {
    read: () => enqueue(current),
    async list(): Promise<readonly Cron[]> {
      const update = await enqueue(current);
      return update.status === "ready" ? update.crons : [];
    },
    async get(id: string): Promise<Cron> {
      const update = await enqueue(current);
      if (update.status !== "ready") return fail("list-unreadable");
      return update.crons.find(cron => cron.id === id) ?? fail("cron-missing");
    },
    /** Reports the current list first and then every change. */
    subscribe(listener: (update: Update) => void) {
      let active = true;
      void enqueue(async () => {
        const update = await current();
        if (!active) return;
        listener(update);
        listeners.add(listener);
      });
      return () => { active = false; listeners.delete(listener); };
    },
    add: (cron: Cron) => change(crons => ({ crons: [...crons, cron], result: undefined })),
    /** Applies a change to the latest version. Returning null leaves the cron as it is. */
    edit: (id: string, apply: (cron: Cron) => Cron | null) => change(crons => {
      const cron = crons.find(item => item.id === id) ?? fail("cron-missing");
      const next = apply(cron);
      return { crons: next ? crons.map(item => item.id === id ? { ...next, runs: prune(next.runs) } : item) : [...crons], result: next };
    }),
    /** Does nothing when the cron was deleted in the meantime. */
    editRun: (id: string, runId: string, fields: Partial<Run>, when: (run: Run) => boolean = () => true) => change(crons => {
      let changed = false;
      const next = crons.map(cron => cron.id !== id ? cron : { ...cron, runs: cron.runs.map(run => {
        if (run.id !== runId || !when(run)) return run;
        changed = true;
        return { ...run, ...fields };
      }) });
      return { crons: changed ? next.map(cron => ({ ...cron, runs: prune(cron.runs) })) : next, result: changed };
    }),
    removeRun: (id: string, runId: string) => change(crons => ({ crons: crons.map(cron => cron.id === id ? { ...cron, runs: cron.runs.filter(run => run.id !== runId) } : cron), result: undefined })),
    remove: (id: string) => change(crons => ({ crons: crons.filter(cron => cron.id !== id), result: undefined })),
    now,
    /** Resolves when all changes are on disk. */
    close: async () => { listeners.clear(); await queue; },
  };
}
export type Store = ReturnType<typeof createStore>;
