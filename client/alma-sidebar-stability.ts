import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";

export type SectionKey = "needs_you" | "working" | "today" | "earlier";

export interface MinimalStorage {
  getItem?(key: string): string | null;
  setItem?(key: string, value: string): void;
}

export interface ResolvedAgentState {
  readonly section: SectionKey;
  readonly effectiveActivityMs: number;
  readonly orderMs: number;
  readonly isNeedsYou: boolean;
  readonly isRunning: boolean;
  readonly isWaiting: boolean;
}

export interface ResolvedWorkspaceState {
  readonly section: SectionKey;
  readonly effectiveActivityMs: number;
}

interface AgentStabilityRecord {
  latchedActivityMs: number;
  lastRawActivityMs: number;
  wasEverSettled: boolean;
  wasRunningBeforeInit: boolean;
  lastRequiresAttention: boolean;
  lastAttentionReason: PluginAgentSnapshot["attentionReason"];
  lastStatus: PluginAgentSnapshot["status"];
  lastSnapshot: PluginAgentSnapshot | null;
  lastTodayCutoffMs: number;
  lastResult: ResolvedAgentState | null;
}

interface WorkspaceStabilityRecord {
  latchedActivityMs: number;
  lastRawActivityMs: number;
  lastPromptMs: number;
  lastIndicator: PluginWorkspaceSnapshot["indicator"];
  lastSnapshot: PluginWorkspaceSnapshot | null;
  lastTodayCutoffMs: number;
  lastResult: ResolvedWorkspaceState | null;
}

interface PersistedBumpEntry {
  latchedMs: number;
  observedRawMs: number;
}

interface PersistedStabilityPayload {
  v: 1;
  agents: Record<string, PersistedBumpEntry>;
  workspaces: Record<string, PersistedBumpEntry>;
}

const DEFAULT_STORAGE_KEY = "op:alma-activity-latches:v1";
const MAX_PERSISTED_AGENTS = 200;
const MAX_PERSISTED_WORKSPACES = 100;

export function parseIsoMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function startOfTodayMs(nowMs: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function rawAgentActivityMs(agent: PluginAgentSnapshot): number {
  return parseIsoMs(agent.lastActivityAt || agent.updatedAt || agent.createdAt);
}

export function rawWorkspaceActivityMs(ws: PluginWorkspaceSnapshot): number {
  return parseIsoMs(ws.lastPromptAt || ws.statusEnteredAt || ws.createdAt);
}

export function isAgentNeedsYou(agent: PluginAgentSnapshot): boolean {
  return (
    agent.status === "error" ||
    (agent.requiresAttention &&
      (agent.attentionReason === "permission" || agent.attentionReason === "error"))
  );
}

export function isAgentWaitingStatus(
  agent: PluginAgentSnapshot,
  isNeedsYou: boolean,
  isRunning: boolean,
): boolean {
  return !isNeedsYou && !isRunning && (agent.backgroundWork?.count ?? 0) > 0;
}

function isSettledAgentStatus(status: PluginAgentSnapshot["status"]): boolean {
  return status === "idle" || status === "closed";
}

function isActiveWorkspaceIndicator(indicator: PluginWorkspaceSnapshot["indicator"]): boolean {
  return (
    indicator === "needs_input" ||
    indicator === "failed" ||
    indicator === "running" ||
    indicator === "waiting"
  );
}

function sanitizePersistedMap(
  raw: unknown,
  maxEntries: number,
): Map<string, PersistedBumpEntry> {
  const out = new Map<string, PersistedBumpEntry>();
  if (!raw || typeof raw !== "object") return out;
  const entries: Array<[string, PersistedBumpEntry]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as { latchedMs?: unknown; observedRawMs?: unknown };
    const latchedMs = rec.latchedMs;
    const observedRawMs = rec.observedRawMs;
    if (
      typeof latchedMs === "number" &&
      Number.isFinite(latchedMs) &&
      latchedMs > 0 &&
      typeof observedRawMs === "number" &&
      Number.isFinite(observedRawMs) &&
      observedRawMs >= latchedMs
    ) {
      entries.push([k, { latchedMs, observedRawMs }]);
    }
  }
  if (entries.length > maxEntries) {
    entries.sort((a, b) => b[1].observedRawMs - a[1].observedRawMs);
    entries.length = maxEntries;
  }
  for (const [k, v] of entries) {
    out.set(k, v);
  }
  return out;
}

