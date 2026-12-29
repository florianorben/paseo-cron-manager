import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const MAX_NAME = 200;
export const MAX_PROMPT = 100_000;

export const targetSchema = z.discriminatedUnion("kind", [
  /** A new workspace in the folder of a project, or in a new worktree of it. */
  z.object({ kind: z.literal("project"), id: z.string().min(1).max(200), worktree: z.boolean() }),
  /** A workspace that is already open. */
  z.object({ kind: z.literal("workspace"), id: z.string().min(1).max(200) }),
]);
export type Target = z.infer<typeof targetSchema>;

export const agentSchema = z.object({ model: z.string().trim().max(200), thinking: z.string().trim().max(100), mode: z.string().trim().max(200) });

export const RUN_STATES = ["running", "waiting", "succeeded", "failed", "canceled", "skipped"] as const;
export const runSchema = z.object({
  id: z.string(), trigger: z.enum(["schedule", "manual"]), status: z.enum(RUN_STATES),
  scheduledFor: z.string(), startedAt: z.string(), endedAt: z.string().nullable(),
  agentId: z.string().nullable(), /** Only a workspace that was created for this run. */ workspaceId: z.string().nullable(), worktree: z.boolean(),
  hidden: z.boolean(), /** Archive when the agent is done. */ archive: z.boolean(), archived: z.boolean(),
  /** Why Paseo refused to archive, such as uncommitted changes. */ kept: z.string().nullable(),
  /** Start of the last answer. */ summary: z.string(), /** An error code or a message. */ error: z.string().nullable(),
  /** When the plugin looks whether the agent can be archived. Null while it works, or when nothing is planned. */ archiveAt: z.string().nullable().default(null),
  /** The user continues the chat, so the plugin no longer archives it on its own. */ continued: z.boolean().default(false),
  /** Identifies the start of the daemon the agent ran in. */ daemon: z.string(),
});
export type Run = z.infer<typeof runSchema>;

export const cronSchema = z.object({
  id: z.string(), name: z.string(), prompt: z.string(), expression: z.string(), timezone: z.string(),
  target: targetSchema, /** Shown when Paseo no longer knows the target. */ targetName: z.string(),
  /** Null takes the settings of the plugin. */ agent: agentSchema.nullable(),
  hidden: z.boolean(), archive: z.boolean(), catchUp: z.boolean(), enabled: z.boolean(),
  /** Language of the app that saved it last, for notifications. */ locale: z.enum(["en", "de"]),
  createdAt: z.string(), updatedAt: z.string(), nextRunAt: z.string().nullable(),
  /** Newest first. */ runs: z.array(runSchema),
});
export type Cron = z.infer<typeof cronSchema>;

export const updateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ready"), crons: z.array(cronSchema) }),
  z.object({ status: z.literal("unreadable"), path: z.string(), detail: z.string() }),
]);
export type Update = z.infer<typeof updateSchema>;

const id = z.string().min(1).max(100);
const expression = z.string().trim().min(1).max(200);
const timezone = z.string().trim().min(1).max(100);
const done = z.object({});

export const inputSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME), prompt: z.string().trim().min(1).max(MAX_PROMPT), expression, timezone, target: targetSchema,
  agent: agentSchema.nullable(), hidden: z.boolean(), archive: z.boolean(), catchUp: z.boolean(), locale: z.enum(["en", "de"]),
});
export type CronInput = z.infer<typeof inputSchema>;

/** Pushes everything at the start and after every change, so all devices show the same state. */
export const watchCrons = defineSubscription({ name: "crons.watch", input: z.object({}), event: updateSchema });
export const createCron = defineRpc({ name: "crons.create", input: inputSchema, output: z.object({ id: z.string() }) });
/** Only the given fields change. */
export const updateCron = defineRpc({ name: "crons.update", input: inputSchema.partial().extend({ id, enabled: z.boolean().optional() }), output: done });
/** Deletes a cron with the chats of all its runs. Runs that cannot be deleted, such as ones with uncommitted changes, stay in the paused cron. */
export const deleteCron = defineRpc({ name: "crons.delete", input: z.object({ id }), output: z.object({ remaining: z.number() }) });
export const runCron = defineRpc({ name: "crons.run", input: z.object({ id }), output: done });
export const stopRun = defineRpc({ name: "runs.stop", input: z.object({ id, runId: id }), output: done });
/** `force` also discards uncommitted changes in the worktree of the run. */
export const archiveRun = defineRpc({ name: "runs.archive", input: z.object({ id, runId: id, force: z.boolean() }), output: z.object({ kept: z.string().nullable() }) });
/** Deletes a run and the chat of its agent for good. Not done when `kept` says why its workspace could not be archived. */
export const deleteRun = defineRpc({ name: "runs.delete", input: z.object({ id, runId: id }), output: z.object({ kept: z.string().nullable() }) });
/** Brings an archived agent back, with its workspace, so that the user can go on in its chat. */
export const continueRun = defineRpc({ name: "runs.continue", input: z.object({ id, runId: id }), output: z.object({ agentId: z.string() }) });
/** The next runs of an expression. Empty when it never matches or is not valid. */
export const previewCron = defineRpc({ name: "crons.preview", input: z.object({ expression: z.string().max(200), timezone: z.string().max(100) }), output: z.object({ timezone: z.boolean(), runs: z.array(z.string()) }) });

/** Thrown as the message of an error or stored in a run, so that the client can show them in its own language. */
export const ERRORS = [
  "cron-missing", "cron-invalid", "timezone-invalid", "already-running", "list-unreadable", "project-missing", "workspace-missing", "provider-missing",
  "daemon-restarted", "agent-missing", "still-running", "missed", "agent-busy",
] as const;
export type ErrorCode = (typeof ERRORS)[number];
export const errorCode = (error: unknown): ErrorCode | null => {
  const message = error instanceof Error ? error.message : String(error);
  return ERRORS.find(code => message.includes(code)) ?? null;
};
export const isActive = (run: Run) => run.status === "running" || run.status === "waiting";
