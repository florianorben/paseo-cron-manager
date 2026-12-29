import { readdir, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const claudeHome = () => process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");

/**
 * Removes what Claude Code stores about one session: its transcript, the folder with subagents and tool
 * results, file history, tasks, environment and debug log. Everything is named exactly after the ID,
 * so nothing of another session can match.
 */
export async function deleteClaudeSession(sessionId: string, home = claudeHome()): Promise<void> {
  if (!UUID.test(sessionId)) return;
  const remove = (path: string) => rm(path, { recursive: true, force: true });
  const projects = join(home, "projects");
  const folders = await readdir(projects, { withFileTypes: true }).catch(error => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  });
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const path = join(projects, folder.name);
    const own = (await readdir(path)).filter(name => name === sessionId || name === `${sessionId}.jsonl`);
    for (const name of own) await remove(join(path, name));
    // The folder of a removed worktree would stay behind empty. This fails, as intended, when it is not empty.
    if (own.length) await rmdir(path).catch(() => undefined);
  }
  for (const name of ["file-history", "session-env", "tasks"]) await remove(join(home, name, sessionId));
  await remove(join(home, "debug", `${sessionId}.txt`));
}

/**
 * Codex also keeps its sessions in databases, so its own command deletes them, archived ones too.
 * Versions without the command reject `--force` instead of taking "delete" for a prompt.
 */
export async function deleteCodexSession(sessionId: string, run: (command: string, args: string[], options: { timeout: number }) => Promise<unknown> = execCommand): Promise<void> {
  if (UUID.test(sessionId)) await run("codex", ["delete", "--force", sessionId], { timeout: 30_000 });
}

export const deleteSession = (provider: string, sessionId: string) => provider === "codex" ? deleteCodexSession(sessionId) : deleteClaudeSession(sessionId);
