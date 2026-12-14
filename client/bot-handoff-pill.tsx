import {
  getPaseoClient,
  type PluginChatFooterItemProps,
  type PluginComposerPillItemProps,
  useTranslation,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { messages } from "./translations";

interface PersonalBotHandoffBridge {
  readonly botHostId: string;
  readonly botName?: string;
  isManaged(hostId: string, agentId: string): boolean;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
  syncOwnership?(input: {
    hostId: string;
    agentId: string;
    status?: string;
    latestUserMessage?: string;
  }): Promise<boolean>;
  handOff(input: {
    hostId: string;
    hostLabel?: string;
    workspaceId?: string;
    workspaceName?: string;
    agentId: string;
    taskTitle?: string;
    provider?: string;
  }): Promise<{
    ok: boolean;
    managed?: boolean;
    mode?: "watching_live" | "synced_idle";
    error?: string;
  }>;
  release(
    hostId: string,
    agentId: string,
  ): Promise<{ ok: boolean; managed?: boolean; error?: string }>;
}

const HANDOFF_BRIDGE_GLOBAL_KEY = "__paseoPersonalBotHandoffBridge";
const HANDOFF_BRIDGE_EVENT = "paseo-personal-bot:handoff-bridge-changed";
/** Min spacing of periodic ownership re-syncs while a managed agent keeps running. */
const OWNERSHIP_RESYNC_MS = 1_500;
/** Min spacing of bridge.refresh() calls triggered by agent activity upserts. */
const BRIDGE_REFRESH_MIN_MS = 1_000;

const BUTTERFLY_ICON = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 700" fill="none"><path fill="currentColor" d="M291.495 91.399C333.897 104.892 379.155 135.075 416.229 173.191C453.389 211.394 484.429 259.725 495.708 311.251C497.555 319.693 498.865 328.216 499.586 336.776C509.755 326.554 519.867 317.815 529.89 311.547C540.647 304.821 553.808 299.297 568.641 299.785C584.29 300.299 597.395 307.326 607.747 317.632C632.173 341.947 629.612 372.898 619.872 397.936C610.185 422.833 591.557 447.826 572.732 469.124C553.591 490.78 532.713 510.308 516.779 524.318C508.775 531.355 501.936 537.073 497.07 541.052C494.635 543.043 492.689 544.603 491.334 545.679C490.657 546.217 490.126 546.635 489.756 546.926C489.571 547.071 489.425 547.184 489.321 547.265C489.269 547.305 489.227 547.338 489.196 547.362C489.181 547.374 489.168 547.385 489.157 547.393C489.153 547.397 489.147 547.401 489.144 547.403C489.134 547.4 488.837 547.06 473.001 528.499L489.135 547.411C478.157 555.911 462.033 554.334 453.122 543.89C444.213 533.448 445.887 518.094 456.861 509.592C456.863 509.591 456.865 509.588 456.869 509.586C456.88 509.577 456.902 509.561 456.933 509.536C456.997 509.487 457.101 509.404 457.245 509.292C457.533 509.066 457.979 508.715 458.569 508.247C459.749 507.31 461.506 505.901 463.742 504.073C468.216 500.414 474.589 495.088 482.073 488.508C497.114 475.284 516.315 457.282 533.578 437.75C551.157 417.862 565.26 398.01 571.859 381.048C578.403 364.227 575.681 356.302 570.724 351.367C568.928 349.579 567.744 348.902 567.267 348.676C566.888 348.496 566.811 348.52 566.804 348.52C566.605 348.513 563.971 348.537 557.953 352.3C545.161 360.299 528.815 377.492 506.807 403.867C494.927 418.106 481.871 434.435 467.547 451.957C463.709 457.28 459.503 462.538 454.91 467.717L454.702 467.549C420.808 508.347 380.37 553.856 332.335 593.848C301.853 619.226 262.656 622.597 228.642 614.743C194.834 606.936 162.658 587.448 142.217 561.686C108.054 518.631 100.57 469.801 108.223 427.836C115.56 387.606 137.391 351.005 166.502 331.557C161.248 315.813 156.813 299.49 153.519 283.013C142.593 228.368 143.239 167.031 174.28 119.619C186.922 100.31 205.846 89.1535 227.387 85.2773C248.1 81.5504 270.278 84.648 291.495 91.399ZM378.642 206.356C345.773 172.563 307.463 147.917 275.208 137.654C259.096 132.527 246.171 131.514 236.828 133.195C228.314 134.727 222.227 138.497 217.721 145.38C196.712 177.468 193.858 224.004 203.82 273.827C206.532 287.394 210.127 300.834 214.345 313.817C236.45 310.276 260.156 311.463 281.22 317.11C319.621 327.403 357.501 355.419 357.501 405.654C357.501 435.255 339.111 465.136 307.278 473.815C273.211 483.103 238.854 464.822 213.105 427.541C203.716 413.947 194.443 397.766 185.947 379.89C174.028 392.223 163.08 411.953 158.673 436.118C153.128 466.518 158.514 501.286 183.085 532.253C195.993 548.522 217.742 562.031 240.771 567.349C263.594 572.619 284.147 569.24 298.664 557.154C349.383 514.927 390.709 466.547 426.366 422.952C448.879 390.86 453.195 356.06 445.578 321.265C436.703 280.718 411.425 240.06 378.642 206.356ZM306.296 405.722C306.296 384.769 292.223 370.736 267.284 364.051C256.012 361.03 244.156 360.087 233.095 360.771C240.361 375.935 248.168 389.513 255.897 400.704C275.647 429.298 289.989 427.822 293.247 426.934C298.737 425.437 306.296 418.161 306.296 405.722Z"/></svg>`,
} as const;

