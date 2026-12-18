import assert from "node:assert/strict";
import test from "node:test";
import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  AlmaSidebarStabilityTracker,
  startOfTodayMs,
  type MinimalStorage,
} from "../client/alma-sidebar-stability.ts";

const TODAY_NOW_ISO = "2026-12-18T09:30:00.000Z";
const TODAY_NOW_MS = Date.parse(TODAY_NOW_ISO);
const TODAY_CUTOFF_MS = startOfTodayMs(TODAY_NOW_MS);

function makeMemoryStorage(): MinimalStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

function makeAgent(
  overrides: Partial<PluginAgentSnapshot> & { id: string },
): PluginAgentSnapshot {
  const hostId = overrides.hostId ?? "srv_local";
  const workspaceId = overrides.workspaceId ?? "wks_1";
  const createdAt = overrides.createdAt ?? "2026-12-14T03:00:00.000Z";
  const updatedAt = overrides.updatedAt ?? "2026-12-14T03:53:08.000Z";
  const lastActivityAt = overrides.lastActivityAt ?? updatedAt;
  return Object.freeze({
    ref: { kind: "agent", hostId, id: overrides.id, key: `${hostId}:${overrides.id}` },
    hostId,
    workspace: {
      kind: "workspace",
      hostId,
      id: workspaceId,
      key: `${hostId}:${workspaceId}`,
    },
    parentAgent: null,
    id: overrides.id,
    workspaceId,
    provider: overrides.provider ?? "claude",
    status: overrides.status ?? "closed",
    backgroundWork: Object.freeze({ count: overrides.backgroundWork?.count ?? 0 }),
    background: overrides.background ?? false,
    createdAt,
    updatedAt,
    lastActivityAt,
    title: overrides.title ?? "Earlier session",
    cwd: overrides.cwd ?? "/tmp/repo",
    model: overrides.model ?? null,
    currentModeId: overrides.currentModeId ?? null,
    thinkingOptionId: overrides.thinkingOptionId ?? null,
    requiresAttention: overrides.requiresAttention ?? false,
    attentionReason: overrides.attentionReason ?? null,
    parentAgentId: overrides.parentAgentId ?? null,
    labels: Object.freeze({ ...(overrides.labels ?? {}) }),
    metadata: Object.freeze({ ...(overrides.metadata ?? {}) }),
  }) as PluginAgentSnapshot;
}

function makeWorkspace(
  overrides: Partial<PluginWorkspaceSnapshot> & { id: string },
): PluginWorkspaceSnapshot {
  const hostId = overrides.hostId ?? "srv_local";
  const projectId = overrides.projectId ?? "prj_1";
  return Object.freeze({
    ref: { kind: "workspace", hostId, id: overrides.id, key: `${hostId}:${overrides.id}` },
    hostId,
    project: { kind: "project", hostId, id: projectId, key: `${hostId}:${projectId}` },
    pinnedAt: null,
    labels: Object.freeze([]),
    background: false,
    branch: "main",
    createdAt: overrides.createdAt ?? "2026-12-10T03:00:00.000Z",
    lastPromptAt: overrides.lastPromptAt !== undefined ? overrides.lastPromptAt : null,
    parentAgent: null,
    parentWorkspace: null,
    indicator: overrides.indicator ?? "done",
    indicatorLabel: null,
    id: overrides.id,
    projectId,
    projectDisplayName: overrides.projectDisplayName ?? "Repo",
    projectRootPath: "/tmp/repo",
    directory: "/tmp/repo",
    projectKind: "git",
    kind: "checkout",
    name: overrides.name ?? overrides.id,
    title: overrides.title ?? overrides.id,
    status: overrides.status ?? overrides.indicator ?? "done",
    statusEnteredAt: overrides.statusEnteredAt ?? "2026-12-12T03:00:00.000Z",
    archivingAt: null,
    diffStat: null,
    metadata: Object.freeze({}),
  }) as PluginWorkspaceSnapshot;
}

