import { Text } from "react-native";
import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { needsAttention, useCrons, usePreferences } from "./client/data";
import { messages, useMessages } from "./client/messages";
import { PreferencesScreen } from "./client/preferences";
import { CronScreen, ExplorerPanel } from "./client/screen";

function SidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const { t } = useMessages(usePreferences().language);
  const { update } = useCrons();
  const crons = update?.status === "ready" ? update.crons.filter(cron => cron.enabled) : [];
  const urgent = crons.filter(needsAttention).length;
  const count = urgent || crons.length;
  return <SidebarRow icon="AlarmClock" active={currentScreen?.screenId === "crons"} onPress={() => openScreen({ screenId: "crons" })}
    trailing={count > 0 && <Text accessibilityLabel={t(urgent ? "attention" : "activeCount", { count })}
      style={{ color: urgent ? theme.colors.statusWarning : theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12, fontVariant: ["tabular-nums"] }}>{count}</Text>} />;
}

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addScreen({ id: "crons", title: messages.message("title"), Component: CronScreen }),
    client.addSidebarHeaderItem({ id: "crons", title: messages.message("title"), Component: SidebarItem }),
    client.addWorkspacePanel({ id: "project-crons", title: messages.message("title"), icon: "AlarmClock", locations: ["explorer"], minWidth: 320, Component: ExplorerPanel }),
    client.addSettingsScreen({ id: "preferences", title: messages.message("settings"), icon: "AlarmClock", Component: PreferencesScreen }),
    client.addCommandCenterItem({ id: "open-crons", title: messages.message("openCrons"), icon: "AlarmClock", context: "global",
      keywords: ["cron", "schedule", "zeitplan", "geplant", "agent"], onSelect: ({ openScreen }) => openScreen({ screenId: "crons" }) }),
    client.addCommandCenterItem({ id: "open-project-crons", title: messages.message("openProjectCrons"), icon: "AlarmClock", context: "workspace",
      keywords: ["cron", "schedule", "zeitplan", "explorer", "projekt"], onSelect: ({ workspaceLayout }) => {
        const location = workspaceLayout.open({ panelId: "project-crons" }, { placement: { type: "explorer" } });
        workspaceLayout.explorer.show();
        workspaceLayout.focus(location.tabId);
      } }),
  ];
  return () => { cleanups.reverse().forEach(cleanup => cleanup()); };
}
