# Changelog

## 1.7.1

- Fixed: the cursor could jump while typing. All text fields now use a native text buffer.

## 1.7.0

- Fixed: archiving right after the first answer stopped scripts that the agent had left running in the background. Agents are now archived 30 minutes after their last message, and later while such a script still runs, for up to 6 hours.
- When an agent goes on by itself after its script has ended, the run continues and shows the new result.

## 1.6.0

- Deleting a run or a cron also deletes the sessions that Codex stores for its agents, with the command `codex delete`.

## 1.5.0

- Deleting a run or a cron also deletes the session files that Claude Code stores for its agents.

## 1.4.0

- Deleting a cron also deletes the agents and chats of all its runs from Paseo for good, including runs that are no longer in the history. If a run holds uncommitted changes, the cron stays paused with that run.

## 1.3.0

- Deleting a run also deletes its agent and chat from Paseo for good.

## 1.2.0

- Single runs can be deleted from the history. A hidden agent is archived first, and a worktree with uncommitted changes is kept.

## 1.1.0

- **Continue conversation** on each run opens its agent in the normal chat of Paseo. An archived agent is restored first, with its workspace and worktree, and the plugin then no longer archives it on its own.
- **Run now** is a labeled button in the details of a cron.

## 1.0.0

- Crons that send a prompt to a new agent, in the folder of a project, in a new worktree or in an open workspace.
- Agents and their workspaces stay out of the workspace list and the archive, or appear there on request.
- Archiving after each run can be turned off. A worktree with uncommitted changes is always kept.
- History with the chat of each run, run now, stop, pause, duplicate, and catching up on a missed run.
- Notification when a hidden agent fails or waits for an answer.
- English and German.
