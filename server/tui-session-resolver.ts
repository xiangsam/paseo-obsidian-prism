import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHandlerContext["paseo"];
type PaseoAgent = Awaited<ReturnType<PaseoApi["agents"]["list"]>>["entries"][number]["agent"];
import type { AgentTuiInfo } from "../shared/tui-contracts";

export interface PersistedAgentRecord {
  id?: string;
  provider?: string;
  cwd?: string;
  workspaceId?: string | null;
  title?: string | null;
  lastStatus?: string;
  lastModeId?: string | null;
  config?: {
    modeId?: string | null;
    model?: string | null;
    thinkingOptionId?: string | null;
  } | null;
  runtimeInfo?: {
    provider?: string;
    sessionId?: string | null;
    model?: string | null;
    modeId?: string | null;
  } | null;
  persistence?: {
    provider?: string;
    sessionId?: string | null;
    nativeHandle?: string | null;
    metadata?: {
      modeId?: string | null;
      model?: string | null;
      thinkingOptionId?: string | null;
    } | null;
  } | null;
}

export function resolvePaseoHome(): string {
  const fromEnv = process.env.PASEO_HOME?.trim();
  if (fromEnv) return fromEnv;
  return path.join(os.homedir(), ".paseo");
}

function encodeCwdDirectory(cwd: string): string {
  const normalized = cwd.replace(/^[\/]+/, "");
  return normalized.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

export function shellQuoteArg(arg: string): string {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

export function formatShellCommand(command: string, args: readonly string[]): string {
  return [command, ...args].map(shellQuoteArg).join(" ");
}

/**
 * Maps `items` through `fn` with at most `limit` promises in flight, preserving input order.
 * Used for directory stat / small JSON reads so large session folders (thousands of transcripts)
 * are not walked strictly one syscall at a time, without opening unbounded file handles.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!, index);
    }
  };
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker);
  await Promise.all(workers);
  return results;
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readPersistedAgentRecord(
  agentId: string,
  cwdHint?: string | null,
): Promise<PersistedAgentRecord | null> {
  const agentsDir = path.join(resolvePaseoHome(), "agents");

  if (cwdHint) {
    const directPath = path.join(agentsDir, encodeCwdDirectory(cwdHint), `${agentId}.json`);
    const direct = await readJsonFile<PersistedAgentRecord>(directPath);
    if (direct) return direct;
  }

  // Fallback: scan project subdirectories inside $PASEO_HOME/agents/ (bounded-parallel; a missing
  // file just fails the read, so no separate access() round-trip per directory). The first match
  // in directory order wins, as before.
  try {
    const entries = await readdir(agentsDir, { withFileTypes: true });
    const dirs = entries.filter((entry) => entry.isDirectory());
    const parsed = await mapWithConcurrency(dirs, 16, (entry) =>
      readJsonFile<PersistedAgentRecord>(path.join(agentsDir, entry.name, `${agentId}.json`)),
    );
    for (const record of parsed) {
      if (record) return record;
    }
  } catch {
    // Agents directory missing or unreadable
  }

  return null;
}

export function extractProviderFamily(providerRaw: string | null | undefined): string {
  if (!providerRaw) return "unknown";
  const lower = providerRaw.trim().toLowerCase();
  const head = lower.split("/")[0] ?? lower;
  if (head === "claude-code" || head === "claude_code") return "claude";
  if (head === "oh-my-pi") return "omp";
  return head;
}

interface TuiCommandSpec {
  supported: boolean;
  command: string | null;
  args: string[];
  commandLine: string | null;
  unsupportedReason: string | null;
}

const CLAUDE_VALID_EFFORT_LEVELS = new Set(["low", "medium", "high", "xhigh", "max"]);
const CLAUDE_VALID_PERMISSION_MODES = new Set([
  "acceptEdits",
  "auto",
  "bypassPermissions",
  "manual",
  "dontAsk",
  "plan",
]);

export function buildTuiResumeCommand(input: {
  providerFamily: string;
  sessionId: string | null;
  nativeHandle: string | null;
  model?: string | null;
  thinkingOptionId?: string | null;
  modeId?: string | null;
}): TuiCommandSpec {
  const { providerFamily, sessionId, nativeHandle, model, thinkingOptionId, modeId } = input;

  if (providerFamily === "pi") {
    const target = nativeHandle || sessionId;
    if (!target) {
      return {
        supported: false,
        command: null,
        args: [],
        commandLine: null,
        unsupportedReason: "no-session-id",
      };
    }
    const args = ["--session", target];
    return {
      supported: true,
      command: "pi",
      args,
      commandLine: formatShellCommand("pi", args),
      unsupportedReason: null,
    };
  }

  if (providerFamily === "omp") {
    const target = nativeHandle || sessionId;
    if (!target) {
      return {
        supported: false,
        command: null,
        args: [],
        commandLine: null,
        unsupportedReason: "no-session-id",
      };
    }
    const args = ["--session", target];
    return {
      supported: true,
      command: "omp",
      args,
      commandLine: formatShellCommand("omp", args),
      unsupportedReason: null,
    };
  }

  if (providerFamily === "codex") {
    const target = sessionId || nativeHandle;
    if (!target) {
      return {
        supported: false,
        command: null,
        args: [],
        commandLine: null,
        unsupportedReason: "no-session-id",
      };
    }
    const args = ["resume", target];
    return {
      supported: true,
      command: "codex",
      args,
      commandLine: formatShellCommand("codex", args),
      unsupportedReason: null,
    };
  }

  if (providerFamily === "claude") {
    const target = sessionId || nativeHandle;
    if (!target) {
      return {
        supported: false,
        command: null,
        args: [],
        commandLine: null,
        unsupportedReason: "no-session-id",
      };
    }
    // Claude CLI `--resume` falls back to global `~/.claude/settings.json` default model/effort
    // unless explicitly passed on the CLI, so forward Paseo's exact model, effort & permission mode.
    const args = ["--resume", target];
    const cleanModel = model?.trim();
    if (cleanModel) {
      args.push("--model", cleanModel);
    }
    const cleanEffort = thinkingOptionId?.trim().toLowerCase();
    if (cleanEffort && CLAUDE_VALID_EFFORT_LEVELS.has(cleanEffort)) {
      args.push("--effort", cleanEffort);
    }
    const cleanMode = modeId?.trim();
    if (cleanMode && CLAUDE_VALID_PERMISSION_MODES.has(cleanMode)) {
      args.push("--permission-mode", cleanMode);
    }
    return {
      supported: true,
      command: "claude",
      args,
      commandLine: formatShellCommand("claude", args),
      unsupportedReason: null,
    };
  }

  if (providerFamily === "opencode") {
    const target = sessionId || nativeHandle;
    if (!target) {
      return {
        supported: false,
        command: null,
        args: [],
        commandLine: null,
        unsupportedReason: "no-session-id",
      };
    }
    const args = ["-s", target];
    return {
      supported: true,
      command: "opencode",
      args,
      commandLine: formatShellCommand("opencode", args),
      unsupportedReason: null,
    };
  }

  return {
    supported: false,
    command: null,
    args: [],
    commandLine: null,
    unsupportedReason: `unsupported-provider:${providerFamily}`,
  };
}

export async function resolveAgentTuiInfo(
  agent: PaseoAgent,
  titleFallback?: string | null,
): Promise<AgentTuiInfo> {
  const persisted = await readPersistedAgentRecord(agent.id, agent.cwd);

  const rawProvider =
    persisted?.persistence?.provider ??
    persisted?.runtimeInfo?.provider ??
    agent.runtimeInfo?.provider ??
    agent.provider;
  const providerFamily = extractProviderFamily(rawProvider);

  const sessionId =
    persisted?.persistence?.sessionId ??
    persisted?.runtimeInfo?.sessionId ??
    agent.runtimeInfo?.sessionId ??
    null;

  const nativeHandle = persisted?.persistence?.nativeHandle ?? null;
  const resolvedModel =
    agent.model ??
    persisted?.config?.model ??
    persisted?.runtimeInfo?.model ??
    persisted?.persistence?.metadata?.model ??
    null;
  const resolvedThinking =
    (agent as { thinkingOptionId?: string | null }).thinkingOptionId ??
    persisted?.config?.thinkingOptionId ??
    persisted?.persistence?.metadata?.thinkingOptionId ??
    null;
  const resolvedModeId =
    (agent as { currentModeId?: string | null }).currentModeId ??
    persisted?.config?.modeId ??
    persisted?.runtimeInfo?.modeId ??
    persisted?.lastModeId ??
    persisted?.persistence?.metadata?.modeId ??
    null;
  const spec = buildTuiResumeCommand({
    providerFamily,
    sessionId,
    nativeHandle,
    model: resolvedModel,
    thinkingOptionId: resolvedThinking,
    modeId: resolvedModeId,
  });

  const resolvedTitle =
    (titleFallback && titleFallback.trim()) ||
    (persisted?.title && persisted.title.trim()) ||
    `${providerFamily} · ${agent.id.slice(0, 7)}`;

  return {
    id: agent.id,
    title: resolvedTitle,
    provider: agent.provider,
    providerFamily,
    model: resolvedModel,
    status: agent.status,
    cwd: persisted?.cwd ?? agent.cwd,
    sessionId,
    nativeHandle,
    supported: spec.supported,
    command: spec.command,
    args: spec.args,
    commandLine: spec.commandLine,
    unsupportedReason: spec.unsupportedReason,
  };
}

export async function resolveSingleAgentTuiInfo(
  paseo: PaseoApi,
  agentId: string,
): Promise<AgentTuiInfo | null> {
  const refreshed = await paseo.agents.ref(agentId).refresh();
  if (!refreshed?.agent) return null;
  return resolveAgentTuiInfo(refreshed.agent, refreshed.agent.title ?? null);
}
