import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { AUTOMATIC } from "./models";

export const preferencesSchema = z.object({
  /** "auto" follows Paseo's own language. */
  language: z.enum(["auto", "en", "de"]).default("auto"),
  /** "provider/model" or "provider". Empty takes the default model of the first ready provider. */
  model: z.string().trim().max(200).default(""),
  /** IDs of the provider. Empty takes its default, and so does one that the provider or model does not offer. AUTOMATIC works for every provider. */
  thinking: z.string().trim().max(100).default("medium"),
  mode: z.string().trim().max(200).default(AUTOMATIC),
  /** Which runs send a notification. "problems" are failures and agents that wait for an answer. */
  notify: z.enum(["problems", "all", "none"]).default("problems"),
});

export const preferences = defineSettings({ id: "preferences", scope: "host", version: 1, schema: preferencesSchema });
export type Preferences = z.infer<typeof preferencesSchema>;
