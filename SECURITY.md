# Security

Report vulnerabilities through the private vulnerability reporting of the source repository. Include the version and steps to reproduce. Leave out private prompts.

The latest release is supported.

- The server part stores its data in one file, `plugin-data/cron-manager/crons.json` in Paseo's folder, readable only by the user of the daemon.
- It connects to the local Paseo daemon with the local authentication and to nothing else. Credentials do not reach the app.
- Deleting a run removes its agent and chat from Paseo, and deleting a cron those of all its runs. In the folder of Claude Code (`~/.claude` or `CLAUDE_CONFIG_DIR`) it also deletes the files and folders that are named exactly after the session ID of these agents. For Codex it runs `codex delete --force` with the session ID. Copies of other providers are not touched.
- Each run sends the prompt of the cron to the provider that you configured, without anyone watching. The agent has the permissions of the cron or of the plugin settings, by default the automatic mode of the provider. If the provider has none, its default mode applies.
- Hidden agents appear only in the plugin. In Paseo, the workspace list can show background workspaces.
- Everyone who may manage the host in Paseo can read, change and start the crons.