function trimPersistedMap(
  map: Map<string, PersistedBumpEntry>,
  maxEntries: number,
): void {
  if (map.size <= maxEntries) return;
  const entries = Array.from(map.entries()).sort(
    (a, b) => b[1].observedRawMs - a[1].observedRawMs,
  );
  map.clear();
  for (let i = 0; i < maxEntries && i < entries.length; i++) {
    const pair = entries[i]!;
    map.set(pair[0], pair[1]);
  }
}

/**
 * Stabilizes Alma sidebar section classification, sort ordering, and displayed timestamps
 * against server-side read/focus/reopen metadata side effects:
 *
 * 1. Attention clear & metadata/label updates on settled (`idle`/`closed`) agents bump
 *    server `updatedAt` (and Desktop `lastActivityAt`) to `now`. Latching the settled
 *    activity timestamp prevents clicking an unread "Earlier" session from teleporting
 *    it into "Today" or flashing its timestamp to "now".
 * 2. Reopening/hydrating a dormant (`idle`/`closed`) or pre-today agent briefly emits
 *    `status: "initializing"` before `"idle"`. Suppressing `"working"` classification
 *    for non-new `"initializing"` sessions prevents brief upward jumps to Working and back.
 * 3. Clearing workspace attention (`attention` -> `done`) stamps server `statusEnteredAt`
 *    to `now`. When `lastPromptAt` is absent, latching settled workspace recency prevents
 *    Workspaces mode rows and top Project cards from jumping on click.
 * 4. Working-section sort timestamps remain anchored while a session stays in Working
 *    so concurrent streaming turns never leapfrog each other on every activity tick.
 *
 * All latches release immediately on genuine activity (`status === "running"`,
 * `backgroundWork.count > 0`, `needs_you`, workspace `lastPromptAt` advance, or a new
 * unread-finished transition).
 */
export class AlmaSidebarStabilityTracker {
  private readonly agentStates = new Map<string, AgentStabilityRecord>();
  private readonly workingOrderAnchors = new Map<string, number>();
  private readonly workspaceStates = new Map<string, WorkspaceStabilityRecord>();
  private readonly persistedAgentBumps = new Map<string, PersistedBumpEntry>();
  private readonly persistedWorkspaceBumps = new Map<string, PersistedBumpEntry>();
  private readonly storage: MinimalStorage | null;
  private readonly storageKey: string;
  private persistenceDirty = false;

  constructor(options?: { storage?: MinimalStorage | null; storageKey?: string }) {
    this.storage = options?.storage ?? null;
    this.storageKey = options?.storageKey ?? DEFAULT_STORAGE_KEY;
    this.loadPersistence();
  }

