import { useCallback, useEffect, useMemo, useState } from "react";
import { usePaseo, useProjects as useProjectRefs, useSettings, useSubscription } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isActive, watchCrons, type Cron, type Run, type Target, type Update } from "../shared/contracts";
import { collectAvailableProviders, type AvailableProvider } from "../shared/models";
import { preferences, preferencesSchema, type Preferences } from "../shared/preferences";
import { describeError, type Locale } from "../shared/texts";
import { useMessages } from "./messages";

const DEFAULTS = preferencesSchema.parse({});

/** The defaults apply until the settings are loaded, and when they cannot be. */
export function usePreferences(): Preferences {
  const settings = useSettings(preferences);
  return settings.status === "ready" ? settings.values : DEFAULTS;
}

/** The last list stays visible during a reconnect. */
export function useCrons(): { update: Update | null; failed: string | null } {
  const [update, setUpdate] = useState<Update | null>(null);
  const subscription = useSubscription(watchCrons, {}, setUpdate);
  return { update, failed: subscription.status === "error" ? subscription.error.message : null };
}

/** The last run that says something about the cron. */
export const lastRun = (cron: Cron): Run | undefined => cron.runs.find(run => isActive(run)) ?? cron.runs[0];
/** The user has to do something: answer the agent, or look at a failure. */
export const needsAttention = (cron: Cron) => ["waiting", "failed"].includes(lastRun(cron)?.status ?? "");

export type Project = { id: string; name: string; git: boolean };
export type Workspace = { id: string; name: string; projectId: string | null; project: string | null };

export interface Places { projects: readonly Project[]; workspaces: readonly Workspace[]; nameOf(cron: Pick<Cron, "target" | "targetName">): string; projectOf(target: Target): string | null }

export function usePlaces(): Places {
  const paseo = usePaseo();
  const cache = useQueryClient();
  const { t } = useMessages();
  const queryKey = useMemo(() => ["cron-manager", "places"], []);
  const { data } = useQuery({
    queryKey, retry: 1, staleTime: 15_000,
    queryFn: async () => {
      const [{ projects }, { entries }] = await Promise.all([paseo.projects.list(), paseo.workspaces.list({ page: { limit: 200 } })]);
      return {
        projects: projects.map((project): Project => ({ id: project.projectId, name: project.projectCustomName || project.projectDisplayName, git: project.projectKind === "git" }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        workspaces: entries.filter(entry => !entry.archivingAt).map((entry): Workspace => ({ id: entry.id, name: entry.name, projectId: entry.projectId, project: entry.projectDisplayName })),
      };
    },
  });
  useEffect(() => paseo.projects.subscribe(() => { void cache.invalidateQueries({ queryKey }); }), [paseo, cache, queryKey]);
  return useMemo(() => {
    const { projects, workspaces } = data ?? { projects: [], workspaces: [] };
    const find = (target: Target) => (target.kind === "project" ? projects : workspaces).find(item => item.id === target.id);
    return {
      projects, workspaces,
      /** The current name. The stored one stands in while the list loads and when the target was removed. */
      nameOf: ({ target, targetName }) => find(target)?.name ?? (data && targetName ? t("targetGone", { name: targetName }) : targetName),
      projectOf: target => target.kind === "project" ? target.id : workspaces.find(item => item.id === target.id)?.projectId ?? null,
    };
  }, [data, t]);
}

/** Paseo's own icons need its reference to a project. */
export function useProjectRef(hostId: string, projectId: string | null) {
  const refs = useProjectRefs({ hosts: [hostId] });
  return refs.find(ref => ref.id === projectId) ?? null;
}

export function useProviders(): { providers: readonly AvailableProvider[]; loading: boolean } {
  const paseo = usePaseo();
  const [providers, setProviders] = useState<readonly AvailableProvider[] | null>(null);
  useEffect(() => {
    let active = true;
    const show = ({ entries }: { entries: Parameters<typeof collectAvailableProviders>[0] }) => { if (active) setProviders(collectAvailableProviders(entries)); };
    const unsubscribe = paseo.providers.subscribe(show);
    // Without the list the current choice stays visible and can be reset.
    paseo.providers.snapshot().then(show, () => { if (active) setProviders(current => current ?? []); });
    return () => { active = false; unsubscribe(); };
  }, [paseo]);
  return { providers: providers ?? [], loading: providers === null };
}

export const toLocale = (locale: string): Locale => locale.startsWith("de") ? "de" : "en";
export function useErrorText() {
  const { locale } = useMessages();
  return useCallback((error: unknown) => describeError(toLocale(locale), error), [locale]);
}