function readBridge(): PersonalBotHandoffBridge | null {
  const g = globalThis as Record<string, unknown>;
  const candidate = g[HANDOFF_BRIDGE_GLOBAL_KEY];
  return candidate && typeof candidate === "object"
    ? (candidate as PersonalBotHandoffBridge)
    : null;
}

/**
 * Mirrors Vesper's "Hand off to Vesper / Vesper-managed" composer pill onto remote hosts
 * (where paseo-personal-bot is intentionally NOT installed so there is only one Commander).
 * Subscribes live to the remote agent so direct user messages flip the pill in ~100ms.
 */
export function RemoteBotHandoffPill({
  host,
  workspaceId,
  agentId,
}: PluginComposerPillItemProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const [bridge, setBridge] = useState<PersonalBotHandoffBridge | null>(() => readBridge());
  const [botHostId, setBotHostId] = useState<string>(() => readBridge()?.botHostId ?? "");
  const [managed, setManaged] = useState(false);
  const [botName, setBotName] = useState("Vesper");
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState<{ title?: string; provider?: string }>({});
  const lastUpdatedAtRef = useRef<string | null>(null);
  const lastUserMessageAtRef = useRef<string | null>(null);

  useEffect(() => {
    const syncBridge = () => {
      const next = readBridge();
      setBridge(next);
      setBotHostId(next?.botHostId ?? "");
    };
    syncBridge();
    const g = globalThis as {
      addEventListener?: (type: string, fn: () => void) => void;
      removeEventListener?: (type: string, fn: () => void) => void;
    };
    g.addEventListener?.(HANDOFF_BRIDGE_EVENT, syncBridge);
    const fallbackTimer = setInterval(syncBridge, 5_000);
    return () => {
      g.removeEventListener?.(HANDOFF_BRIDGE_EVENT, syncBridge);
      clearInterval(fallbackTimer);
    };
  }, []);

  // Subscribe unconditionally whenever the bridge exists so late-resolving botHostId
  // after a paseo-personal-bot reload immediately flips the pill visible instead of deadlocking.
  useEffect(() => {
    if (!bridge) return;
    const sync = () => {
      if (bridge.botHostId) setBotHostId(bridge.botHostId);
      setManaged(bridge.isManaged(host.id, agentId));
      if (bridge.botName) setBotName(bridge.botName);
    };
    sync();
    return bridge.subscribe(sync);
  }, [agentId, bridge, host.id]);

  const isRemoteForBot = Boolean(bridge && botHostId && host.id !== botHostId);

  // Real-time remote timeline + agent subscription: instantly detect when the user sends
  // a direct message in this remote tab and reconcile ownership with Vesper with ~0ms lag.
  useEffect(() => {
    if (!isRemoteForBot || !bridge) return;
    let cancelled = false;
    let unsubAgent: (() => void) | null = null;
    let unsubTimeline: (() => void) | null = null;
    let bridgeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const api = getPaseoClient(host.id);
      const handle = api.agents.ref(agentId);
      const inspectLatestUser = async (): Promise<string | undefined> => {
        try {
          const tail = await handle.timeline.refetch({ direction: "tail", limit: 4 });
          const lastUser = [...(tail?.entries ?? [])]
            .reverse()
            .find(
              (e) =>
                e.item.type === "user_message" &&
                "text" in e.item &&
                typeof e.item.text === "string" &&
                e.item.text.trim(),
            );
          return lastUser && "text" in lastUser.item && typeof lastUser.item.text === "string"
            ? lastUser.item.text.trim()
            : undefined;
        } catch {
          return undefined;
        }
      };

      void handle
        .refresh()
        .then((res) => {
          if (cancelled || !res?.agent) return;
          lastUpdatedAtRef.current = res.agent.updatedAt ?? null;
          lastUserMessageAtRef.current = res.agent.lastUserMessageAt ?? null;
          setMeta({
            title: res.agent.title ?? undefined,
            provider: res.agent.model
              ? `${res.agent.provider}/${res.agent.model}`
              : res.agent.provider ?? undefined,
          });
        })
        .catch(() => undefined);

      unsubTimeline = handle.timeline.subscribe((ev) => {
        if (cancelled) return;
        const inner = ev.event;
        if (
          inner.type === "timeline" &&
          inner.item.type === "user_message" &&
          "text" in inner.item &&
          typeof inner.item.text === "string"
        ) {
          if (bridge.isManaged(host.id, agentId) && bridge.syncOwnership) {
            void bridge.syncOwnership({
              hostId: host.id,
              agentId,
              status: "running",
              latestUserMessage: inner.item.text.trim(),
            });
          }
        }
      });

      // Agent upserts arrive on every activity tick while a long turn streams. Coalesce the
      // follow-up RPCs so a running agent never issues one timeline refetch / bridge refresh per tick:
      // - ownership sync runs immediately on run-start or a new user message, otherwise at most every
      //   OWNERSHIP_RESYNC_MS, with a single in-flight request plus one trailing rerun;
      // - bridge.refresh() is leading + trailing throttled to BRIDGE_REFRESH_MIN_MS.
      let wasRunning = false;
      let ownershipInFlight = false;
      let ownershipQueuedStatus: string | null = null;
      let lastOwnershipAt = 0;
      const runOwnershipSync = (status: string) => {
        if (ownershipInFlight) {
          ownershipQueuedStatus = status;
          return;
        }
        ownershipInFlight = true;
        lastOwnershipAt = Date.now();
        void inspectLatestUser()
          .then((latestUserMessage) => {
            if (cancelled) return;
            return bridge.syncOwnership?.({
              hostId: host.id,
              agentId,
              status,
              latestUserMessage,
            });
          })
          .catch(() => undefined)
          .finally(() => {
            ownershipInFlight = false;
            const queued = ownershipQueuedStatus;
            ownershipQueuedStatus = null;
            if (!cancelled && queued) runOwnershipSync(queued);
          });
      };

      let lastBridgeRefreshAt = 0;
      const fireBridgeRefresh = () => {
        lastBridgeRefreshAt = Date.now();
        void bridge.refresh().catch(() => undefined);
      };
      const scheduleBridgeRefresh = () => {
        if (bridgeRefreshTimer !== null) return;
        const wait = lastBridgeRefreshAt + BRIDGE_REFRESH_MIN_MS - Date.now();
        if (wait <= 0) {
          fireBridgeRefresh();
          return;
        }
        bridgeRefreshTimer = setTimeout(() => {
          bridgeRefreshTimer = null;
          if (!cancelled) fireBridgeRefresh();
        }, wait);
      };

      unsubAgent = api.agents.subscribe((update) => {
        if (cancelled) return;
        if (update.kind !== "upsert" || update.agent?.id !== agentId) return;
        const a = update.agent;
        setMeta((prev) => {
          const title = a.title ?? prev.title;
          const provider = a.model ? `${a.provider}/${a.model}` : a.provider ?? prev.provider;
          return title === prev.title && provider === prev.provider ? prev : { title, provider };
        });

        const prevUpdatedAt = lastUpdatedAtRef.current;
        const nextUpdatedAt = a.updatedAt ?? null;
        lastUpdatedAtRef.current = nextUpdatedAt;

        const prevUserAt = lastUserMessageAtRef.current;
        const nextUserAt = a.lastUserMessageAt ?? null;
        lastUserMessageAtRef.current = nextUserAt;

        const isRunningNow = a.status === "running" || a.status === "initializing";
        const enteredRunning = isRunningNow && !wasRunning;
        wasRunning = isRunningNow;
        const userMessageAdvanced = Boolean(nextUserAt && nextUserAt !== prevUserAt);
        if (
          (isRunningNow || userMessageAdvanced) &&
          bridge.isManaged(host.id, agentId) &&
          bridge.syncOwnership
        ) {
          if (
            userMessageAdvanced ||
            enteredRunning ||
            Date.now() - lastOwnershipAt >= OWNERSHIP_RESYNC_MS
          ) {
            runOwnershipSync(isRunningNow ? a.status : "running");
          }
        } else if (nextUpdatedAt && nextUpdatedAt !== prevUpdatedAt) {
          scheduleBridgeRefresh();
        }
      });
    } catch {
      // Best-effort
    }
    return () => {
      cancelled = true;
      if (bridgeRefreshTimer !== null) {
        clearTimeout(bridgeRefreshTimer);
        bridgeRefreshTimer = null;
      }
      try {
        unsubTimeline?.();
      } catch {
        // ignore
      }
      try {
        unsubAgent?.();
      } catch {
        // ignore
      }
    };
  }, [agentId, bridge, host.id, isRemoteForBot]);

  const handlePress = useCallback(async () => {
    if (!bridge || !isRemoteForBot || busy) return;
    setBusy(true);
    try {
      if (managed) {
        const res = await bridge.release(host.id, agentId);
        if (res.ok) {
          setManaged(false);
          toast.show(t("botHandoff_releasedToast"));
        } else {
          toast.show(res.error || t("botHandoff_failedToast"));
        }
      } else {
        const res = await bridge.handOff({
          hostId: host.id,
          hostLabel: host.label,
          workspaceId,
          agentId,
          taskTitle: meta.title,
          provider: meta.provider,
        });
        if (res.ok) {
          setManaged(true);
          toast.show(
            (res.mode === "watching_live"
              ? t("botHandoff_watchingToast")
              : t("botHandoff_syncedToast")
            ).replace("Vesper", botName),
          );
        } else {
          toast.show(res.error || t("botHandoff_failedToast"));
        }
      }
    } finally {
      setBusy(false);
    }
  }, [agentId, botName, bridge, busy, host.id, host.label, isRemoteForBot, managed, meta.provider, meta.title, t, toast, workspaceId]);

  if (!isRemoteForBot) return null;

  const unmanagedLabel = t("botHandoff_unmanaged").replace("Vesper", botName);
  const managedLabel = t("botHandoff_managed").replace("Vesper", botName);

  return (
    <ComposerPill
      icon={managed ? "Check" : BUTTERFLY_ICON}
      label={busy ? t("botHandoff_busy") : managed ? managedLabel : unmanagedLabel}
      title={managed ? managedLabel : unmanagedLabel}
      disabled={busy}
      onPress={handlePress}
    />
  );
}

