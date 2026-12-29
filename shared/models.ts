export interface Option { id: string; label: string }

/** The part of Paseo's provider snapshot that the choice of a model needs. */
export interface ProviderSnapshotEntry {
  provider: string;
  status: string;
  enabled?: boolean;
  label?: string;
  shownModels?: readonly string[] | null;
  modes?: readonly Option[] | null;
  models?: readonly {
    id: string; label?: string; isDefault?: boolean; isSelectable?: boolean; legacy?: boolean; thinkingOptions?: readonly Option[] | null;
  }[] | null;
}

export interface AvailableModel {
  id: string;
  label: string;
  isDefault: boolean;
  legacy: boolean;
  thinking: readonly Option[];
}

export interface AvailableProvider {
  id: string;
  label: string;
  models: AvailableModel[];
  defaultModelId: string;
  modes: readonly Option[];
}

export function parseModelSelection(value: string): { provider: string; model: string } {
  const trimmed = value.trim();
  const separator = trimmed.indexOf("/");
  if (separator <= 0 || separator === trimmed.length - 1) {
    return { provider: trimmed, model: "" };
  }
  return {
    provider: trimmed.slice(0, separator),
    model: trimmed.slice(separator + 1),
  };
}

export function formatModelSelection(provider: string, model: string): string {
  return model ? `${provider}/${model}` : provider;
}

export function collectAvailableProviders(entries: readonly ProviderSnapshotEntry[]): AvailableProvider[] {
  const result: AvailableProvider[] = [];
  for (const entry of entries) {
    if (entry.enabled === false || entry.status !== "ready") continue;
    const shownOrder = new Map((entry.shownModels ?? []).map((id, index) => [id, index]));
    const seen = new Set<string>();
    const models: AvailableModel[] = [];
    for (const model of entry.models ?? []) {
      if (model.isSelectable === false || seen.has(model.id)) continue;
      seen.add(model.id);
      models.push({
        id: model.id,
        label: model.label || model.id,
        isDefault: model.isDefault === true,
        legacy: model.legacy === true,
        thinking: model.thinkingOptions ?? [],
      });
    }
    models.sort((a, b) => {
      const aShown = shownOrder.get(a.id);
      const bShown = shownOrder.get(b.id);
      if (aShown !== undefined || bShown !== undefined) {
        if (aShown === undefined) return 1;
        if (bShown === undefined) return -1;
        return aShown - bShown;
      }
      if (a.legacy !== b.legacy) return a.legacy ? 1 : -1;
      return 0;
    });
    const defaultModelId =
      models.find(m => m.isDefault)?.id ??
      models[0]?.id ??
      "";
    result.push({
      id: entry.provider,
      label: entry.label || entry.provider,
      models,
      defaultModelId,
      modes: entry.modes ?? [],
    });
  }
  return result;
}

/** The model an agent starts with. Null when nothing is configured and no provider is ready. */
export function resolveModel(configured: string, providers: readonly AvailableProvider[]): string | null {
  if (configured) {
    const { provider, model } = parseModelSelection(configured);
    return model ? configured : formatModelSelection(provider, providers.find(item => item.id === provider)?.defaultModelId ?? "");
  }
  const [first] = providers;
  return first ? formatModelSelection(first.id, first.defaultModelId) : null;
}

/** The automatic mode of whichever provider is used. Not an ID, because Codex has a mode "auto" that is its default one. */
export const AUTOMATIC = "@auto";

export type AgentSettings = { model: string; mode: string; thinking: string };

/** What a new agent starts with. A mode or level is null when the provider's own default applies. */
export function resolveAgent(settings: AgentSettings, providers: readonly AvailableProvider[]): { provider: string; mode: Option | null; thinking: Option | null } | null {
  const selection = resolveModel(settings.model, providers);
  if (!selection) return null;
  const { provider: id, model } = parseModelSelection(selection);
  const provider = providers.find(item => item.id === id);
  const mode = (wanted: string) => provider?.modes.find(item => item.id === wanted);
  return {
    provider: selection,
    mode: (settings.mode === AUTOMATIC ? mode("auto-review") ?? mode("auto") : mode(settings.mode)) ?? null,
    thinking: provider?.models.find(item => item.id === model)?.thinking.find(item => item.id === settings.thinking) ?? null,
  };
}