test("clearing attention on an unread closed Earlier agent keeps it in Earlier with original timestamp and order", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const newerEarlier = makeAgent({
    id: "ag_newer",
    updatedAt: "2026-12-15T10:00:00.000Z",
    status: "idle",
  });
  const unreadEarlier = makeAgent({
    id: "ag_unread",
    updatedAt: "2026-12-14T03:53:08.000Z",
    status: "closed",
    requiresAttention: true,
    attentionReason: "finished",
  });

  const before = tracker.observeAgent(unreadEarlier, TODAY_CUTOFF_MS);
  assert.equal(before.section, "earlier");
  assert.equal(before.effectiveActivityMs, Date.parse("2026-12-14T03:53:08.000Z"));

  // Server clearAgentAttentionUnlocked clears requiresAttention and bumps updatedAt -> now.
  const afterClear = makeAgent({
    id: "ag_unread",
    updatedAt: TODAY_NOW_ISO,
    lastActivityAt: TODAY_NOW_ISO,
    status: "closed",
    requiresAttention: false,
    attentionReason: null,
  });

  const resolved = tracker.observeAgent(afterClear, TODAY_CUTOFF_MS);
  assert.equal(resolved.section, "earlier");
  assert.equal(resolved.effectiveActivityMs, Date.parse("2026-12-14T03:53:08.000Z"));

  // Relative order inside Earlier must stay intact (ag_newer still sorts before ag_unread).
  const ordered = [afterClear, newerEarlier].sort((a, b) =>
    tracker.compareAgents(a, b, TODAY_CUTOFF_MS),
  );
  assert.deepEqual(
    ordered.map((a) => a.id),
    ["ag_newer", "ag_unread"],
  );
});

test("metadata/label/title writes on a settled Earlier agent do not teleport it to Today", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const initial = makeAgent({
    id: "ag_read",
    updatedAt: "2026-12-13T08:41:06.000Z",
    status: "closed",
  });
  assert.equal(tracker.observeAgent(initial, TODAY_CUTOFF_MS).section, "earlier");

  const afterLabelWrite = makeAgent({
    id: "ag_read",
    updatedAt: TODAY_NOW_ISO,
    status: "closed",
    labels: { "paseo.open-agent-tab.client-1": "true" },
  });
  const resolved = tracker.observeAgent(afterLabelWrite, TODAY_CUTOFF_MS);
  assert.equal(resolved.section, "earlier");
  assert.equal(resolved.effectiveActivityMs, Date.parse("2026-12-13T08:41:06.000Z"));
});

test("transient initializing status when reopening a dormant Earlier agent does not flash into Working", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const dormant = makeAgent({
    id: "ag_reopen",
    createdAt: "2026-12-11T06:58:21.000Z",
    updatedAt: "2026-12-11T07:13:15.000Z",
    status: "closed",
  });
  assert.equal(tracker.observeAgent(dormant, TODAY_CUTOFF_MS).section, "earlier");

  // Reopening emits initializing -> idle
  const initializing = makeAgent({
    id: "ag_reopen",
    createdAt: "2026-12-11T06:58:21.000Z",
    updatedAt: TODAY_NOW_ISO,
    status: "initializing",
  });
  const initResolved = tracker.observeAgent(initializing, TODAY_CUTOFF_MS);
  assert.equal(initResolved.isRunning, false);
  assert.equal(initResolved.section, "earlier");
  assert.equal(initResolved.effectiveActivityMs, Date.parse("2026-12-11T07:13:15.000Z"));

  const settledIdle = makeAgent({
    id: "ag_reopen",
    createdAt: "2026-12-11T06:58:21.000Z",
    updatedAt: TODAY_NOW_ISO,
    status: "idle",
  });
  const idleResolved = tracker.observeAgent(settledIdle, TODAY_CUTOFF_MS);
  assert.equal(idleResolved.section, "earlier");
  assert.equal(idleResolved.effectiveActivityMs, Date.parse("2026-12-11T07:13:15.000Z"));
});