function isDarkHex(hex: string | undefined): boolean {
  if (!hex || !hex.startsWith("#")) return true;
  const raw = hex.slice(1);
  const full =
    raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw.slice(0, 6);
  if (full.length !== 6) return true;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return true;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55;
}

/**
 * Mirrors Vesper's managed-session chat footer strip (Paseo 0.21+ `addChatFooterItem`) onto
 * remote hosts so managed remote sessions show an unobtrusive frosted status bar with a
 * one-click Take Over action. Renders null whenever the session is not managed by Vesper.
 */
export function RemoteBotHandoffFooter({
  host,
  agentId,
  theme,
}: PluginChatFooterItemProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const [bridge, setBridge] = useState<PersonalBotHandoffBridge | null>(() => readBridge());
  const [botHostId, setBotHostId] = useState<string>(() => readBridge()?.botHostId ?? "");
  const [managed, setManaged] = useState(false);
  const [botName, setBotName] = useState("Vesper");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const syncBridge = () => {
      const next = readBridge();
      setBridge(next);
      setBotHostId(next?.botHostId ?? "");
    };
    syncBridge();
    const g = globalThis as {
      addEventListener?: (type: string, fn: () => void) => void;
      removeEventListener?: (type: string, fn: () => void) => void;
    };
    g.addEventListener?.(HANDOFF_BRIDGE_EVENT, syncBridge);
    const fallbackTimer = setInterval(syncBridge, 5_000);
    return () => {
      g.removeEventListener?.(HANDOFF_BRIDGE_EVENT, syncBridge);
      clearInterval(fallbackTimer);
    };
  }, []);

  useEffect(() => {
    if (!bridge) return;
    const sync = () => {
      if (bridge.botHostId) setBotHostId(bridge.botHostId);
      setManaged(bridge.isManaged(host.id, agentId));
      if (bridge.botName) setBotName(bridge.botName);
    };
    sync();
    return bridge.subscribe(sync);
  }, [agentId, bridge, host.id]);

  const isRemoteForBot = Boolean(bridge && botHostId && host.id !== botHostId);

  const handleRelease = useCallback(async () => {
    if (!bridge || !isRemoteForBot || busy) return;
    setBusy(true);
    try {
      const res = await bridge.release(host.id, agentId);
      if (res.ok) {
        setManaged(false);
        toast.show(t("botHandoff_releasedToast"));
      } else {
        toast.show(res.error || t("botHandoff_failedToast"));
      }
    } finally {
      setBusy(false);
    }
  }, [agentId, bridge, busy, host.id, isRemoteForBot, t, toast]);

  if (!isRemoteForBot || !managed) return null;

  const dark = isDarkHex(theme.colors.surface0);
  const baseFont = theme.fontSize?.sm ?? 12;
  const webGlass =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(20px) saturate(160%)",
          WebkitBackdropFilter: "blur(20px) saturate(160%)",
          boxShadow: dark
            ? "inset 0 0.5px 0 rgba(255, 255, 255, 0.08)"
            : "inset 0 0.5px 0 rgba(255, 255, 255, 0.85)",
        } as Record<string, unknown>)
      : null;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        marginHorizontal: 12,
        marginTop: 4,
        marginBottom: 6,
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: dark ? "rgba(255, 255, 255, 0.09)" : "rgba(15, 23, 42, 0.09)",
        backgroundColor: dark ? "rgba(24, 27, 36, 0.52)" : "rgba(255, 255, 255, 0.78)",
        ...(webGlass ?? {}),
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, minWidth: 0 }}>
        <Icon name="Sparkles" size={13} color={theme.colors.accent} />
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.foregroundMuted,
            fontSize: Math.min(13, Math.max(11, baseFont)),
            fontWeight: "500",
          }}
        >
          {t("botHandoff_footerManaged").replace("Vesper", botName)}
        </Text>
      </View>

      <Pressable
        disabled={busy}
        onPress={() => {
          void handleRelease();
        }}
        hitSlop={4}
        style={({ pressed }) => ({
          paddingHorizontal: 8,
          paddingVertical: 3.5,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: dark ? "rgba(255, 255, 255, 0.1)" : "rgba(15, 23, 42, 0.1)",
          backgroundColor: pressed
            ? theme.colors.surface2
            : dark
              ? "rgba(255, 255, 255, 0.05)"
              : "rgba(15, 23, 42, 0.04)",
          opacity: busy ? 0.55 : 1,
        })}
      >
        <Text
          style={{
            color: theme.colors.foreground,
            fontSize: Math.min(12, Math.max(10.5, baseFont - 0.5)),
            fontWeight: "500",
          }}
        >
          {busy ? t("botHandoff_busy") : t("botHandoff_footerTakeOver")}
        </Text>
      </Pressable>
    </View>
  );
}
