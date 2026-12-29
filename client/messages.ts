import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { en, de } from "./locales";
import { translate } from "./translate";
import { useLanguage, type Language } from "./ui";

export const messages = defineTranslations({ resources: { en, de } });
export type MessageKey = keyof typeof en;

/** Follows Paseo's language unless the plugin settings choose one. */
export function useMessages(override?: Language) {
  const host = useTranslation(messages);
  const surrounding = useLanguage();
  const language = override ?? surrounding;
  return useMemo(() => ({
    locale: language === "auto" ? host.locale : language,
    t: (key: MessageKey, params?: Record<string, string | number>) => language === "auto"
      ? (host.t as (key: string, params?: Record<string, string | number>) => string)(key, params) : translate(language, key, params),
  }), [language, host.locale, host.t]);
}
