Der Cron-Manager schickt zu festgelegten Zeiten einen Prompt an einen neuen Agent. Die Agents arbeiten im Hintergrund und füllen weder die Workspace-Liste noch das Archiv.

## Wo du ihn findest

Öffne **Crons** in der Seitenleiste oder suche im Command Center nach „Cron-Manager“. Die Zahl in der Seitenleiste zählt die aktiven Crons, in Gelb diejenigen, die fehlgeschlagen sind oder auf dich warten.

Nur die Crons des aktuellen Projekts neben deinem Chat zeigt **Crons** im Plus-Menü des Explorers.

## Funktionen

- Läuft alle paar Minuten oder Stunden, täglich, an bestimmten Wochentagen, monatlich oder nach einem Cron-Ausdruck mit fünf Feldern, in einer Zeitzone deiner Wahl. Das Formular zeigt die nächsten drei Läufe.
- Startet für jeden Lauf einen neuen Agent: im Projektordner, in einem neuen Worktree mit eigenem Branch oder in einem bereits offenen Workspace.
- **In der Workspace-Liste verbergen** hält den Agent und seinen Workspace aus Seitenleiste und Archiv heraus. Schalte es aus, um jeden Lauf wie einen normalen Workspace zu sehen.
- **Nach dem Lauf archivieren** räumt 30 Minuten nach der letzten Nachricht des Agents auf. Läuft noch ein Skript des Agents im Hintergrund, wartet es länger, höchstens 6 Stunden. Macht der Agent danach von selbst weiter, geht der Lauf weiter. Der Chat bleibt im Verlauf lesbar. Ein Worktree mit nicht committeten Änderungen bleibt, bis du sie verwirfst.
- **Verpassten Lauf nachholen** läuft einmal, wenn der Rechner zur geplanten Zeit schlief oder Paseo beendet war.
- Zeigt die letzten 20 Läufe mit Ergebnis, Dauer und Anfang der letzten Antwort. Ein Klick zeigt den Chat, dort beantwortest du auch Rückfragen des Agents. **Fortsetzen** öffnet den Agent im normalen Chat von Paseo und stellt ihn vorher wieder her, falls er archiviert ist. Er bleibt verborgen und wird danach nicht mehr automatisch archiviert.
- Löscht einzelne Läufe samt Agent und Chat aus Paseo. Beim Löschen eines Crons gilt das für alle seine Läufe. Auch die Sitzungen, die Claude Code und Codex in ihren eigenen Ordnern ablegen, werden gelöscht. Bei Codex braucht es dafür eine Version mit dem Befehl `codex delete`. Andere Provider können eine eigene Kopie einer Sitzung behalten.
- Führt einen Cron sofort aus, stoppt einen Lauf und pausiert, dupliziert, bearbeitet und löscht Crons.
- Benachrichtigt dich, wenn ein verborgener Agent fehlschlägt oder auf eine Antwort wartet.

Ein Cron läuft nie doppelt. Ist der vorige Lauf noch nicht fertig, wird der nächste übersprungen. Bei der Zeitumstellung läuft eine feste Uhrzeit genau einmal.

## Einstellungen

Provider, Modell, Denkstufe und Berechtigungen für Crons ohne eigene Auswahl, Benachrichtigungen und die Sprache.

## Voraussetzungen und Daten

- Paseo 0.22.0 oder neuer. Crons laufen nur, solange Paseo auf dem Host läuft und das Plugin aktiviert ist.
- Die Crons und ihr Verlauf liegen auf dem Host in `plugin-data/cron-manager/crons.json` im Ordner von Paseo. Die Datei bleibt erhalten, wenn du das Plugin entfernst.
- Jeder Lauf sendet seinen Prompt an den Provider. Die Kosten trägt dein Provider-Konto.
- Das Plugin hat keine Telemetrie und braucht kein Konto.

Die Crons sind unabhängig von den in Paseo eingebauten Schedules. Die Oberfläche gibt es auf Deutsch und Englisch.