test("pre-today agent first seen in initializing stays in Earlier, while brand-new today agent enters Working", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const preTodayInit = makeAgent({
    id: "ag_old_init",
    createdAt: "2026-12-10T03:00:00.000Z",
    updatedAt: "2026-12-10T03:30:00.000Z",
    status: "initializing",
  });
  const oldRes = tracker.observeAgent(preTodayInit, TODAY_CUTOFF_MS);
  assert.equal(oldRes.isRunning, false);
  assert.equal(oldRes.section, "earlier");

  const freshTodayInit = makeAgent({
    id: "ag_new_init",
    createdAt: TODAY_NOW_ISO,
    updatedAt: TODAY_NOW_ISO,
    status: "initializing",
  });
  const newRes = tracker.observeAgent(freshTodayInit, TODAY_CUTOFF_MS);
  assert.equal(newRes.isRunning, true);
  assert.equal(newRes.section, "working");
});

test("genuine new run on an Earlier agent immediately releases latch and moves to Working then Today", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const earlier = makeAgent({
    id: "ag_run",
    updatedAt: "2026-12-12T02:44:50.000Z",
    status: "closed",
    requiresAttention: true,
    attentionReason: "finished",
  });
  assert.equal(tracker.observeAgent(earlier, TODAY_CUTOFF_MS).section, "earlier");

  // Click clears attention first (latched)
  const cleared = makeAgent({
    id: "ag_run",
    updatedAt: "2026-12-18T09:20:00.000Z",
    status: "closed",
    requiresAttention: false,
    attentionReason: null,
  });
  assert.equal(tracker.observeAgent(cleared, TODAY_CUTOFF_MS).section, "earlier");

  // User sends a new prompt -> status becomes running
  const running = makeAgent({
    id: "ag_run",
    updatedAt: "2026-12-18T09:21:00.000Z",
    status: "running",
  });
  const runRes = tracker.observeAgent(running, TODAY_CUTOFF_MS);
  assert.equal(runRes.isRunning, true);
  assert.equal(runRes.section, "working");
  assert.equal(runRes.effectiveActivityMs, Date.parse("2026-12-18T09:21:00.000Z"));

  // Turn finishes -> lands in Today with today's timestamp
  const finished = makeAgent({
    id: "ag_run",
    updatedAt: "2026-12-18T09:22:00.000Z",
    status: "idle",
    requiresAttention: true,
    attentionReason: "finished",
  });
  const finRes = tracker.observeAgent(finished, TODAY_CUTOFF_MS);
  assert.equal(finRes.section, "today");
  assert.equal(finRes.effectiveActivityMs, Date.parse("2026-12-18T09:22:00.000Z"));
});

test("concurrent running agents keep stable Working sort order across streaming activity ticks", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const a1 = makeAgent({
    id: "ag_1",
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T09:10:00.000Z",
    status: "running",
  });
  const a2 = makeAgent({
    id: "ag_2",
    createdAt: "2026-12-18T08:05:00.000Z",
    updatedAt: "2026-12-18T09:05:00.000Z",
    status: "running",
  });

  let sorted = [a2, a1].sort((x, y) => tracker.compareAgents(x, y, TODAY_CUTOFF_MS));
  assert.deepEqual(
    sorted.map((x) => x.id),
    ["ag_1", "ag_2"],
  );

  // ag_2 emits a newer token tick than ag_1; anchored order must not leapfrog
  const a2Ticked = makeAgent({
    id: "ag_2",
    createdAt: "2026-12-18T08:05:00.000Z",
    updatedAt: "2026-12-18T09:15:00.000Z",
    status: "running",
  });
  sorted = [a2Ticked, a1].sort((x, y) => tracker.compareAgents(x, y, TODAY_CUTOFF_MS));
  assert.deepEqual(
    sorted.map((x) => x.id),
    ["ag_1", "ag_2"],
  );
});