  private loadPersistence(): void {
    if (!this.storage?.getItem) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedStabilityPayload> | null;
      if (!parsed || parsed.v !== 1) return;
      for (const [k, v] of sanitizePersistedMap(parsed.agents, MAX_PERSISTED_AGENTS)) {
        this.persistedAgentBumps.set(k, v);
      }
      for (const [k, v] of sanitizePersistedMap(parsed.workspaces, MAX_PERSISTED_WORKSPACES)) {
        this.persistedWorkspaceBumps.set(k, v);
      }
    } catch {
      // ignore corrupted or unavailable storage
    }
  }

  private setPersistedAgentBump(key: string, latchedMs: number, observedRawMs: number): void {
    const existing = this.persistedAgentBumps.get(key);
    if (
      existing &&
      existing.latchedMs === latchedMs &&
      existing.observedRawMs === observedRawMs
    ) {
      return;
    }
    this.persistedAgentBumps.set(key, { latchedMs, observedRawMs });
    trimPersistedMap(this.persistedAgentBumps, MAX_PERSISTED_AGENTS);
    this.persistenceDirty = true;
  }

  private deletePersistedAgentBump(key: string): void {
    if (this.persistedAgentBumps.delete(key)) {
      this.persistenceDirty = true;
    }
  }

  private setPersistedWorkspaceBump(key: string, latchedMs: number, observedRawMs: number): void {
    const existing = this.persistedWorkspaceBumps.get(key);
    if (
      existing &&
      existing.latchedMs === latchedMs &&
      existing.observedRawMs === observedRawMs
    ) {
      return;
    }
    this.persistedWorkspaceBumps.set(key, { latchedMs, observedRawMs });
    trimPersistedMap(this.persistedWorkspaceBumps, MAX_PERSISTED_WORKSPACES);
    this.persistenceDirty = true;
  }

  private deletePersistedWorkspaceBump(key: string): void {
    if (this.persistedWorkspaceBumps.delete(key)) {
      this.persistenceDirty = true;
    }
  }

  flushPersistence(): void {
    if (!this.persistenceDirty || !this.storage?.setItem) return;
    this.persistenceDirty = false;
    try {
      const payload: PersistedStabilityPayload = {
        v: 1,
        agents: Object.fromEntries(this.persistedAgentBumps),
        workspaces: Object.fromEntries(this.persistedWorkspaceBumps),
      };
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // ignore quota / storage errors
    }
  }

  observeAgent(agent: PluginAgentSnapshot, todayCutoffMs: number): ResolvedAgentState {
    const key = `${agent.hostId}:${agent.id}`;
    const prev = this.agentStates.get(key);

    if (
      prev &&
      prev.lastSnapshot === agent &&
      prev.lastTodayCutoffMs === todayCutoffMs &&
      prev.lastResult
    ) {
      return prev.lastResult;
    }

    const rawTs = rawAgentActivityMs(agent);
    const createdMs = parseIsoMs(agent.createdAt);
    const isNeedsYou = isAgentNeedsYou(agent);

    let wasRunningBeforeInit = false;
    let isRunning = false;
    if (agent.status === "running") {
      isRunning = true;
    } else if (agent.status === "initializing") {
      if (prev) {
        wasRunningBeforeInit =
          prev.lastStatus === "running" ||
          (prev.lastStatus === "initializing" && prev.wasRunningBeforeInit);
        if (wasRunningBeforeInit) {
          isRunning = true;
        } else if (prev.wasEverSettled) {
          isRunning = false;
        } else {
          isRunning = !(createdMs > 0 && createdMs < todayCutoffMs);
        }
      } else {
        // First observation: only freshly created (today) sessions count as running while initializing.
        isRunning = !(createdMs > 0 && createdMs < todayCutoffMs);
      }
    }

    const isWaiting = isAgentWaitingStatus(agent, isNeedsYou, isRunning);
    const isActivelyEngaged = isNeedsYou || isRunning || isWaiting;
    const newlyBecameUnreadFinished = Boolean(
      prev &&
        !prev.lastRequiresAttention &&
        agent.requiresAttention &&
        agent.attentionReason === "finished",
    );

    let effectiveActivityMs = rawTs;

    if (!prev) {
      const persisted = this.persistedAgentBumps.get(key);
      if (persisted) {
        if (
          !isActivelyEngaged &&
          isSettledAgentStatus(agent.status) &&
          rawTs > 0 &&
          rawTs <= persisted.observedRawMs
        ) {
          effectiveActivityMs = Math.min(rawTs, persisted.latchedMs);
        } else if (isActivelyEngaged || rawTs > persisted.observedRawMs) {
          // Genuine newer activity occurred while closed; release persisted latch.
          this.deletePersistedAgentBump(key);
        }
      }
    } else if (isActivelyEngaged || newlyBecameUnreadFinished) {
      effectiveActivityMs = rawTs;
      this.deletePersistedAgentBump(key);
    } else if (rawTs > prev.latchedActivityMs && prev.latchedActivityMs > 0) {
      // Settled agent updatedAt bumped without a turn (e.g. clearAgentAttention / metadata / labels).
      effectiveActivityMs = prev.latchedActivityMs;
      this.setPersistedAgentBump(key, effectiveActivityMs, rawTs);
    } else if (rawTs > 0 && rawTs < prev.latchedActivityMs) {
      effectiveActivityMs = rawTs;
      this.deletePersistedAgentBump(key);
    } else {
      effectiveActivityMs = prev.latchedActivityMs || rawTs;
    }

    let section: SectionKey;
    if (isNeedsYou) {
      section = "needs_you";
    } else if (isRunning || isWaiting) {
      section = "working";
    } else if (effectiveActivityMs >= todayCutoffMs) {
      section = "today";
    } else {
      section = "earlier";
    }

    let orderMs: number;
    if (section === "working") {
      const latchedOrder = this.workingOrderAnchors.get(key);
      if (latchedOrder !== undefined) {
        orderMs = latchedOrder;
      } else {
        this.workingOrderAnchors.set(key, effectiveActivityMs);
        orderMs = effectiveActivityMs;
      }
    } else {
      this.workingOrderAnchors.delete(key);
      orderMs = effectiveActivityMs;
    }

    const result: ResolvedAgentState = {
      section,
      effectiveActivityMs,
      orderMs,
      isNeedsYou,
      isRunning,
      isWaiting,
    };

    const wasEverSettled = Boolean(
      prev?.wasEverSettled || isSettledAgentStatus(agent.status),
    );

    this.agentStates.set(key, {
      latchedActivityMs: effectiveActivityMs,
      lastRawActivityMs: rawTs,
      wasEverSettled,
      wasRunningBeforeInit,
      lastRequiresAttention: agent.requiresAttention,
      lastAttentionReason: agent.attentionReason,
      lastStatus: agent.status,
      lastSnapshot: agent,
      lastTodayCutoffMs: todayCutoffMs,
      lastResult: result,
    });

    return result;
  }

  compareAgents(
    a: PluginAgentSnapshot,
    b: PluginAgentSnapshot,
    todayCutoffMs: number,
  ): number {
    const ra = this.observeAgent(a, todayCutoffMs);
    const rb = this.observeAgent(b, todayCutoffMs);
    const diff = rb.orderMs - ra.orderMs;
    if (diff !== 0) return diff;
    return compareStrings(b.createdAt, a.createdAt) || compareStrings(a.id, b.id);
  }

  observeWorkspace(
    ws: PluginWorkspaceSnapshot,
    todayCutoffMs: number,
  ): ResolvedWorkspaceState {
    const key = `${ws.hostId}:${ws.id}`;
    const prev = this.workspaceStates.get(key);

    if (
      prev &&
      prev.lastSnapshot === ws &&
      prev.lastTodayCutoffMs === todayCutoffMs &&
      prev.lastResult
    ) {
      return prev.lastResult;
    }

    const promptMs = parseIsoMs(ws.lastPromptAt);
    const rawTs = promptMs || parseIsoMs(ws.statusEnteredAt) || parseIsoMs(ws.createdAt);
    const activeIndicator = isActiveWorkspaceIndicator(ws.indicator);
    const newlyBecameAttention = Boolean(
      prev && prev.lastIndicator === "done" && ws.indicator === "attention",
    );

    let effectiveActivityMs = rawTs;

    if (promptMs > 0) {
      // Genuine prompt timestamp is unaffected by attention-clear statusEnteredAt bumps.
      effectiveActivityMs = promptMs;
      this.deletePersistedWorkspaceBump(key);
    } else if (!prev) {
      const persisted = this.persistedWorkspaceBumps.get(key);
      if (persisted) {
        if (!activeIndicator && rawTs > 0 && rawTs <= persisted.observedRawMs) {
          effectiveActivityMs = Math.min(rawTs, persisted.latchedMs);
        } else if (activeIndicator || rawTs > persisted.observedRawMs) {
          this.deletePersistedWorkspaceBump(key);
        }
      }
    } else if (activeIndicator || newlyBecameAttention) {
      effectiveActivityMs = rawTs;
      this.deletePersistedWorkspaceBump(key);
    } else if (rawTs > prev.latchedActivityMs && prev.latchedActivityMs > 0) {
      // Settled workspace statusEnteredAt jumped (e.g. attention -> done) without a prompt.
      effectiveActivityMs = prev.latchedActivityMs;
      this.setPersistedWorkspaceBump(key, effectiveActivityMs, rawTs);
    } else if (rawTs > 0 && rawTs < prev.latchedActivityMs) {
      effectiveActivityMs = rawTs;
      this.deletePersistedWorkspaceBump(key);
    } else {
      effectiveActivityMs = prev.latchedActivityMs || rawTs;
    }

    let section: SectionKey;
    if (ws.indicator === "needs_input" || ws.indicator === "failed") {
      section = "needs_you";
    } else if (ws.indicator === "running" || ws.indicator === "waiting") {
      section = "working";
    } else if (effectiveActivityMs >= todayCutoffMs) {
      section = "today";
    } else {
      section = "earlier";
    }

    const result: ResolvedWorkspaceState = {
      section,
      effectiveActivityMs,
    };

    this.workspaceStates.set(key, {
      latchedActivityMs: effectiveActivityMs,
      lastRawActivityMs: rawTs,
      lastPromptMs: promptMs,
      lastIndicator: ws.indicator,
      lastSnapshot: ws,
      lastTodayCutoffMs: todayCutoffMs,
      lastResult: result,
    });

    return result;
  }

  compareWorkspaces(
    a: PluginWorkspaceSnapshot,
    b: PluginWorkspaceSnapshot,
    todayCutoffMs: number,
  ): number {
    const ra = this.observeWorkspace(a, todayCutoffMs);
    const rb = this.observeWorkspace(b, todayCutoffMs);
    const diff = rb.effectiveActivityMs - ra.effectiveActivityMs;
    if (diff !== 0) return diff;
    return (a.title || a.name).localeCompare(b.title || b.name);
  }

  pruneAgents(
    activeAgentKeys: ReadonlySet<string>,
    syncedHostIds?: ReadonlySet<string>,
  ): void {
    const shouldPruneKey = (key: string): boolean => {
      if (activeAgentKeys.has(key)) return false;
      if (!syncedHostIds) return true;
      const sep = key.indexOf(":");
      if (sep <= 0) return true;
      return syncedHostIds.has(key.slice(0, sep));
    };
    for (const key of this.agentStates.keys()) {
      if (shouldPruneKey(key)) {
        this.agentStates.delete(key);
        this.workingOrderAnchors.delete(key);
      }
    }
    for (const key of this.workingOrderAnchors.keys()) {
      if (shouldPruneKey(key)) {
        this.workingOrderAnchors.delete(key);
      }
    }
    for (const key of this.persistedAgentBumps.keys()) {
      if (shouldPruneKey(key)) {
        this.deletePersistedAgentBump(key);
      }
    }
  }

  pruneWorkspaces(
    activeWorkspaceKeys: ReadonlySet<string>,
    syncedHostIds?: ReadonlySet<string>,
  ): void {
    const shouldPruneKey = (key: string): boolean => {
      if (activeWorkspaceKeys.has(key)) return false;
      if (!syncedHostIds) return true;
      const sep = key.indexOf(":");
      if (sep <= 0) return true;
      return syncedHostIds.has(key.slice(0, sep));
    };
    for (const key of this.workspaceStates.keys()) {
      if (shouldPruneKey(key)) {
        this.workspaceStates.delete(key);
      }
    }
    for (const key of this.persistedWorkspaceBumps.keys()) {
      if (shouldPruneKey(key)) {
        this.deletePersistedWorkspaceBump(key);
      }
    }
  }
}
