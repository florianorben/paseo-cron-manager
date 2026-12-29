import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deleteClaudeSession, deleteCodexSession } from "../server/sessions";

const ID = "a711a769-9772-4289-813d-9151252aeb57";
const OTHER = "b711a769-9772-4289-813d-9151252aeb57";

test("deletes exactly the files of one Claude session", async t => {
  const home = await mkdtemp(join(tmpdir(), "claude-"));
  t.after(() => rm(home, { recursive: true }));
  const files = (id: string) => [`projects/shop/${id}.jsonl`, `projects/shop/${id}/subagents/x.jsonl`, `file-history/${id}/x`, `session-env/${id}/x`, `tasks/${id}/1.json`, `debug/${id}.txt`];
  const kept = [...files(OTHER), "projects/shop/memory/MEMORY.md", `projects/shop/${ID}.jsonl.bak`, "history.jsonl", "settings.json"];
  for (const path of [...files(ID), ...kept, `projects/worktree/${ID}.jsonl`]) {
    await mkdir(dirname(join(home, path)), { recursive: true });
    await writeFile(join(home, path), "x");
  }
  const list = async () => (await readdir(home, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(home.length + 1)).sort();
  const all = await list();
  for (const id of ["", ".", "..", "*", "shop", `../${ID}`, `${ID}/..`]) await deleteClaudeSession(id, home);
  assert.deepEqual(await list(), all);
  await deleteClaudeSession(ID, home);
  assert.deepEqual(await list(), [...kept].sort());
  assert.deepEqual(await readdir(join(home, "projects")), ["shop"]);
  await deleteClaudeSession(ID, join(home, "missing"));
});

test("leaves Codex sessions to Codex and passes nothing but an ID", async () => {
  const calls: string[][] = [];
  const run = async (command: string, args: string[]) => { calls.push([command, ...args]); };
  for (const id of ["", "--help", "my session", ID]) await deleteCodexSession(id, run);
  assert.deepEqual(calls, [["codex", "delete", "--force", ID]]);
});