test("workspace attention clear bumping statusEnteredAt without lastPromptAt does not jump from Earlier or reorder projects", () => {
  const tracker = new AlmaSidebarStabilityTracker();
  const wsToday = makeWorkspace({
    id: "wks_today",
    projectId: "prj_today",
    lastPromptAt: "2026-12-18T08:00:00.000Z",
    statusEnteredAt: "2026-12-18T08:00:00.000Z",
    indicator: "done",
  });
  const wsEarlier = makeWorkspace({
    id: "wks_earlier",
    projectId: "prj_earlier",
    lastPromptAt: null,
    statusEnteredAt: "2026-12-12T03:00:00.000Z",
    indicator: "attention",
  });

  assert.equal(tracker.observeWorkspace(wsEarlier, TODAY_CUTOFF_MS).section, "earlier");

  // Server transitions workspace attention -> done and stamps statusEnteredAt = now
  const wsCleared = makeWorkspace({
    id: "wks_earlier",
    projectId: "prj_earlier",
    lastPromptAt: null,
    statusEnteredAt: TODAY_NOW_ISO,
    indicator: "done",
  });

  const resolved = tracker.observeWorkspace(wsCleared, TODAY_CUTOFF_MS);
  assert.equal(resolved.section, "earlier");
  assert.equal(resolved.effectiveActivityMs, Date.parse("2026-12-12T03:00:00.000Z"));

  const ordered = [wsCleared, wsToday].sort((a, b) =>
    tracker.compareWorkspaces(a, b, TODAY_CUTOFF_MS),
  );
  assert.deepEqual(
    ordered.map((w) => w.id),
    ["wks_today", "wks_earlier"],
  );

  // Genuine prompt later advances workspace immediately
  const wsPrompted = makeWorkspace({
    id: "wks_earlier",
    projectId: "prj_earlier",
    lastPromptAt: "2026-12-18T09:40:00.000Z",
    statusEnteredAt: "2026-12-18T09:40:00.000Z",
    indicator: "done",
  });
  const promptedRes = tracker.observeWorkspace(wsPrompted, TODAY_CUTOFF_MS);
  assert.equal(promptedRes.section, "today");
  assert.equal(promptedRes.effectiveActivityMs, Date.parse("2026-12-18T09:40:00.000Z"));
});

test("persisted latches survive reload until newer genuine activity arrives, and per-host pruning protects unsynced hosts", () => {
  const storage = makeMemoryStorage();
  const tracker1 = new AlmaSidebarStabilityTracker({ storage });

  const devAgentBefore = makeAgent({
    hostId: "srv_dev",
    id: "ag_dev_1",
    updatedAt: "2026-12-13T04:00:00.000Z",
    status: "closed",
    requiresAttention: true,
    attentionReason: "finished",
  });
  tracker1.observeAgent(devAgentBefore, TODAY_CUTOFF_MS);

  const devAgentCleared = makeAgent({
    hostId: "srv_dev",
    id: "ag_dev_1",
    updatedAt: "2026-12-18T09:20:00.000Z",
    status: "closed",
    requiresAttention: false,
    attentionReason: null,
  });
  assert.equal(tracker1.observeAgent(devAgentCleared, TODAY_CUTOFF_MS).section, "earlier");
  tracker1.flushPersistence();

  // Simulate app reload where local Mac syncs first before remote dev connects
  const tracker2 = new AlmaSidebarStabilityTracker({ storage });
  tracker2.pruneAgents(new Set(["srv_local:ag_mac_1"]), new Set(["srv_local"]));
  tracker2.flushPersistence();

  // Remote dev arrives with the same bumped timestamp from attention clear -> stays Earlier!
  const afterReload = tracker2.observeAgent(devAgentCleared, TODAY_CUTOFF_MS);
  assert.equal(afterReload.section, "earlier");
  assert.equal(afterReload.effectiveActivityMs, Date.parse("2026-12-13T04:00:00.000Z"));

  // Later, genuine activity happens while closed (newer timestamp than observedRawMs) -> releases latch!
  const tracker3 = new AlmaSidebarStabilityTracker({ storage });
  const devAgentNewTurn = makeAgent({
    hostId: "srv_dev",
    id: "ag_dev_1",
    updatedAt: "2026-12-18T09:50:00.000Z",
    status: "idle",
  });
  const newTurnRes = tracker3.observeAgent(devAgentNewTurn, TODAY_CUTOFF_MS);
  assert.equal(newTurnRes.section, "today");
  assert.equal(newTurnRes.effectiveActivityMs, Date.parse("2026-12-18T09:50:00.000Z"));
});

