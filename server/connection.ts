import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPaseoApi, type PaseoApi } from "@getpaseo/client";
import { createHostClient } from "@getpaseo/client/node";
import { CLIENT_CAPS } from "@getpaseo/protocol/client-capabilities";
import { deleteSession } from "./sessions";

export const paseoHome = () => process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");

async function daemonFile(): Promise<{ listen: string; startedAt: string }> {
  const data = JSON.parse(await readFile(join(paseoHome(), "paseo.pid"), "utf8")) as Record<string, unknown> | null;
  if (typeof data?.listen !== "string" || !data.listen.trim()) throw new Error("Paseo daemon endpoint unavailable");
  return { listen: data.listen, startedAt: `${data.pid} ${data.startedAt}` };
}
/** Differs after every start of the daemon. Its agents do not survive one. */
export const daemonStart = async () => (await daemonFile()).startedAt;

/**
 * A run starts from a timer, outside of any request. Paseo 0.22 gives plugins an API only inside of
 * requests, so this opens one local connection when the first run needs it. `provided` is the API that
 * later versions hand to a plugin directly.
 */
export function createConnection(provided?: PaseoApi) {
  let current: Promise<{ api: PaseoApi; client: ReturnType<typeof createHostClient>; close(): Promise<void> }> | null = null;

  async function connect() {
    const { listen } = await daemonFile();
    const password = process.env.PASEO_PASSWORD?.trim();
    const credential = password ? undefined : await readFile(join(paseoHome(), "local-credential"), "utf8").then(text => text.trim()).catch(() => undefined);
    const client = createHostClient(listen, {
      clientId: `cron-manager-${randomUUID()}`, clientType: "cli", connectTimeoutMs: 10_000,
      // Without it, Paseo archives a worktree with uncommitted changes and only leaves its folder behind.
      capabilities: { [CLIENT_CAPS.workspaceArchiveWarnings]: true },
      ...(password ? { password } : { localCredential: () => credential }),
    });
    try { await client.connect(); }
    catch (error) { await client.close().catch(() => undefined); throw error; }
    return { api: createPaseoApi(client), client, close: () => client.close() };
  }

  async function connected() {
    current ??= connect();
    const attempt = current;
    try { return await attempt; }
    catch (error) { if (current === attempt) current = null; throw error; }
  }

  return {
    api: async (): Promise<PaseoApi> => provided ?? (await connected()).api,
    /** The API for plugins can archive, but not undo it or delete. */
    async restoreWorkspace(id: string) { await (await connected()).client.restoreWorkspace(id); },
    async restoreAgent(id: string) { await (await connected()).client.unarchiveAgent(id); },
    /** Also removes the session that Claude Code or Codex stores. Its ID is only known while the agent exists. */
    async deleteAgent(id: string) {
      const { api, client } = await connected();
      const agent = (await api.agents.ref(id).refresh())?.agent;
      await client.deleteAgent(id);
      const sessions = new Set([agent?.persistence?.sessionId, agent?.persistence?.nativeHandle, agent?.runtimeInfo?.sessionId]);
      for (const session of sessions) if (session) await deleteSession(agent?.persistence?.provider ?? agent?.provider ?? "", session).catch(error => console.error("The session files could not be deleted:", error));
    },
    async close() {
      const open = current;
      current = null;
      await open?.then(({ close }) => close()).catch(() => undefined);
    },
  };
}
