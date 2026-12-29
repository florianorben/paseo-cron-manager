import { de, en } from "./locales";

export function translate(language: "en" | "de", key: keyof typeof en, params: Record<string, string | number> = {}): string {
  return (language === "de" ? de : en)[key].replace(/\{\{(\w+)\}\}/g, (match, name: string) => name in params ? String(params[name]) : match);
}
