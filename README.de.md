# Cron-Manager

Schickt Prompts nach Zeitplan an neue Agents, ohne die Workspace-Liste zu füllen. [English](README.md)

![Cron-Manager](assets/screenshot-de.png)

[OVERVIEW.de.md](OVERVIEW.de.md) beschreibt Funktionen, Einstellungen und Datenfluss.

## Aus dem Quelltext installieren

Benötigt Node.js 20 oder neuer. Plugins müssen in den Paseo-Einstellungen aktiviert sein. Plugins sind vertrauenswürdiger Code ohne Sandbox, lies also zuerst den Quelltext.

```sh
npm ci --ignore-scripts
npm run check
paseo plugin install "$(pwd)"
```

Nach einer Änderung lädt `paseo plugin reload cron-manager` das Plugin neu. Laufende Agents laufen dabei weiter.

## Funktionsweise

- `shared/cron.ts` berechnet die Zeiten eines Cron-Ausdrucks in seiner Zeitzone.
- `server/scheduler.ts` startet fällige Crons, wartet auf die Agents und räumt auf. Verborgene Läufe nutzen Paseos Background-Workspaces und -Agents. Paseos eigene Schedules können das nicht, deshalb hat das Plugin einen eigenen Zeitgeber.
- `server/connection.ts` verbindet sich mit dem lokalen Daemon. Paseo 0.22 gibt Plugins nur innerhalb von Anfragen Zugriff auf seine API, ein Zeitgeber läuft aber außerhalb. Spätere Versionen stellen `server.paseo` bereit, das dann Vorrang hat.
- `server/store.ts` verwaltet die Datei mit den Crons. Sie wird jeweils als Ganzes ersetzt, eine beschädigte Datei wird gemeldet und nie überschrieben.

## Lizenz

MIT
