import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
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
import { Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import { normalizeHarnessProvider } from "./sidebar-harness-icons";
import { messages } from "./translations";
import { syncPrismWebTheme } from "./web";

type TranslateFn = (key: keyof typeof messages.resources.en) => string;
type SidebarTheme = PluginSidebarViewProps["theme"];

type SectionKey = "needs_you" | "working" | "today" | "earlier";

const DEFAULT_VISIBLE_PROJECTS = 5; // + "All" = 6 cards (3 tidy rows of 2)
const DEFAULT_TODAY_LIMIT = 14;
const DEFAULT_EARLIER_LIMIT = 10;

const HARNESS_TINTS_DARK: Record<string, string> = {
  claude: "#DE7356",
  codex: "#D8DEE9",
  pi: "#9B9EFF",
  opencode: "#7CC4FA",
  antigravity: "#B096FF",
  kiro: "#A78BFA",
  minimax: "#F472B6",
  omp: "#2DD4BF",
  gemini: "#60A5FA",
  cursor: "#E2E8F0",
};

const HARNESS_TINTS_LIGHT: Record<string, string> = {
  claude: "#C85A38",
  codex: "#1F2937",
  pi: "#4F46E5",
  opencode: "#2563EB",
  antigravity: "#6D28D9",
  kiro: "#6D28D9",
  minimax: "#DB2777",
  omp: "#0F766E",
  gemini: "#2563EB",
  cursor: "#1E293B",
};

const PROJECT_BADGE_TINTS_DARK = [
  "#7BA6FF",
  "#A992FF",
  "#5ED3C4",
  "#F0A07C",
  "#F28AB2",
  "#7CC4FA",
];

const PROJECT_BADGE_TINTS_LIGHT = [
  "#2563EB",
  "#6D28D9",
  "#0F766E",
  "#C25934",
  "#BE185D",
  "#0369A1",
];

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

function isDarkSurface(color: string): boolean {
  const rgb = parseHexRgb(color);
  if (!rgb) return true;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 < 0.5;
}

function withAlpha(color: string, alpha: number): string {
  const rgb = parseHexRgb(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function projectEmblemTint(name: string, dark: boolean): string {
  const palette = dark ? PROJECT_BADGE_TINTS_DARK : PROJECT_BADGE_TINTS_LIGHT;
  return palette[hashString(name.toLowerCase()) % palette.length]!;
}

function harnessIconColor(provider: string, dark: boolean, fallback: string): string {
  const key = normalizeHarnessProvider(provider);
  const table = dark ? HARNESS_TINTS_DARK : HARNESS_TINTS_LIGHT;
  return table[key] ?? fallback;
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

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Orders agents by workspace first (stable group order), then most recently updated first.
 * Keeping the group order independent of updatedAt means concurrent streaming agents in
 * different workspaces don't reshuffle the grouped projection on every activity tick.
 */
function compareAgentsByWorkspaceThenRecency(a: PluginAgentSnapshot, b: PluginAgentSnapshot): number {
  return (
    compareStrings(a.hostId, b.hostId) ||
    compareStrings(a.workspaceId, b.workspaceId) ||
    compareStrings(b.updatedAt, a.updatedAt)
  );
}

function agentWorkspaceKey(a: PluginAgentSnapshot): string {
  return `${a.hostId}:${a.workspaceId}`;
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
  // Only workspaces genuinely blocked on user approval/input or errored belong in "Needs you".
  // Unread finished workspaces (indicator === "attention") stay in Today / Earlier with a quiet unread dot.
  if (ws.indicator === "needs_input" || ws.indicator === "failed") {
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

/**
 * Smooth GPU-composited rotating orbital ring for live running workspaces:
 * - Web: pure CSS keyframes on compositor thread (0 JS timers)
 * - iOS/Android: Animated.loop with useNativeDriver: true
 */
const LiveOrbitSpinner = memo(function LiveOrbitSpinner({
  color,
  size = 11.5,
}: {
  color: string;
  size?: number;
}) {
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === "web") return;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 920,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  const ringStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 1.6,
    borderColor: withAlpha(color, 0.22),
    borderTopColor: color,
    borderRightColor: withAlpha(color, 0.62),
  };

  if (Platform.OS === "web") {
    return <View testID="op-alma-spinner" style={ringStyle} />;
  }

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  return (
    <Animated.View
      style={[
        ringStyle,
        {
          transform: [{ rotate }],
        },
      ]}
    />
  );
});

/**
 * Breathing radar-pulse status orb for active section headers, project cards,
 * and attention alerts (smooth GPU transform + opacity, zero harsh blinking).
 */
const LiveRadarDot = memo(function LiveRadarDot({
  color,
  size = 5.5,
}: {
  color: string;
  size?: number;
}) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === "web") return;
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1850,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const boxSize = size + 5;

  return (
    <View
      style={{
        width: boxSize,
        height: boxSize,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {Platform.OS === "web" ? (
        <View
          testID="op-alma-radar-ring"
          style={{
            position: "absolute",
            width: size,
            height: size,
            borderRadius: 999,
            backgroundColor: withAlpha(color, 0.55),
          }}
        />
      ) : (
        <Animated.View
          style={{
            position: "absolute",
            width: size,
            height: size,
            borderRadius: 999,
            backgroundColor: withAlpha(color, 0.55),
            transform: [
              {
                scale: pulse.interpolate({
                  inputRange: [0, 0.8, 1],
                  outputRange: [0.95, 2.35, 2.35],
                }),
              },
            ],
            opacity: pulse.interpolate({
              inputRange: [0, 0.8, 1],
              outputRange: [0.7, 0, 0],
            }),
          }}
        />
      )}
      <View
        style={{
          width: size,
          height: size,
          borderRadius: 999,
          backgroundColor: color,
        }}
      />
    </View>
  );
});

const AgentLeadingIcon = memo(function AgentLeadingIcon({
  agentRef,
  dark,
  vivid,
  fallbackColor,
  size,
}: {
  agentRef: AgentRef;
  dark: boolean;
  vivid: boolean;
  fallbackColor: string;
  size: number;
}) {
  const agent = useAgent(agentRef);
  if (!agent?.provider) {
    return <Icon name="Terminal" size={size - 1} color={fallbackColor} />;
  }
  const providerKey = agent.provider.split("/")[0] || agent.provider;
  const iconColor = vivid ? harnessIconColor(providerKey, dark, fallbackColor) : fallbackColor;
  return (
    <ProviderIcon
      provider={providerKey}
      hostId={agent.hostId}
      size={size}
      color={iconColor}
    />
  );
});

const ProjectFilterCard = memo(function ProjectFilterCard({
  group,
  selected,
  runningCount,
  needsCount,
  hostLabel,
  dark,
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
  dark: boolean;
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
  const emblemTint = projectEmblemTint(displayName, dark);

  const webHoverProps =
    Platform.OS === "web"
      ? ({
          onPointerEnter: () => setHovered(true),
          onPointerLeave: () => setHovered(false),
        } as Record<string, unknown>)
      : {};

  return (
    <View
      {...webHoverProps}
      style={{
        flexBasis: "47%",
        flexGrow: 1,
        maxWidth: "50%",
        minWidth: 0,
      }}
    >
    <Pressable
      testID={selected ? "op-alma-card-selected" : undefined}
      onPress={() => onSelect(group.key)}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        borderRadius: 8,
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
        paddingHorizontal: 7.5,
        paddingVertical: 5,
        gap: 2.5,
      })}
    >
      <View
        style={{
          position: "relative",
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          height: 16,
          minWidth: 0,
        }}
      >
        <Icon
          name={iconName}
          size={11.5}
          color={selected ? theme.colors.accent : emblemTint}
        />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.foreground,
            fontSize: 11.5,
            fontWeight: "600",
            paddingRight: (selected || hovered) && sampleWs ? 18 : 0,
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
              position: "absolute",
              right: 0,
              top: 0.5,
              width: 15,
              height: 15,
              borderRadius: 4,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed
                ? withAlpha(theme.colors.accent, 0.24)
                : withAlpha(theme.colors.foreground, 0.12),
            })}
          >
            <Icon name="Plus" size={10} color={theme.colors.foreground} />
          </Pressable>
        ) : null}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
          height: 15,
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
          {hostLabel
            ? `${group.items.length} · ${hostLabel}`
            : `${group.items.length} ${t("alma_wsUnit")}`}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          {needsCount > 0 ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 2,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 999,
                backgroundColor: withAlpha(theme.colors.statusWarning, dark ? 0.16 : 0.12),
              }}
            >
              <LiveRadarDot color={theme.colors.statusWarning} size={4.5} />
              <Text
                style={{
                  color: theme.colors.statusWarning,
                  fontSize: 10,
                  fontWeight: "600",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {needsCount}
              </Text>
            </View>
          ) : null}
          {runningCount > 0 ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 2,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 999,
                backgroundColor: withAlpha(theme.colors.accent, dark ? 0.16 : 0.12),
              }}
            >
              <LiveRadarDot color={theme.colors.accent} size={4.5} />
              <Text
                style={{
                  color: theme.colors.accent,
                  fontSize: 10,
                  fontWeight: "600",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {runningCount}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
    </View>
  );
});

