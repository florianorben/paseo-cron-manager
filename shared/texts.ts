import { errorCode, type ErrorCode } from "./contracts";

/** Also used for notifications, which the server writes. */
export type Locale = "en" | "de";
type Key = ErrorCode | "waiting" | "succeeded";
const TEXTS: Record<Locale, Record<Key, string>> = {
  en: {
    "cron-missing": "This cron no longer exists.", "cron-invalid": "This schedule is not valid or never matches.", "timezone-invalid": "Enter a valid IANA time zone, such as Europe/Berlin.",
    "already-running": "The previous run is not finished yet.", "list-unreadable": "The saved crons are damaged.",
    "project-missing": "Paseo no longer knows this project. Choose another one.", "workspace-missing": "This workspace is archived or removed. Choose another target.",
    "provider-missing": "No provider is ready. Check the providers in Paseo's settings.",
    "daemon-restarted": "Paseo was restarted during the run.", "agent-missing": "The agent could not be found.",
    "still-running": "Skipped because the previous run was not finished.", missed: "Missed because the computer was asleep or Paseo was closed.",
    "agent-busy": "The agent is working right now. Stop it first.",
    waiting: "The agent is waiting for your answer.", succeeded: "Finished.",
  },
  de: {
    "cron-missing": "Diesen Cron gibt es nicht mehr.", "cron-invalid": "Dieser Zeitplan ist ungültig oder trifft nie zu.", "timezone-invalid": "Gib eine gültige IANA-Zeitzone ein, zum Beispiel Europe/Berlin.",
    "already-running": "Der vorige Lauf ist noch nicht fertig.", "list-unreadable": "Die gespeicherten Crons sind beschädigt.",
    "project-missing": "Paseo kennt dieses Projekt nicht mehr. Wähle ein anderes.", "workspace-missing": "Dieser Workspace ist archiviert oder entfernt. Wähle ein anderes Ziel.",
    "provider-missing": "Kein Provider ist bereit. Prüfe die Provider in den Paseo-Einstellungen.",
    "daemon-restarted": "Paseo wurde während des Laufs neu gestartet.", "agent-missing": "Der Agent wurde nicht gefunden.",
    "still-running": "Übersprungen, weil der vorige Lauf noch nicht fertig war.", missed: "Verpasst, weil der Rechner schlief oder Paseo beendet war.",
    "agent-busy": "Der Agent arbeitet gerade. Stoppe ihn zuerst.",
    waiting: "Der Agent wartet auf deine Antwort.", succeeded: "Fertig.",
  },
};

export const text = (locale: Locale, key: Key) => TEXTS[locale][key];
export function describeError(locale: Locale, error: unknown): string {
  const code = errorCode(error);
  return code ? text(locale, code) : error instanceof Error ? error.message : String(error);
}
