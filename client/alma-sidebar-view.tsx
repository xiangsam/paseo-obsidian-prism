import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  useAgent,
  useAgents,
  useHosts,
  usePaseo,
  useTranslation,
  useWorkspace,
  useWorkspaces,
  type AgentRef,
  type Group,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ProviderIcon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { messages } from "./translations";

type TranslateFn = (key: keyof typeof messages.resources.en) => string;
type SidebarTheme = PluginSidebarViewProps["theme"];

type SectionKey = "needs_you" | "working" | "today" | "earlier";

const DEFAULT_VISIBLE_PROJECTS = 5; // + "All" = 6 cards (3 tidy rows of 2)
const DEFAULT_TODAY_LIMIT = 14;
const DEFAULT_EARLIER_LIMIT = 10;

function parseHexRgb(color: string): [number, number, number] | null {
  const m = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1]!;
  if (h.length === 3) {
    return [
      Number.parseInt(h[0]! + h[0]!, 16),
      Number.parseInt(h[1]! + h[1]!, 16),
      Number.parseInt(h[2]! + h[2]!, 16),
    ];
  }
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function withAlpha(color: string, alpha: number): string {
  const rgb = parseHexRgb(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function workspaceActivityMs(ws: PluginWorkspaceSnapshot): number {
  const raw = ws.lastPromptAt || ws.statusEnteredAt || ws.createdAt;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareWorkspaceRecency(
  a: PluginWorkspaceSnapshot,
  b: PluginWorkspaceSnapshot,
): number {
  const diff = workspaceActivityMs(b) - workspaceActivityMs(a);
  if (diff !== 0) return diff;
  return (a.title || a.name).localeCompare(b.title || b.name);
}

function startOfTodayMs(nowMs: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function classifyWorkspaceSection(
  ws: PluginWorkspaceSnapshot,
  todayCutoffMs: number,
): SectionKey {
  if (
    ws.indicator === "needs_input" ||
    ws.indicator === "failed" ||
    ws.indicator === "attention"
  ) {
    return "needs_you";
  }
  if (ws.indicator === "running") {
    return "working";
  }
  const ts = workspaceActivityMs(ws);
  if (ts >= todayCutoffMs) return "today";
  return "earlier";
}

function formatCompactTime(tsMs: number, nowMs: number): string {
  if (!tsMs) return "";
  const deltaSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (deltaSec < 60) return "now";
  const mins = Math.floor(deltaSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d`;
  const d = new Date(tsMs);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const AgentLeadingIcon = memo(function AgentLeadingIcon({
  agentRef,
  fallbackColor,
  size,
}: {
  agentRef: AgentRef;
  fallbackColor: string;
  size: number;
}) {
  const agent = useAgent(agentRef);
  if (!agent?.provider) {
    return <Icon name="Terminal" size={size - 1} color={fallbackColor} />;
  }
  const providerKey = agent.provider.split("/")[0] || agent.provider;
  return (
    <ProviderIcon
      provider={providerKey}
      hostId={agent.hostId}
      size={size}
      color={fallbackColor}
    />
  );
});

const ProjectFilterCard = memo(function ProjectFilterCard({
  group,
  selected,
  runningCount,
  needsCount,
  hostLabel,
  theme,
  t,
  onSelect,
  onCreateInProject,
}: {
  group: Group<WorkspaceRef>;
  selected: boolean;
  runningCount: number;
  needsCount: number;
  hostLabel: string | null;
  theme: SidebarTheme;
  t: TranslateFn;
  onSelect: (projectKey: string) => void;
  onCreateInProject: (ws: PluginWorkspaceSnapshot) => void;
}) {
  const sampleRef = group.items[0];
  const sampleWs = useWorkspace(sampleRef!);
  const [hovered, setHovered] = useState(false);

  const displayName = group.title || sampleWs?.projectDisplayName || group.key;
  const iconName = sampleWs?.projectKind === "git" ? "GitBranch" : "Folder";

  return (
    <Pressable
      onPress={() => onSelect(group.key)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        flexBasis: "47%",
        flexGrow: 1,
        maxWidth: "50%",
        minWidth: 0,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: selected
          ? withAlpha(theme.colors.accent, 0.5)
          : hovered
            ? withAlpha(theme.colors.foreground, 0.14)
            : theme.colors.border,
        backgroundColor: selected
          ? theme.colors.surface2
          : pressed || hovered
            ? withAlpha(theme.colors.surface2, 0.72)
            : theme.colors.surface1,
        paddingHorizontal: 8,
        paddingVertical: 6.5,
        gap: 3,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 }}>
        <Icon
          name={iconName}
          size={11.5}
          color={selected ? theme.colors.accent : theme.colors.foregroundMuted}
        />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            flex: 1,
            minWidth: 0,
            color: selected ? theme.colors.foreground : theme.colors.foreground,
            fontSize: 11.5,
            fontWeight: "600",
          }}
        >
          {displayName}
        </Text>
        {(selected || hovered) && sampleWs ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              onCreateInProject(sampleWs);
            }}
            hitSlop={4}
            accessibilityLabel={t("alma_newWorkspaceInProject")}
            style={({ pressed }) => ({
              width: 16,
              height: 16,
              borderRadius: 4,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed
                ? withAlpha(theme.colors.accent, 0.22)
                : withAlpha(theme.colors.foreground, 0.08),
            })}
          >
            <Icon name="Plus" size={10.5} color={theme.colors.foreground} />
          </Pressable>
        ) : null}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
          minWidth: 0,
        }}
      >
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: 10.5,
            flexShrink: 1,
          }}
        >
          {hostLabel ? `${group.items.length} · ${hostLabel}` : `${group.items.length} ${t("alma_wsUnit")}`}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          {needsCount > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2.5 }}>
              <View
                style={{
                  width: 5.5,
                  height: 5.5,
                  borderRadius: 999,
                  backgroundColor: theme.colors.statusWarning,
                }}
              />
              <Text
                style={{
                  color: theme.colors.statusWarning,
                  fontSize: 10,
                  fontWeight: "600",
                }}
              >
                {needsCount}
              </Text>
            </View>
          ) : null}
          {runningCount > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2.5 }}>
              <View
                style={{
                  width: 5.5,
                  height: 5.5,
                  borderRadius: 999,
                  backgroundColor: theme.colors.accent,
                }}
              />
              <Text
                style={{
                  color: theme.colors.accent,
                  fontSize: 10,
                  fontWeight: "600",
                }}
              >
                {runningCount}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

const AlmaWorkspaceRow = memo(function AlmaWorkspaceRow({
  wsRef,
  isActive,
  section,
  nowMs,
  showProjectTag,
  theme,
  t,
  onOpen,
  onArchive,
}: {
  wsRef: WorkspaceRef;
  isActive: boolean;
  section: SectionKey;
  nowMs: number;
  showProjectTag: boolean;
  theme: SidebarTheme;
  t: TranslateFn;
  onOpen: (ref: WorkspaceRef) => void;
  onArchive: (ref: WorkspaceRef, label: string) => void;
}) {
  const ws = useWorkspace(wsRef);
  const agentRefs = useAgents({
    where: (a) => !a.background && a.workspaceId === wsRef.id && a.hostId === wsRef.hostId,
    orderBy: ["updatedAt", "desc"],
  });
  const [hovered, setHovered] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const handleArchivePress = useCallback(() => {
    if (!ws) return;
    if (!confirmArchive) {
      setConfirmArchive(true);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => {
        setConfirmArchive(false);
      }, 3800);
      return;
    }
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirmArchive(false);
    onArchive(ws.ref, ws.title || ws.name);
  }, [confirmArchive, onArchive, ws]);

  if (!ws) return null;

  const title = (ws.title || ws.name || ws.id).trim();
  const primaryAgentRef = agentRefs[0] ?? null;
  const tsMs = workspaceActivityMs(ws);
  const relTime = formatCompactTime(tsMs, nowMs);

  const badgeDotColor =
    ws.indicator === "failed"
      ? theme.colors.statusDanger
      : ws.indicator === "needs_input"
        ? theme.colors.statusWarning
        : ws.indicator === "running" || ws.indicator === "attention"
          ? theme.colors.accent
          : null;

  const statusText =
    ws.indicator === "failed"
      ? t("alma_statusFailed")
      : ws.indicator === "needs_input"
        ? t("alma_statusNeedsInput")
        : ws.indicator === "attention"
          ? t("alma_statusAttention")
          : null;

  const showArchiveAction = Platform.OS === "web" && (hovered || confirmArchive);

  return (
    <Pressable
      onPress={() => onOpen(ws.ref)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        position: "relative",
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        minHeight: 29,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: isActive
          ? theme.colors.surface2
          : pressed
            ? theme.colors.surface2
            : hovered
              ? withAlpha(theme.colors.surface2, 0.56)
              : "transparent",
      })}
    >
      {isActive ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 1,
            top: 6,
            bottom: 6,
            width: 2.5,
            borderRadius: 99,
            backgroundColor: theme.colors.accent,
          }}
        />
      ) : null}

      <View
        style={{
          position: "relative",
          width: 16,
          height: 16,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          opacity: section === "earlier" && !isActive ? 0.72 : 0.92,
        }}
      >
        {primaryAgentRef ? (
          <AgentLeadingIcon
            agentRef={primaryAgentRef}
            fallbackColor={theme.colors.foregroundMuted}
            size={14}
          />
        ) : (
          <Icon
            name={ws.projectKind === "git" ? "GitBranch" : "Folder"}
            size={13}
            color={theme.colors.foregroundMuted}
          />
        )}
        {badgeDotColor ? (
          <View
            style={{
              position: "absolute",
              right: -1.5,
              bottom: -1.5,
              width: 6,
              height: 6,
              borderRadius: 999,
              backgroundColor: badgeDotColor,
              borderWidth: 1,
              borderColor: isActive ? theme.colors.surface2 : theme.colors.surface0,
            }}
          />
        ) : null}
      </View>

      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{
          flex: 1,
          minWidth: 0,
          color: isActive
            ? theme.colors.foreground
            : section === "earlier"
              ? withAlpha(theme.colors.foreground, 0.8)
              : theme.colors.foreground,
          fontSize: 12.5,
          fontWeight: isActive ? "600" : "400",
        }}
      >
        {title}
      </Text>

      {showArchiveAction ? (
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            handleArchivePress();
          }}
          hitSlop={4}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            paddingHorizontal: confirmArchive ? 5 : 3,
            paddingVertical: 2,
            borderRadius: 5,
            backgroundColor: confirmArchive
              ? withAlpha(theme.colors.statusDanger, 0.16)
              : pressed
                ? withAlpha(theme.colors.foreground, 0.1)
                : "transparent",
          })}
        >
          <Icon
            name="Archive"
            size={11.5}
            color={confirmArchive ? theme.colors.statusDanger : theme.colors.foregroundMuted}
          />
          {confirmArchive ? (
            <Text
              style={{
                color: theme.colors.statusDanger,
                fontSize: 10,
                fontWeight: "600",
              }}
            >
              {t("alma_confirmArchive")}
            </Text>
          ) : null}
        </Pressable>
      ) : statusText ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <View
            style={{
              width: 5,
              height: 5,
              borderRadius: 999,
              backgroundColor: badgeDotColor ?? theme.colors.statusWarning,
            }}
          />
          <Text
            style={{
              color: badgeDotColor ?? theme.colors.statusWarning,
              fontSize: 10.5,
              fontWeight: "500",
            }}
          >
            {statusText}
          </Text>
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {showProjectTag && ws.projectDisplayName ? (
            <Text
              numberOfLines={1}
              style={{
                maxWidth: 64,
                color: withAlpha(theme.colors.foregroundMuted, 0.72),
                fontSize: 10,
              }}
            >
              {ws.projectDisplayName}
            </Text>
          ) : null}
          {relTime ? (
            <Text
              style={{
                color:
                  section === "working"
                    ? theme.colors.accent
                    : withAlpha(theme.colors.foregroundMuted, 0.78),
                fontSize: 10.5,
                fontVariant: ["tabular-nums"],
              }}
            >
              {relTime}
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
});

export function AlmaSidebarView({
  theme,
  layout,
  active,
  navigation,
  dismiss,
}: PluginSidebarViewProps) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const hosts = useHosts();

  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [projectsExpanded, setProjectsExpanded] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<SectionKey, boolean>>>(
    {},
  );
  const [expandedLimits, setExpandedLimits] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const todayCutoffMs = useMemo(() => startOfTodayMs(nowMs), [nowMs]);

  const hostLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of hosts) {
      map.set(h.serverId, h.label);
    }
    return map;
  }, [hosts]);

  // Project groups for the Alma-style 2-column filter grid
  const projectGroups = useWorkspaces({
    where: (ws) => !ws.background && !ws.archivingAt,
    orderBy: compareWorkspaceRecency,
    groupBy: (ws) => ({
      key: `${ws.hostId}:${ws.projectId}`,
      title: ws.projectDisplayName,
    }),
  });

  const runningByProjectGroups = useWorkspaces({
    where: (ws) => !ws.background && !ws.archivingAt && ws.indicator === "running",
    groupBy: (ws) => `${ws.hostId}:${ws.projectId}`,
  });

  const needsByProjectGroups = useWorkspaces({
    where: (ws) =>
      !ws.background &&
      !ws.archivingAt &&
      (ws.indicator === "needs_input" ||
        ws.indicator === "failed" ||
        ws.indicator === "attention"),
    groupBy: (ws) => `${ws.hostId}:${ws.projectId}`,
  });

  const { runningCountMap, totalRunning } = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;
    for (const g of runningByProjectGroups) {
      map.set(g.key, g.items.length);
      total += g.items.length;
    }
    return { runningCountMap: map, totalRunning: total };
  }, [runningByProjectGroups]);

  const { needsCountMap, totalNeeds } = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;
    for (const g of needsByProjectGroups) {
      map.set(g.key, g.items.length);
      total += g.items.length;
    }
    return { needsCountMap: map, totalNeeds: total };
  }, [needsByProjectGroups]);

  const totalWorkspaces = useMemo(
    () => projectGroups.reduce((acc, g) => acc + g.items.length, 0),
    [projectGroups],
  );

  // Detect duplicate project names across multiple hosts so we only show host hint when disambiguation helps
  const duplicateProjectNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of projectGroups) {
      const name = (g.title || "").trim().toLowerCase();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [name, c] of counts) {
      if (c > 1) dups.add(name);
    }
    return dups;
  }, [projectGroups]);

  // Clear project filter if that project disappears
  useEffect(() => {
    if (selectedProjectKey && !projectGroups.some((g) => g.key === selectedProjectKey)) {
      setSelectedProjectKey(null);
    }
  }, [projectGroups, selectedProjectKey]);

  const visibleProjectGroups = useMemo(() => {
    if (projectsExpanded || projectGroups.length <= DEFAULT_VISIBLE_PROJECTS) {
      return projectGroups;
    }
    const head = projectGroups.slice(0, DEFAULT_VISIBLE_PROJECTS);
    if (
      selectedProjectKey &&
      !head.some((g) => g.key === selectedProjectKey)
    ) {
      const selected = projectGroups.find((g) => g.key === selectedProjectKey);
      if (selected) {
        return [...head.slice(0, DEFAULT_VISIBLE_PROJECTS - 1), selected];
      }
    }
    return head;
  }, [projectGroups, projectsExpanded, selectedProjectKey]);

  const hiddenProjectCount = Math.max(0, projectGroups.length - visibleProjectGroups.length);

  // Grouped workspace rows filtered by active project card
  const sectionGroups = useWorkspaces({
    where: (ws) => {
      if (ws.background || ws.archivingAt) return false;
      if (selectedProjectKey && `${ws.hostId}:${ws.projectId}` !== selectedProjectKey) {
        return false;
      }
      return true;
    },
    orderBy: compareWorkspaceRecency,
    groupBy: (ws) => classifyWorkspaceSection(ws, todayCutoffMs),
  });

  const sectionsMap = useMemo(() => {
    const map = new Map<SectionKey, readonly WorkspaceRef[]>();
    for (const g of sectionGroups) {
      map.set(g.key as SectionKey, g.items);
    }
    return map;
  }, [sectionGroups]);

  const handleToggleProject = useCallback((projectKey: string) => {
    setSelectedProjectKey((prev) => (prev === projectKey ? null : projectKey));
  }, []);

  const handleOpenWorkspace = useCallback(
    (ref: WorkspaceRef) => {
      navigation.openWorkspace(ref);
      if (layout.compact) {
        dismiss();
      }
    },
    [dismiss, layout.compact, navigation],
  );

  const handleCreateInProject = useCallback(
    async (ws: PluginWorkspaceSnapshot) => {
      try {
        const created = await paseo.projects.ref(ws.project).createWorkspace();
        navigation.openWorkspace({
          kind: "workspace",
          hostId: ws.hostId,
          id: created.id,
          key: `${ws.hostId}:${created.id}`,
        });
        if (layout.compact) dismiss();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("alma_createFailed"));
      }
    },
    [dismiss, layout.compact, navigation, paseo, t, toast],
  );

  const handleArchiveWorkspace = useCallback(
    async (ref: WorkspaceRef, label: string) => {
      try {
        await paseo.workspaces.ref(ref).archive();
        toast.show(`${t("alma_archivedToast")}: ${label}`, { variant: "info" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("alma_archiveFailed"));
      }
    },
    [paseo, t, toast],
  );

  const orderedSections: Array<{ key: SectionKey; label: string; defaultLimit: number }> = useMemo(
    () => [
      { key: "needs_you", label: t("alma_sectionNeedsYou"), defaultLimit: 20 },
      { key: "working", label: t("alma_sectionWorking"), defaultLimit: 20 },
      { key: "today", label: t("alma_sectionToday"), defaultLimit: DEFAULT_TODAY_LIMIT },
      { key: "earlier", label: t("alma_sectionEarlier"), defaultLimit: DEFAULT_EARLIER_LIMIT },
    ],
    [t],
  );

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal: 8,
        paddingTop: 4,
        paddingBottom: 16,
        gap: 6,
      }}
    >
      {/* Top 2-column Alma-style Project filter grid */}
      <View style={{ gap: 6 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 4,
          }}
        >
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: 11,
              fontWeight: "600",
            }}
          >
            {t("alma_projectsHeader")}
          </Text>
          {selectedProjectKey ? (
            <Pressable
              onPress={() => setSelectedProjectKey(null)}
              hitSlop={6}
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 0.9 })}
            >
              <Text style={{ color: theme.colors.accent, fontSize: 10.5, fontWeight: "500" }}>
                {t("alma_showAll")}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {/* "All" tile */}
          <Pressable
            onPress={() => setSelectedProjectKey(null)}
            style={({ pressed }) => ({
              flexBasis: "47%",
              flexGrow: 1,
              maxWidth: "50%",
              minWidth: 0,
              borderRadius: 9,
              borderWidth: 1,
              borderColor:
                selectedProjectKey === null
                  ? withAlpha(theme.colors.accent, 0.5)
                  : theme.colors.border,
              backgroundColor:
                selectedProjectKey === null
                  ? theme.colors.surface2
                  : pressed
                    ? withAlpha(theme.colors.surface2, 0.72)
                    : theme.colors.surface1,
              paddingHorizontal: 8,
              paddingVertical: 6.5,
              gap: 3,
            })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Icon
                name="Layers"
                size={11.5}
                color={
                  selectedProjectKey === null
                    ? theme.colors.accent
                    : theme.colors.foregroundMuted
                }
              />
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foreground,
                  fontSize: 11.5,
                  fontWeight: "600",
                }}
              >
                {t("alma_allProjects")}
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 4,
              }}
            >
              <Text
                numberOfLines={1}
                style={{ color: theme.colors.foregroundMuted, fontSize: 10.5 }}
              >
                {`${totalWorkspaces} ${t("alma_wsUnit")}`}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                {totalNeeds > 0 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2.5 }}>
                    <View
                      style={{
                        width: 5.5,
                        height: 5.5,
                        borderRadius: 999,
                        backgroundColor: theme.colors.statusWarning,
                      }}
                    />
                    <Text
                      style={{
                        color: theme.colors.statusWarning,
                        fontSize: 10,
                        fontWeight: "600",
                      }}
                    >
                      {totalNeeds}
                    </Text>
                  </View>
                ) : null}
                {totalRunning > 0 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2.5 }}>
                    <View
                      style={{
                        width: 5.5,
                        height: 5.5,
                        borderRadius: 999,
                        backgroundColor: theme.colors.accent,
                      }}
                    />
                    <Text
                      style={{
                        color: theme.colors.accent,
                        fontSize: 10,
                        fontWeight: "600",
                      }}
                    >
                      {totalRunning}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Pressable>

          {visibleProjectGroups.map((group) => {
            const nameLower = (group.title || "").trim().toLowerCase();
            const hostId = group.items[0]?.hostId ?? "";
            const hostLabel = duplicateProjectNames.has(nameLower)
              ? (hostLabelById.get(hostId) ?? null)
              : null;
            return (
              <ProjectFilterCard
                key={group.key}
                group={group}
                selected={selectedProjectKey === group.key}
                runningCount={runningCountMap.get(group.key) ?? 0}
                needsCount={needsCountMap.get(group.key) ?? 0}
                hostLabel={hostLabel}
                theme={theme}
                t={t}
                onSelect={handleToggleProject}
                onCreateInProject={handleCreateInProject}
              />
            );
          })}
        </View>

        {projectGroups.length > DEFAULT_VISIBLE_PROJECTS ? (
          <Pressable
            onPress={() => setProjectsExpanded((v) => !v)}
            style={({ pressed }) => ({
              alignSelf: "center",
              paddingHorizontal: 10,
              paddingVertical: 2,
              borderRadius: 6,
              opacity: pressed ? 0.65 : 0.8,
            })}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {projectsExpanded
                ? t("alma_lessProjects")
                : `${hiddenProjectCount} ${t("alma_moreProjectsSuffix")}`}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Ultra-compact 1-line workspace sections */}
      {totalWorkspaces === 0 ? (
        <View style={{ paddingVertical: 20, alignItems: "center" }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {t("alma_emptyWorkspaces")}
          </Text>
        </View>
      ) : (
        orderedSections.map(({ key, label, defaultLimit }) => {
          const items = sectionsMap.get(key);
          if (!items || items.length === 0) return null;
          const isCollapsed = Boolean(collapsedSections[key]);
          const isExpandedLimit = Boolean(expandedLimits[key]);
          const visibleItems =
            isExpandedLimit || items.length <= defaultLimit
              ? items
              : items.slice(0, defaultLimit);
          const hiddenCount = Math.max(0, items.length - visibleItems.length);

          return (
            <View key={key} style={{ marginTop: 6, gap: 1 }}>
              <Pressable
                onPress={() =>
                  setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 6,
                  paddingVertical: 3,
                  borderRadius: 6,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Text
                    style={{
                      color:
                        key === "needs_you"
                          ? theme.colors.statusWarning
                          : key === "working"
                            ? theme.colors.accent
                            : theme.colors.foregroundMuted,
                      fontSize: 11,
                      fontWeight: "600",
                    }}
                  >
                    {label}
                  </Text>
                  <Text
                    style={{
                      color: withAlpha(theme.colors.foregroundMuted, 0.65),
                      fontSize: 10.5,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {items.length}
                  </Text>
                </View>
                <Icon
                  name={isCollapsed ? "ChevronRight" : "ChevronDown"}
                  size={11}
                  color={withAlpha(theme.colors.foregroundMuted, 0.6)}
                />
              </Pressable>

              {!isCollapsed ? (
                <View style={{ gap: 1 }}>
                  {visibleItems.map((wsRef) => {
                    const isActive =
                      active.workspace?.id === wsRef.id &&
                      active.workspace?.hostId === wsRef.hostId;
                    return (
                      <AlmaWorkspaceRow
                        key={`${wsRef.hostId}:${wsRef.id}`}
                        wsRef={wsRef}
                        isActive={isActive}
                        section={key}
                        nowMs={nowMs}
                        showProjectTag={selectedProjectKey === null && !layout.compact}
                        theme={theme}
                        t={t}
                        onOpen={handleOpenWorkspace}
                        onArchive={handleArchiveWorkspace}
                      />
                    );
                  })}

                  {hiddenCount > 0 || (isExpandedLimit && items.length > defaultLimit) ? (
                    <Pressable
                      onPress={() =>
                        setExpandedLimits((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                      style={({ pressed }) => ({
                        alignSelf: "center",
                        paddingHorizontal: 10,
                        paddingVertical: 3,
                        opacity: pressed ? 0.65 : 0.78,
                      })}
                    >
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                        {isExpandedLimit
                          ? t("alma_showLessRows")
                          : `${hiddenCount} ${t("alma_moreRowsSuffix")}`}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
