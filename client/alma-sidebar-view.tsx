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
  type PluginSidebarViewController,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, ProviderIcon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import { normalizeHarnessProvider } from "./sidebar-harness-icons";
import { messages } from "./translations";
import { syncPrismWebTheme } from "./web";

type TranslateFn = (key: keyof typeof messages.resources.en) => string;
type SidebarTheme = PluginSidebarViewProps["theme"];

type SectionKey = "needs_you" | "working" | "today" | "earlier";
type AlmaViewMode = "sessions" | "workspaces";

const ALMA_VIEW_MODE_STORAGE_KEY = "op:alma-view-mode";
export const ALMA_SIDEBAR_VIEW_ID = "alma-compact";

let activeSidebarViewController: PluginSidebarViewController | null = null;
const sidebarControllerListeners = new Set<() => void>();

export function setAlmaSidebarViewController(
  controller: PluginSidebarViewController | null,
): void {
  activeSidebarViewController = controller;
  for (const fn of sidebarControllerListeners) fn();
}

export function useAlmaSidebarViewControl(): {
  supported: boolean;
  active: boolean;
  setActive: (next: boolean) => Promise<void>;
} {
  const [controller, setController] = useState<PluginSidebarViewController | null>(
    () => activeSidebarViewController,
  );
  const [, setVersion] = useState(0);

  useEffect(() => {
    const syncController = () => {
      setController(activeSidebarViewController);
      setVersion((v) => v + 1);
    };
    sidebarControllerListeners.add(syncController);
    return () => {
      sidebarControllerListeners.delete(syncController);
    };
  }, []);

  useEffect(() => {
    if (!controller?.subscribe) return;
    const unsub = controller.subscribe(() => setVersion((v) => v + 1));
    return () => {
      void unsub();
    };
  }, [controller]);

  const active = controller ? controller.isActive(ALMA_SIDEBAR_VIEW_ID) : false;
  const setActive = useCallback(async (next: boolean) => {
    const current = activeSidebarViewController;
    if (!current) return;
    if (next) {
      await current.select(ALMA_SIDEBAR_VIEW_ID);
    } else {
      await current.selectDefault();
    }
  }, []);

  return { supported: Boolean(controller), active, setActive };
}

function getAlmaFontScale(theme: SidebarTheme): number {
  const base = theme.fontSize?.base;
  if (typeof base !== "number" || !Number.isFinite(base) || base <= 0) return 1;
  return Math.min(1.22, Math.max(0.88, base / 14));
}

function scaleFont(px: number, scale: number): number {
  return scale === 1 ? px : Math.round(px * scale * 2) / 2;
}

interface MinimalStorage {
  getItem?(key: string): string | null;
  setItem?(key: string, value: string): void;
}

function getWebStorage(): MinimalStorage | null {
  if (Platform.OS !== "web") return null;
  try {
    return ((globalThis as { localStorage?: MinimalStorage }).localStorage ?? null);
  } catch {
    return null;
  }
}

function readStoredViewMode(): AlmaViewMode {
  try {
    const raw = getWebStorage()?.getItem?.(ALMA_VIEW_MODE_STORAGE_KEY);
    if (raw === "workspaces" || raw === "sessions") return raw;
  } catch {
    // ignore storage errors
  }
  return "sessions";
}