const AlmaWorkspaceRow = memo(function AlmaWorkspaceRow({
  wsRef,
  primaryAgentRef,
  isActive,
  section,
  nowMs,
  dark,
  theme,
  t,
  onOpen,
  onArchive,
}: {
  wsRef: WorkspaceRef;
  /** Most recently updated non-background agent in this workspace (resolved once by the parent). */
  primaryAgentRef: AgentRef | null;
  isActive: boolean;
  section: SectionKey;
  nowMs: number;
  dark: boolean;
  theme: SidebarTheme;
  t: TranslateFn;
  onOpen: (ref: WorkspaceRef) => void;
  onArchive: (ref: WorkspaceRef, label: string) => void;
}) {
  const ws = useWorkspace(wsRef);
  const [hovered, setHovered] = useState(false);
  const [archiveHovered, setArchiveHovered] = useState(false);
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
  const tsMs = workspaceActivityMs(ws);
  const relTime = formatCompactTime(tsMs, nowMs);

  const isRunningRow = ws.indicator === "running";
  const isNeedsRow = ws.indicator === "needs_input" || ws.indicator === "failed";
  const isUnreadFinished = ws.indicator === "attention";

  const alertColor =
    ws.indicator === "failed" ? theme.colors.statusDanger : theme.colors.statusWarning;

  const statusText =
    ws.indicator === "failed"
      ? t("alma_statusFailed")
      : ws.indicator === "needs_input"
        ? t("alma_statusNeedsInput")
        : null;

  const showArchiveAction = Platform.OS === "web" && (hovered || confirmArchive);

  // Track hover on a plain wrapper View via DOM pointerenter/pointerleave instead of
  // Pressable.onHoverIn/onHoverOut. In react-native-web, Pressable uses contain:true
  // (react-gui:hover:lock) which fires onHoverOut on the outer row the moment the cursor
  // enters a nested Pressable (such as the Archive button), causing the button to vanish!
  const webHoverProps =
    Platform.OS === "web"
      ? ({
          onPointerEnter: () => setHovered(true),
          onPointerLeave: () => setHovered(false),
        } as Record<string, unknown>)
      : {};

  return (
    <View {...webHoverProps}>
    <Pressable
      testID={isActive ? "op-alma-row-active" : undefined}
      onPress={() => onOpen(ws.ref)}
      style={({ pressed }) => ({
        position: "relative",
        flexDirection: "row",
        alignItems: "center",
        gap: 7.5,
        minHeight: 30,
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
          testID="op-alma-active-bar"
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
          width: 16,
          height: 16,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          opacity: section === "earlier" && !isActive ? 0.78 : 0.96,
        }}
      >
        {primaryAgentRef ? (
          <AgentLeadingIcon
            agentRef={primaryAgentRef}
            dark={dark}
            vivid={isRunningRow || isNeedsRow || isActive}
            fallbackColor={theme.colors.foregroundMuted}
            size={14}
          />
        ) : (
          <Icon
            name={ws.projectKind === "git" ? "GitBranch" : "Folder"}
            size={13}
            color={
              isRunningRow || isNeedsRow || isActive
                ? projectEmblemTint(ws.projectDisplayName || title, dark)
                : theme.colors.foregroundMuted
            }
          />
        )}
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
              ? withAlpha(theme.colors.foreground, 0.82)
              : theme.colors.foreground,
          fontSize: 12.5,
          fontWeight: isActive || isRunningRow ? "500" : "400",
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
          onHoverIn={() => setArchiveHovered(true)}
          onHoverOut={() => setArchiveHovered(false)}
          hitSlop={4}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            paddingHorizontal: confirmArchive ? 5 : 4,
            paddingVertical: 3,
            borderRadius: 5,
            backgroundColor: confirmArchive
              ? withAlpha(theme.colors.statusDanger, archiveHovered ? 0.24 : 0.16)
              : pressed
                ? withAlpha(theme.colors.foreground, 0.14)
                : archiveHovered
                  ? withAlpha(theme.colors.foreground, 0.1)
                  : "transparent",
          })}
        >
          <Icon
            name="Archive"
            size={12}
            color={
              confirmArchive
                ? theme.colors.statusDanger
                : archiveHovered
                  ? theme.colors.foreground
                  : theme.colors.foregroundMuted
            }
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
      ) : isNeedsRow && statusText ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            paddingHorizontal: 6,
            paddingVertical: 1.5,
            borderRadius: 999,
            backgroundColor: withAlpha(alertColor, dark ? 0.15 : 0.11),
            flexShrink: 0,
          }}
        >
          <LiveRadarDot color={alertColor} size={4.5} />
          <Text
            style={{
              color: alertColor,
              fontSize: 10,
              fontWeight: "600",
            }}
          >
            {statusText}
          </Text>
        </View>
      ) : isRunningRow ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4.5,
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 999,
            backgroundColor: withAlpha(theme.colors.accent, dark ? 0.13 : 0.1),
            flexShrink: 0,
          }}
        >
          <LiveOrbitSpinner color={theme.colors.accent} size={10.5} />
          {relTime ? (
            <Text
              style={{
                color: theme.colors.accent,
                fontSize: 10.5,
                fontWeight: "500",
                fontVariant: ["tabular-nums"],
              }}
            >
              {relTime}
            </Text>
          ) : null}
        </View>
      ) : relTime || isUnreadFinished ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {isUnreadFinished ? (
            <View
              style={{
                width: 5,
                height: 5,
                borderRadius: 999,
                backgroundColor: theme.colors.accent,
              }}
            />
          ) : null}
          {relTime ? (
            <Text
              style={{
                color: isUnreadFinished
                  ? theme.colors.foregroundMuted
                  : withAlpha(theme.colors.foregroundMuted, 0.72),
                fontSize: 10.5,
                fontVariant: ["tabular-nums"],
              }}
            >
              {relTime}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
    </View>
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
  const dark = isDarkSurface(theme.colors.surface0);

  useEffect(() => {
    syncPrismWebTheme();
  }, [theme.colors.surface0, theme.colors.accent, theme.colors.border]);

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
      (ws.indicator === "needs_input" || ws.indicator === "failed"),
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
    if (selectedProjectKey && !head.some((g) => g.key === selectedProjectKey)) {
      const selected = projectGroups.find((g) => g.key === selectedProjectKey);
      if (selected) {
        return [...head.slice(0, DEFAULT_VISIBLE_PROJECTS - 1), selected];
      }
    }
    return head;
  }, [projectGroups, projectsExpanded, selectedProjectKey]);

  const hiddenProjectCount = Math.max(0, projectGroups.length - visibleProjectGroups.length);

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

  // One O(A log A) agent projection for the whole sidebar instead of one per visible row
  // (each row previously filtered + sorted every agent on every store update).
  const agentGroups = useAgents({
    where: (a) => !a.background,
    orderBy: compareAgentsByWorkspaceThenRecency,
    groupBy: agentWorkspaceKey,
  });

  const primaryAgentByWorkspace = useMemo(() => {
    const map = new Map<string, AgentRef>();
    for (const g of agentGroups) {
      const first = g.items[0];
      if (first) map.set(g.key, first);
    }
    return map;
  }, [agentGroups]);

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
            testID={selectedProjectKey === null ? "op-alma-card-selected" : undefined}
            onPress={() => setSelectedProjectKey(null)}
            style={({ pressed }) => ({
              flexBasis: "47%",
              flexGrow: 1,
              maxWidth: "50%",
              minWidth: 0,
              borderRadius: 8,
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
              paddingHorizontal: 7.5,
              paddingVertical: 5,
              gap: 2.5,
            })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 16 }}>
              <Icon name="Layers" size={11.5} color={theme.colors.accent} />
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
                height: 15,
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
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 2,
                      paddingHorizontal: 5,
                      paddingVertical: 1,
                      borderRadius: 999,
                      backgroundColor: withAlpha(theme.colors.statusWarning, dark ? 0.16 : 0.12),
                    }}
                  >
                    <LiveRadarDot color={theme.colors.statusWarning} size={4.5} />
                    <Text
                      style={{
                        color: theme.colors.statusWarning,
                        fontSize: 10,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {totalNeeds}
                    </Text>
                  </View>
                ) : null}
                {totalRunning > 0 ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 2,
                      paddingHorizontal: 5,
                      paddingVertical: 1,
                      borderRadius: 999,
                      backgroundColor: withAlpha(theme.colors.accent, dark ? 0.16 : 0.12),
                    }}
                  >
                    <LiveRadarDot color={theme.colors.accent} size={4.5} />
                    <Text
                      style={{
                        color: theme.colors.accent,
                        fontSize: 10,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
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
                dark={dark}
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
                  {key === "working" ? (
                    <LiveRadarDot color={theme.colors.accent} size={5} />
                  ) : key === "needs_you" ? (
                    <LiveRadarDot color={theme.colors.statusWarning} size={5} />
                  ) : null}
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
                        primaryAgentRef={
                          primaryAgentByWorkspace.get(`${wsRef.hostId}:${wsRef.id}`) ?? null
                        }
                        isActive={isActive}
                        section={key}
                        nowMs={nowMs}
                        dark={dark}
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