test("waiting, needs_you, and fast offline finished transitions release Earlier latch and stay idempotent across repeated observations", () => {
  const tracker = new AlmaSidebarStabilityTracker();

  // 1. Waiting (backgroundWork.count > 0) releases latch
  const agWait = makeAgent({
    id: "ag_wait",
    updatedAt: "2026-12-11T05:00:00.000Z",
    status: "idle",
  });
  assert.equal(tracker.observeAgent(agWait, TODAY_CUTOFF_MS).section, "earlier");
  const agWaitActive = makeAgent({
    id: "ag_wait",
    updatedAt: TODAY_NOW_ISO,
    status: "idle",
    backgroundWork: { count: 2 },
  });
  const waitRes1 = tracker.observeAgent(agWaitActive, TODAY_CUTOFF_MS);
  const waitRes2 = tracker.observeAgent(agWaitActive, TODAY_CUTOFF_MS);
  assert.equal(waitRes1.section, "working");
  assert.equal(waitRes1.isWaiting, true);
  assert.deepEqual(waitRes2, waitRes1);

  // 2. Permission / error releases latch to needs_you
  const agPerm = makeAgent({
    id: "ag_perm",
    updatedAt: "2026-12-11T05:00:00.000Z",
    status: "closed",
  });
  assert.equal(tracker.observeAgent(agPerm, TODAY_CUTOFF_MS).section, "earlier");
  const agPermNow = makeAgent({
    id: "ag_perm",
    updatedAt: TODAY_NOW_ISO,
    status: "idle",
    requiresAttention: true,
    attentionReason: "permission",
  });
  assert.equal(tracker.observeAgent(agPermNow, TODAY_CUTOFF_MS).section, "needs_you");

  // 3. Fast background turn finishing (requiresAttention false -> true) releases latch to today
  const agFast = makeAgent({
    id: "ag_fast",
    updatedAt: "2026-12-11T05:00:00.000Z",
    status: "idle",
    requiresAttention: false,
  });
  assert.equal(tracker.observeAgent(agFast, TODAY_CUTOFF_MS).section, "earlier");
  const agFastDone = makeAgent({
    id: "ag_fast",
    updatedAt: TODAY_NOW_ISO,
    status: "idle",
    requiresAttention: true,
    attentionReason: "finished",
  });
  const fast1 = tracker.observeAgent(agFastDone, TODAY_CUTOFF_MS);
  const fast2 = tracker.observeAgent(agFastDone, TODAY_CUTOFF_MS);
  assert.equal(fast1.section, "today");
  assert.equal(fast1.effectiveActivityMs, TODAY_NOW_MS);
  assert.deepEqual(fast2, fast1);

  // 4. Running -> initializing (live reload of an active run) stays running across repeated calls
  const agLive = makeAgent({
    id: "ag_live",
    createdAt: "2026-12-11T05:00:00.000Z",
    updatedAt: TODAY_NOW_ISO,
    status: "running",
  });
  assert.equal(tracker.observeAgent(agLive, TODAY_CUTOFF_MS).isRunning, true);
  const agLiveReload = makeAgent({
    id: "ag_live",
    createdAt: "2026-12-11T05:00:00.000Z",
    updatedAt: TODAY_NOW_ISO,
    status: "initializing",
  });
  const live1 = tracker.observeAgent(agLiveReload, TODAY_CUTOFF_MS);
  const live2 = tracker.observeAgent({ ...agLiveReload }, TODAY_CUTOFF_MS);
  assert.equal(live1.isRunning, true);
  assert.equal(live1.section, "working");
  assert.equal(live2.isRunning, true);
  assert.equal(live2.section, "working");
});