function writeStoredViewMode(mode: AlmaViewMode): void {
  try {
    getWebStorage()?.setItem?.(ALMA_VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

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
 * Orders agents by workspace first (stable group order), then newest created first.
 * Avoiding updatedAt here prevents concurrent streaming agents in the same workspace
 * from flickering the workspace row's primary harness icon or reshuffling on every tick.
 */
function compareAgentsByWorkspaceThenRecency(a: PluginAgentSnapshot, b: PluginAgentSnapshot): number {
  return (
    compareStrings(a.hostId, b.hostId) ||
    compareStrings(a.workspaceId, b.workspaceId) ||
    compareStrings(b.createdAt, a.createdAt) ||
    compareStrings(a.id, b.id)
  );
}

function agentWorkspaceKey(a: PluginAgentSnapshot): string {
  return `${a.hostId}:${a.workspaceId}`;
}

/**
 * Hides internal delegated subagents (created via parentAgent / paseo.parent-agent-id) and
 * background helpers, while preserving top-level human sessions and Vesper-dispatched workers
 * (which carry `paseo-personal-bot.dispatched-by` without a parentAgentId).
 */
function isDelegatedSubagent(agent: PluginAgentSnapshot): boolean {
  if (agent.background) return true;
  if (agent.parentAgent) return true;
  if (agent.parentAgentId && agent.parentAgentId.trim().length > 0) return true;
  const labels = agent.labels;
  if (labels) {
    const parentFromLabel =
      labels["paseo.parent-agent-id"] ??
      labels["paseo.parentAgentId"] ??
      labels["parentAgentId"];
    if (typeof parentFromLabel === "string" && parentFromLabel.trim().length > 0) {
      return true;
    }
  }
  return false;
}

function agentActivityMs(agent: PluginAgentSnapshot): number {
  const raw = agent.lastActivityAt || agent.updatedAt || agent.createdAt;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isAgentWorking(agent: PluginAgentSnapshot): boolean {
  return !isAgentNeedsYou(agent) && (isAgentRunning(agent) || isAgentWaiting(agent));
}

function getLatchedAgentOrderMs(
  agent: PluginAgentSnapshot,
  workingAnchors: Map<string, number>,
): number {
  const key = `${agent.hostId}:${agent.id}`;
  if (isAgentWorking(agent)) {
    const latched = workingAnchors.get(key);
    if (latched !== undefined) return latched;
    const seeded = agentActivityMs(agent);
    workingAnchors.set(key, seeded);
    return seeded;
  }
  return agentActivityMs(agent);
}

function compareAgentsWithWorkingLatch(
  a: PluginAgentSnapshot,
  b: PluginAgentSnapshot,
  workingAnchors: Map<string, number>,
): number {
  const diff =
    getLatchedAgentOrderMs(b, workingAnchors) - getLatchedAgentOrderMs(a, workingAnchors);
  if (diff !== 0) return diff;
  return compareStrings(b.createdAt, a.createdAt) || compareStrings(a.id, b.id);
}

function isAgentNeedsYou(agent: PluginAgentSnapshot): boolean {
  return (
    agent.status === "error" ||
    (agent.requiresAttention &&
      (agent.attentionReason === "permission" || agent.attentionReason === "error"))
  );
}

function isAgentRunning(agent: PluginAgentSnapshot): boolean {
  return agent.status === "running" || agent.status === "initializing";
}

function isAgentWaiting(agent: PluginAgentSnapshot): boolean {
  return !isAgentRunning(agent) && !isAgentNeedsYou(agent) && (agent.backgroundWork?.count ?? 0) > 0;
}

function classifyAgentSection(
  agent: PluginAgentSnapshot,
  todayCutoffMs: number,
): SectionKey {
  if (isAgentNeedsYou(agent)) return "needs_you";
  if (isAgentRunning(agent) || isAgentWaiting(agent)) return "working";
  const ts = agentActivityMs(agent);
  if (ts >= todayCutoffMs) return "today";
  return "earlier";
}

const RAW_SLASH_TITLE_RE = /^\/(?:model|compact|clear|status|help|config|cost|doctor|resume|exit)\b/i;

function resolveAgentDisplayTitle(
  agent: PluginAgentSnapshot,
  workspaceLabel: string | null,
): string {
  const rawTitle = (agent.title || "").trim();
  const taskTitle = (agent.labels?.["paseo-personal-bot.task-title"] || "").trim();
  if (rawTitle && !RAW_SLASH_TITLE_RE.test(rawTitle)) {
    return rawTitle;
  }
  if (taskTitle) return taskTitle;
  if (workspaceLabel && workspaceLabel.trim()) return workspaceLabel.trim();
  if (rawTitle) return rawTitle;
  return agent.id.slice(0, 7);
}

function selectWorkspaceTitle(ws: PluginWorkspaceSnapshot): string {
  return (ws.title || ws.name || "").trim();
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
  if (ws.indicator === "running" || ws.indicator === "waiting") {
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
  itemCount,
  unitLabel,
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
  itemCount: number;
  unitLabel: string;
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
  const fontScale = getAlmaFontScale(theme);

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
        {sampleWs ? (
          <ProjectIcon
            project={sampleWs.project}
            size={13}
            displayName={displayName}
          />
        ) : (
          <Icon
            name={iconName}
            size={11.5}
            color={selected ? theme.colors.accent : emblemTint}
          />
        )}
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.foreground,
            fontSize: scaleFont(11.5, fontScale),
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
            ? `${itemCount} · ${hostLabel}`
            : `${itemCount} ${unitLabel}`}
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

const AlmaAgentRow = memo(function AlmaAgentRow({
  agentRef,
  isActive,
  section,
  nowMs,
  dark,
  theme,
  t,
  onOpen,
  onArchive,
}: {
  agentRef: AgentRef;
  isActive: boolean;
  section: SectionKey;
  nowMs: number;
  dark: boolean;
  theme: SidebarTheme;
  t: TranslateFn;
  onOpen: (ref: AgentRef) => void;
  onArchive: (ref: AgentRef, label: string) => void;
}) {
  const agent = useAgent(agentRef);
  const workspaceLabel = useWorkspace(agent?.workspace ?? "", selectWorkspaceTitle);
  const [hovered, setHovered] = useState(false);
  const [archiveHovered, setArchiveHovered] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const title = agent ? resolveAgentDisplayTitle(agent, workspaceLabel) : "";

  const handleArchivePress = useCallback(() => {
    if (!agent) return;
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
    onArchive(agent.ref, title);
  }, [agent, confirmArchive, onArchive, title]);

  if (!agent) return null;

  const tsMs = agentActivityMs(agent);
  const relTime = formatCompactTime(tsMs, nowMs);

  const isFailedRow =
    agent.status === "error" ||
    (agent.requiresAttention && agent.attentionReason === "error");
  const isNeedsInputRow =
    !isFailedRow && agent.requiresAttention && agent.attentionReason === "permission";
  const isNeedsRow = isFailedRow || isNeedsInputRow;
  const isRunningRow = !isNeedsRow && isAgentRunning(agent);
  const isWaitingRow = !isNeedsRow && !isRunningRow && isAgentWaiting(agent);
  const isUnreadFinished =
    !isNeedsRow &&
    !isRunningRow &&
    !isWaitingRow &&
    agent.requiresAttention &&
    agent.attentionReason === "finished";
  const fontScale = getAlmaFontScale(theme);

  const alertColor = isFailedRow ? theme.colors.statusDanger : theme.colors.statusWarning;
  const statusText = isFailedRow
    ? t("alma_statusFailed")
    : isNeedsInputRow
      ? t("alma_statusNeedsInput")
      : null;

  const showArchiveAction = Platform.OS === "web" && (hovered || confirmArchive);

  const providerKey = agent.provider ? agent.provider.split("/")[0] || agent.provider : "";
  const vividIcon = isRunningRow || isWaitingRow || isNeedsRow || isActive;
  const iconColor =
    providerKey && vividIcon
      ? harnessIconColor(providerKey, dark, theme.colors.foregroundMuted)
      : theme.colors.foregroundMuted;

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
        onPress={() => onOpen(agent.ref)}
        accessibilityLabel={workspaceLabel ? `${title} · ${workspaceLabel}` : title}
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
          {providerKey ? (
            <ProviderIcon
              provider={providerKey}
              hostId={agent.hostId}
              size={14}
              color={iconColor}
            />
          ) : (
            <Icon name="Terminal" size={13} color={iconColor} />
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
            fontSize: scaleFont(12.5, fontScale),
            fontWeight: isActive || isRunningRow || isWaitingRow ? "500" : "400",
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
        ) : isWaitingRow ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 3.5,
              paddingHorizontal: 6,
              paddingVertical: 1.5,
              borderRadius: 999,
              backgroundColor: withAlpha(theme.colors.accent, dark ? 0.1 : 0.08),
              flexShrink: 0,
            }}
          >
            <LiveRadarDot color={theme.colors.accent} size={4.5} />
            <Text
              style={{
                color: withAlpha(theme.colors.accent, 0.92),
                fontSize: 10,
                fontWeight: "500",
                fontVariant: ["tabular-nums"],
              }}
            >
              {agent.backgroundWork.count > 1
                ? `${t("alma_statusWaiting")} ${agent.backgroundWork.count}`
                : t("alma_statusWaiting")}
            </Text>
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
  const isWaitingRow = ws.indicator === "waiting";
  const isNeedsRow = ws.indicator === "needs_input" || ws.indicator === "failed";
  const isUnreadFinished = ws.indicator === "attention";
  const fontScale = getAlmaFontScale(theme);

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
            vivid={isRunningRow || isWaitingRow || isNeedsRow || isActive}
            fallbackColor={theme.colors.foregroundMuted}
            size={14}
          />
        ) : (
          <Icon
            name={ws.projectKind === "git" ? "GitBranch" : "Folder"}
            size={13}
            color={
              isRunningRow || isWaitingRow || isNeedsRow || isActive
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
          fontSize: scaleFont(12.5, fontScale),
          fontWeight: isActive || isRunningRow || isWaitingRow ? "500" : "400",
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
      ) : isWaitingRow ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 3.5,
            paddingHorizontal: 6,
            paddingVertical: 1.5,
            borderRadius: 999,
            backgroundColor: withAlpha(theme.colors.accent, dark ? 0.1 : 0.08),
            flexShrink: 0,
          }}
        >
          <LiveRadarDot color={theme.colors.accent} size={4.5} />
          <Text
            style={{
              color: withAlpha(theme.colors.accent, 0.92),
              fontSize: 10,
              fontWeight: "500",
            }}
          >
            {t("alma_statusWaiting")}
          </Text>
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

  const [viewMode, setViewMode] = useState<AlmaViewMode>(readStoredViewMode);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [projectsExpanded, setProjectsExpanded] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<SectionKey, boolean>>>(
    {},
  );
  const [expandedLimits, setExpandedLimits] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const handleChangeViewMode = useCallback((mode: AlmaViewMode) => {
    setViewMode(mode);
    writeStoredViewMode(mode);
  }, []);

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

  const workspaceToProjectKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of projectGroups) {
      for (const wsRef of g.items) {
        map.set(`${wsRef.hostId}:${wsRef.id}`, g.key);
      }
    }
    return map;
  }, [projectGroups]);

  // One O(A log A) agent projection by workspace: powers both primary workspace harness icons
  // (Workspaces mode) and empty-workspace detection (Sessions mode), excluding internal subagents.
  const agentGroups = useAgents({
    where: (a) => !isDelegatedSubagent(a),
    orderBy: compareAgentsByWorkspaceThenRecency,
    groupBy: agentWorkspaceKey,
  });

  const { primaryAgentByWorkspace, workspacesWithVisibleAgents } = useMemo(() => {
    const primary = new Map<string, AgentRef>();
    const occupied = new Set<string>();
    for (const g of agentGroups) {
      occupied.add(g.key);
      const first = g.items[0];
      if (first) primary.set(g.key, first);
    }
    return { primaryAgentByWorkspace: primary, workspacesWithVisibleAgents: occupied };
  }, [agentGroups]);

  const runningWsByProjectGroups = useWorkspaces({
    where: (ws) =>
      viewMode === "workspaces" && !ws.background && !ws.archivingAt && ws.indicator === "running",
    groupBy: (ws) => `${ws.hostId}:${ws.projectId}`,
  });

  const needsWsByProjectGroups = useWorkspaces({
    where: (ws) =>
      viewMode === "workspaces" &&
      !ws.background &&
      !ws.archivingAt &&
      (ws.indicator === "needs_input" || ws.indicator === "failed"),
    groupBy: (ws) => `${ws.hostId}:${ws.projectId}`,
  });

  const agentsByProjectGroups = useAgents({
    where: (a) =>
      viewMode === "sessions" &&
      !isDelegatedSubagent(a) &&
      workspaceToProjectKey.has(agentWorkspaceKey(a)),
    groupBy: (a) => workspaceToProjectKey.get(agentWorkspaceKey(a)) ?? "",
  });

  const runningAgentsByProjectGroups = useAgents({
    where: (a) =>
      viewMode === "sessions" &&
      !isDelegatedSubagent(a) &&
      !isAgentNeedsYou(a) &&
      isAgentRunning(a) &&
      workspaceToProjectKey.has(agentWorkspaceKey(a)),
    groupBy: (a) => workspaceToProjectKey.get(agentWorkspaceKey(a)) ?? "",
  });

  const needsAgentsByProjectGroups = useAgents({
    where: (a) =>
      viewMode === "sessions" &&
      !isDelegatedSubagent(a) &&
      isAgentNeedsYou(a) &&
      workspaceToProjectKey.has(agentWorkspaceKey(a)),
    groupBy: (a) => workspaceToProjectKey.get(agentWorkspaceKey(a)) ?? "",
  });

  const { runningCountMap, totalRunning } = useMemo(() => {
    const source =
      viewMode === "sessions" ? runningAgentsByProjectGroups : runningWsByProjectGroups;
    const map = new Map<string, number>();
    let total = 0;
    for (const g of source) {
      if (!g.key) continue;
      map.set(g.key, g.items.length);
      total += g.items.length;
    }
    return { runningCountMap: map, totalRunning: total };
  }, [runningAgentsByProjectGroups, runningWsByProjectGroups, viewMode]);

  const { needsCountMap, totalNeeds } = useMemo(() => {
    const source = viewMode === "sessions" ? needsAgentsByProjectGroups : needsWsByProjectGroups;
    const map = new Map<string, number>();
    let total = 0;
    for (const g of source) {
      if (!g.key) continue;
      map.set(g.key, g.items.length);
      total += g.items.length;
    }
    return { needsCountMap: map, totalNeeds: total };
  }, [needsAgentsByProjectGroups, needsWsByProjectGroups, viewMode]);

  const { projectItemCountMap, totalItems } = useMemo(() => {
    const map = new Map<string, number>();
    if (viewMode === "workspaces") {
      let total = 0;
      for (const g of projectGroups) {
        map.set(g.key, g.items.length);
        total += g.items.length;
      }
      return { projectItemCountMap: map, totalItems: total };
    }
    const agentCountByProject = new Map<string, number>();
    for (const g of agentsByProjectGroups) {
      if (g.key) agentCountByProject.set(g.key, g.items.length);
    }
    let total = 0;
    for (const g of projectGroups) {
      let emptyWs = 0;
      for (const wsRef of g.items) {
        if (!workspacesWithVisibleAgents.has(`${wsRef.hostId}:${wsRef.id}`)) {
          emptyWs += 1;
        }
      }
      const count = (agentCountByProject.get(g.key) ?? 0) + emptyWs;
      map.set(g.key, count);
      total += count;
    }
    return { projectItemCountMap: map, totalItems: total };
  }, [agentsByProjectGroups, projectGroups, viewMode, workspacesWithVisibleAgents]);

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

  // Freeze each running/waiting agent's sort timestamp while it stays in the Working section
  // so concurrent streaming sessions never leapfrog each other on every token/tool activity tick.
  const workingOrderAnchorsRef = useRef<Map<string, number>>(new Map());

  const agentSectionGroups = useAgents({
    where: (a) => {
      if (viewMode !== "sessions" || isDelegatedSubagent(a)) return false;
      const projectKey = workspaceToProjectKey.get(agentWorkspaceKey(a));
      if (!projectKey) return false;
      if (selectedProjectKey && projectKey !== selectedProjectKey) return false;
      return true;
    },
    orderBy: (a, b) => compareAgentsWithWorkingLatch(a, b, workingOrderAnchorsRef.current),
    groupBy: (a) => {
      const section = classifyAgentSection(a, todayCutoffMs);
      const key = `${a.hostId}:${a.id}`;
      if (section === "working") {
        if (!workingOrderAnchorsRef.current.has(key)) {
          workingOrderAnchorsRef.current.set(key, agentActivityMs(a));
        }
      } else {
        workingOrderAnchorsRef.current.delete(key);
      }
      return section;
    },
  });

  useEffect(() => {
    if (viewMode !== "sessions" || selectedProjectKey) return;
    const activeWorking = new Set<string>();
    const workingGroup = agentSectionGroups.find((g) => g.key === "working");
    if (workingGroup) {
      for (const ref of workingGroup.items) {
        activeWorking.add(`${ref.hostId}:${ref.id}`);
      }
    }
    for (const key of workingOrderAnchorsRef.current.keys()) {
      if (!activeWorking.has(key)) {
        workingOrderAnchorsRef.current.delete(key);
      }
    }
  }, [agentSectionGroups, selectedProjectKey, viewMode]);

  type SectionRowEntry =
    | { kind: "agent"; key: string; ref: AgentRef }
    | { kind: "workspace"; key: string; ref: WorkspaceRef };

  const sectionEntriesMap = useMemo(() => {
    const map = new Map<SectionKey, SectionRowEntry[]>();
    if (viewMode === "workspaces") {
      for (const g of sectionGroups) {
        map.set(
          g.key as SectionKey,
          g.items.map((ref) => ({
            kind: "workspace" as const,
            key: `ws:${ref.hostId}:${ref.id}`,
            ref,
          })),
        );
      }
      return map;
    }

    const wsBySection = new Map<SectionKey, readonly WorkspaceRef[]>();
    for (const g of sectionGroups) {
      wsBySection.set(g.key as SectionKey, g.items);
    }
    const agentsBySection = new Map<SectionKey, readonly AgentRef[]>();
    for (const g of agentSectionGroups) {
      agentsBySection.set(g.key as SectionKey, g.items);
    }

    const allKeys: SectionKey[] = ["needs_you", "working", "today", "earlier"];
    for (const sec of allKeys) {
      const entries: SectionRowEntry[] = [];
      // Empty workspaces (0 visible agents, e.g. just clicked '+' on a project card) stay visible
      // as fallback rows so freshly created workspaces never vanish before their first prompt.
      const wsItems = wsBySection.get(sec);
      if (wsItems) {
        for (const wsRef of wsItems) {
          if (!workspacesWithVisibleAgents.has(`${wsRef.hostId}:${wsRef.id}`)) {
            entries.push({
              kind: "workspace",
              key: `ws:${wsRef.hostId}:${wsRef.id}`,
              ref: wsRef,
            });
          }
        }
      }
      const agItems = agentsBySection.get(sec);
      if (agItems) {
        for (const agRef of agItems) {
          entries.push({
            kind: "agent",
            key: `ag:${agRef.hostId}:${agRef.id}`,
            ref: agRef,
          });
        }
      }
      if (entries.length > 0) {
        map.set(sec, entries);
      }
    }
    return map;
  }, [agentSectionGroups, sectionGroups, viewMode, workspacesWithVisibleAgents]);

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

  const handleOpenAgent = useCallback(
    (ref: AgentRef) => {
      navigation.openAgent(ref);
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

  const handleArchiveAgent = useCallback(
    async (ref: AgentRef, label: string) => {
      try {
        await paseo.agents.ref(ref).archive();
        toast.show(`${t("alma_archivedToast")}: ${label}`, { variant: "info" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("alma_archiveSessionFailed"));
      }
    },
    [paseo, t, toast],
  );

  const itemUnitLabel = viewMode === "sessions" ? t("alma_sessionUnit") : t("alma_wsUnit");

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
            gap: 6,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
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

          {/* Compact Sessions / Workspaces segmented switch */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              padding: 1.5,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
              flexShrink: 0,
            }}
          >
            {(
              [
                { mode: "sessions" as const, label: t("alma_modeSessions") },
                { mode: "workspaces" as const, label: t("alma_modeWorkspaces") },
              ] as const
            ).map(({ mode, label }) => {
              const activeMode = viewMode === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => handleChangeViewMode(mode)}
                  hitSlop={2}
                  style={({ pressed }) => ({
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 4.5,
                    backgroundColor: activeMode
                      ? theme.colors.surface2
                      : pressed
                        ? withAlpha(theme.colors.surface2, 0.5)
                        : "transparent",
                  })}
                >
                  <Text
                    style={{
                      color: activeMode ? theme.colors.foreground : theme.colors.foregroundMuted,
                      fontSize: 10,
                      fontWeight: activeMode ? "600" : "500",
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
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
                {`${totalItems} ${itemUnitLabel}`}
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
                itemCount={projectItemCountMap.get(group.key) ?? 0}
                unitLabel={itemUnitLabel}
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

      {/* Ultra-compact 1-line session / workspace sections */}
      {totalItems === 0 ? (
        <View style={{ paddingVertical: 20, alignItems: "center" }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {viewMode === "sessions" ? t("alma_emptySessions") : t("alma_emptyWorkspaces")}
          </Text>
        </View>
      ) : (
        orderedSections.map(({ key, label, defaultLimit }) => {
          const items = sectionEntriesMap.get(key);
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
                  {visibleItems.map((entry) => {
                    if (entry.kind === "agent") {
                      const isActive =
                        active.agent?.id === entry.ref.id &&
                        active.agent?.hostId === entry.ref.hostId;
                      return (
                        <AlmaAgentRow
                          key={entry.key}
                          agentRef={entry.ref}
                          isActive={isActive}
                          section={key}
                          nowMs={nowMs}
                          dark={dark}
                          theme={theme}
                          t={t}
                          onOpen={handleOpenAgent}
                          onArchive={handleArchiveAgent}
                        />
                      );
                    }
                    const wsRef = entry.ref;
                    const isActive =
                      active.workspace?.id === wsRef.id &&
                      active.workspace?.hostId === wsRef.hostId;
                    return (
                      <AlmaWorkspaceRow
                        key={entry.key}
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
