# Cron Manager

Sends prompts to new agents on a schedule, without filling the workspace list. [Deutsch](README.de.md)

![Cron Manager](assets/screenshot-en.png)

[OVERVIEW.md](OVERVIEW.md) describes features, settings and data flow.

## Install from source

Requires Node.js 20 or newer. Plugins must be enabled in Paseo's settings. Plugins are trusted code without a sandbox, so read the source first.

```sh
npm ci --ignore-scripts
npm run check
paseo plugin install "$(pwd)"
```

After a change, `paseo plugin reload cron-manager` reloads the plugin. Running agents continue.

## How it works

- `shared/cron.ts` computes the times of a cron expression in its time zone.
- `server/scheduler.ts` starts due crons, waits for the agents and cleans up. Hidden runs use Paseo's background workspaces and agents. Paseo's own schedules cannot do that, so the plugin has its own timer.
- `server/connection.ts` connects to the local daemon. Paseo 0.22 gives plugins access to its API only inside of requests, but a timer runs outside of them. Later versions provide `server.paseo`, which then takes precedence.
- `server/store.ts` manages the file with the crons. It is always replaced as a whole, and a damaged file is reported and never overwritten.

## License

MIT
