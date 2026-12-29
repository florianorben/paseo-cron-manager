Cron Manager sends a prompt to a new agent at the times you choose. The agents work in the background and do not fill the workspace list or the archive.

## Where to find it

Open **Crons** in the sidebar or search for "Cron Manager" in the Command Center. The number in the sidebar counts the active crons, or in yellow the ones that failed or wait for you.

To see only the crons of the current project beside your chat, add **Crons** from the plus menu of the Explorer.

## What it does

- Runs every few minutes or hours, daily, on certain weekdays, monthly, or by a cron expression with five fields, in a time zone of your choice. The form shows the next three runs.
- Starts a new agent for each run: in the folder of a project, in a new worktree with its own branch, or in a workspace that is already open.
- **Hide from the workspace list** keeps the agent and its workspace out of the sidebar and the archive. Turn it off to see each run like any other workspace.
- **Archive when finished** cleans up 30 minutes after the last message of the agent. While a script of the agent runs in the background it waits longer, for up to 6 hours. When the agent then goes on by itself, the run continues. The chat stays readable in the history. A worktree with uncommitted changes is kept until you discard them.
- **Catch up on a missed run** runs once when the computer was asleep or Paseo was closed at the planned time.
- Shows the last 20 runs with result, duration and the start of the last answer. Select one to read its chat and answer questions of the agent. **Continue** opens the agent in the normal chat of Paseo and restores it first when it is archived. It stays hidden and is then no longer archived automatically.
- Deletes single runs together with the agent and its chat in Paseo. Deleting a cron does the same for all its runs. The sessions that Claude Code and Codex store in their own folders are deleted too. For Codex this needs a version with the command `codex delete`. Other providers may keep their own copy of a session.
- Runs a cron at once, stops a run, and pauses, duplicates, edits and deletes crons.
- Notifies you when a hidden agent fails or waits for an answer.

A cron never runs twice at the same time. If the previous run is not finished, the next one is skipped. A fixed time runs exactly once when clocks change.

## Settings

Provider, model, thinking level and permissions for crons without their own choice, notifications, and the language.

## Requirements and data

- Paseo 0.22.0 or newer. Crons run only while Paseo runs on the host and the plugin is enabled.
- The crons and their history are stored on the host in `plugin-data/cron-manager/crons.json` in Paseo's folder. The file stays when the plugin is removed.
- Each run sends its prompt to the provider, and your provider account pays for it.
- The plugin has no telemetry and needs no account.

The crons are separate from the schedules that Paseo has built in. The interface is available in English and German.
