import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, open, readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import {
  extractProviderFamily,
  mapWithConcurrency,
  readPersistedAgentRecord,
  resolveAgentTuiInfo,
} from "./tui-session-resolver";

const execFileAsync = promisify(execFile);
/** Bounded parallel stat() for session directories (avoids one-syscall-at-a-time walks). */
const STAT_CONCURRENCY = 32;

type PaseoApi = PluginHandlerContext["paseo"];
type SupportedCliProvider = "claude" | "pi" | "codex" | "opencode";

export interface DetectedTerminalSession {
  provider: SupportedCliProvider;
  sessionId: string;
  cwd: string;
  mtimeMs: number;
  source: "explicit" | "screen+disk" | "recent-disk";
}

function normalizeDir(p: string): string {
  return path.resolve(p).replace(/[\\/]+$/, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractCapturedText(captured: unknown): string {
  if (!captured) return "";
  if (typeof captured === "string") return captured;
  if (typeof captured === "object") {
    const rec = captured as Record<string, unknown>;
    if (typeof rec.output === "string") return rec.output;
    if (typeof rec.text === "string") return rec.text;
    if (typeof rec.content === "string") return rec.content;
    if (Array.isArray(rec.lines)) {
      return rec.lines.filter((l): l is string => typeof l === "string").join("\n");
    }
  }
  return "";
}

function extractExplicitSession(text: string): {
  provider: SupportedCliProvider;
  sessionId: string;
} | null {
  const claudeMatch = text.match(/claude\s+--resume\s+([0-9a-f-]{16,64})/i);
  if (claudeMatch?.[1]) {
    return { provider: "claude", sessionId: claudeMatch[1] };
  }
  const codexMatch = text.match(/codex\s+resume\s+([0-9a-f-]{16,64})/i);
  if (codexMatch?.[1]) {
    return { provider: "codex", sessionId: codexMatch[1] };
  }
  const piMatch = text.match(/pi\s+--session\s+([^\s"']+)/i);
  if (piMatch?.[1]) {
    const raw = piMatch[1];
    const uuidMatch = raw.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return { provider: "pi", sessionId: uuidMatch?.[1] ?? raw };
  }
  const ocMatch = text.match(/opencode\s+-s\s+([^\s"']+)/i);
  if (ocMatch?.[1]) {
    return { provider: "opencode", sessionId: ocMatch[1] };
  }
  // Pi artifact / session path shown on screen (e.g. ~/.pi/agent/sessions/--...--/rex-adapter/<uuid>/...)
  const piPathMatches = Array.from(
    text.matchAll(
      /\.pi\/agent\/sessions\/[^/\s]+\/(?:rex-adapter\/)?(?:[^/\s]+_)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi,
    ),
  );
  const lastPiPath = piPathMatches[piPathMatches.length - 1];
  if (lastPiPath?.[1]) {
    return { provider: "pi", sessionId: lastPiPath[1] };
  }
  return null;
}

function detectProviderFromTerminal(name: string, capturedText: string): SupportedCliProvider | null {
  const tail = capturedText.slice(-4_000).toLowerCase();
  const title = name.toLowerCase();
  const combined = `${title}\n${tail}`;

  if (
    title.includes("claude") ||
    combined.includes("claude code") ||
    combined.includes("claude-code") ||
    combined.includes("claude --resume") ||
    combined.includes("bypass permissions") ||
    combined.includes("anthropic")
  ) {
    return "claude";
  }

  if (
    title.includes("codex") ||
    combined.includes("openai codex") ||
    combined.includes("codex resume") ||
    combined.includes("codex-tui")
  ) {
    return "codex";
  }

  if (
    title === "pi" ||
    title.startsWith("pi ") ||
    title.includes("oh-my-pi") ||
    combined.includes("pi-coding-agent") ||
    combined.includes("oh-my-pi") ||
    combined.includes("pi --session") ||
    combined.includes(".pi/agent/sessions/") ||
    combined.includes("/rex-tasks") ||
    (combined.includes("compacted from") && combined.includes("ctrl+o to expand")) ||
    (/↑\d/.test(tail) && /↓\d/.test(tail) && /•\s*(?:off|minimal|low|medium|high|xhigh|max)\b/.test(tail)) ||
    combined.includes("π ")
  ) {
    return "pi";
  }

  if (title.includes("opencode") || combined.includes("opencode")) {
    return "opencode";
  }

  return null;
}

async function readFirstLine(filePath: string, maxBytes = 8192): Promise<string> {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(filePath, "r");
    const buf = Buffer.alloc(maxBytes);
    const { bytesRead } = await fh.read(buf, 0, maxBytes, 0);
    if (bytesRead <= 0) return "";
    const str = buf.subarray(0, bytesRead).toString("utf8");
    const nl = str.indexOf("\n");
    return nl >= 0 ? str.slice(0, nl) : str;
  } catch {
    return "";
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

async function scanClaudeSessions(cwd: string): Promise<DetectedTerminalSession[]> {
  const base = path.join(os.homedir(), ".claude", "projects");
  const normCwd = normalizeDir(cwd);
  const encodedPrimary = normCwd.replace(/[^a-zA-Z0-9-]/g, "-");
  const candidateDirs: string[] = [path.join(base, encodedPrimary)];

  try {
    const entries = await readdir(base, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.toLowerCase() === encodedPrimary.toLowerCase()) {
        const full = path.join(base, entry.name);
        if (!candidateDirs.includes(full)) candidateDirs.push(full);
      }
    }
  } catch {
    return [];
  }

  const results: DetectedTerminalSession[] = [];
  for (const dir of candidateDirs) {
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    // Long-lived repos accumulate thousands of transcripts here; filter by name first (no I/O),
    // then stat with bounded parallelism. Transcript contents are never read.
    const candidates = files.filter((file) => {
      if (!file.endsWith(".jsonl") || file.startsWith("agent-")) return false;
      return /^[0-9a-f-]{16,64}$/i.test(file.slice(0, -".jsonl".length));
    });
    const stats = await mapWithConcurrency(candidates, STAT_CONCURRENCY, (file) =>
      stat(path.join(dir, file)).catch(() => null),
    );
    candidates.forEach((file, i) => {
      const st = stats[i];
      if (!st || !st.isFile() || st.size === 0) return;
      results.push({
        provider: "claude",
        sessionId: file.slice(0, -".jsonl".length),
        cwd: normCwd,
        mtimeMs: st.mtimeMs,
        source: "recent-disk",
      });
    });
  }
  return results.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 10);
}

async function scanPiSessions(cwd: string): Promise<DetectedTerminalSession[]> {
  const base = path.join(os.homedir(), ".pi", "agent", "sessions");
  const normCwd = normalizeDir(cwd);
  // Pi preserves underscores and dots in session dir names, only replacing path separators & colons with '-'.
  const stripped = normCwd.replace(/^[/\\]+/, "");
  const encodedExact = `--${stripped.replace(/[/\\:]/g, "-")}--`;
  const encodedLegacy = `--${stripped.replace(/[/\\:_]/g, "-")}--`;
  const candidateDirs = new Set<string>([
    path.join(base, encodedExact),
    path.join(base, encodedLegacy),
  ]);

  try {
    const entries = await readdir(base, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const lower = entry.name.toLowerCase();
      if (lower === encodedExact.toLowerCase() || lower === encodedLegacy.toLowerCase()) {
        candidateDirs.add(path.join(base, entry.name));
      }
    }
  } catch {
    // Base dir may not exist
  }

  const withStats: Array<{ file: string; full: string; mtimeMs: number }> = [];
  for (const dir of candidateDirs) {
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    const jsonl = files.filter((file) => file.endsWith(".jsonl"));
    const stats = await mapWithConcurrency(jsonl, STAT_CONCURRENCY, (file) =>
      stat(path.join(dir, file)).catch(() => null),
    );
    jsonl.forEach((file, i) => {
      const st = stats[i];
      if (!st || !st.isFile() || st.size === 0) return;
      withStats.push({ file, full: path.join(dir, file), mtimeMs: st.mtimeMs });
    });
  }
  if (withStats.length === 0) return [];
  withStats.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const results: DetectedTerminalSession[] = [];
  for (const entry of withStats.slice(0, 10)) {
    const firstLine = await readFirstLine(entry.full);
    let sessionId: string | null = null;
    let parsedCwd = normCwd;
    if (firstLine) {
      try {
        const meta = JSON.parse(firstLine) as { id?: string; cwd?: string };
        if (typeof meta.id === "string" && meta.id.trim()) {
          sessionId = meta.id.trim();
        }
        if (typeof meta.cwd === "string" && meta.cwd.trim()) {
          parsedCwd = normalizeDir(meta.cwd);
        }
      } catch {
        // Fallback to filename UUID extraction
      }
    }
    if (!sessionId) {
      const m = entry.file.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      sessionId = m?.[1] ?? null;
    }
    if (!sessionId) continue;
    results.push({
      provider: "pi",
      sessionId,
      cwd: parsedCwd,
      mtimeMs: entry.mtimeMs,
      source: "recent-disk",
    });
  }
  return results;
}

async function scanCodexSessions(cwd: string): Promise<DetectedTerminalSession[]> {
  const base = path.join(os.homedir(), ".codex", "sessions");
  const normCwd = normalizeDir(cwd);
  const filePaths: Array<{ full: string; mtimeMs: number }> = [];

  try {
    const years = (await readdir(base)).sort().reverse().slice(0, 2);
    for (const year of years) {
      const yDir = path.join(base, year);
      const months = (await readdir(yDir).catch(() => [])).sort().reverse().slice(0, 2);
      for (const month of months) {
        const mDir = path.join(yDir, month);
        const days = (await readdir(mDir).catch(() => [])).sort().reverse().slice(0, 5);
        for (const day of days) {
          const dDir = path.join(mDir, day);
          const files = (await readdir(dDir).catch(() => [] as string[])).filter((f) =>
            f.endsWith(".jsonl"),
          );
          const stats = await mapWithConcurrency(files, STAT_CONCURRENCY, (f) =>
            stat(path.join(dDir, f)).catch(() => null),
          );
          files.forEach((f, i) => {
            const st = stats[i];
            if (st?.isFile() && st.size > 0) {
              filePaths.push({ full: path.join(dDir, f), mtimeMs: st.mtimeMs });
            }
          });
        }
      }
    }
  } catch {
    return [];
  }

  filePaths.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const results: DetectedTerminalSession[] = [];
  for (const item of filePaths.slice(0, 45)) {
    const line = await readFirstLine(item.full, 12_288);
    if (!line) continue;
    try {
      const meta = JSON.parse(line) as {
        type?: string;
        payload?: {
          id?: string;
          cwd?: string;
          source?: { subagent?: unknown };
        };
      };
      if (meta.type !== "session_meta" || !meta.payload?.id || !meta.payload?.cwd) continue;
      if (meta.payload.source?.subagent) continue;
      if (normalizeDir(meta.payload.cwd) !== normCwd) continue;
      results.push({
        provider: "codex",
        sessionId: meta.payload.id,
        cwd: normCwd,
        mtimeMs: item.mtimeMs,
        source: "recent-disk",
      });
      if (results.length >= 5) break;
    } catch {
      // Skip malformed line
    }
  }
  return results;
}

async function detectTerminalSession(
  cwd: string,
  terminalName: string,
  capturedText: string,
): Promise<DetectedTerminalSession | null> {
  const normCwd = normalizeDir(cwd);
  const explicit = extractExplicitSession(capturedText);
  if (explicit) {
    return {
      provider: explicit.provider,
      sessionId: explicit.sessionId,
      cwd: normCwd,
      mtimeMs: Date.now(),
      source: "explicit",
    };
  }

  const detectedProvider = detectProviderFromTerminal(terminalName, capturedText);
  const [claudeList, piList, codexList] = await Promise.all([
    scanClaudeSessions(normCwd),
    scanPiSessions(normCwd),
    scanCodexSessions(normCwd),
  ]);

  const all = [...claudeList, ...piList, ...codexList].sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (all.length === 0) return null;

  if (detectedProvider) {
    const providerMatch = all.find((c) => c.provider === detectedProvider);
    if (providerMatch) {
      return { ...providerMatch, source: "screen+disk" };
    }
  }

  // Without an explicit CLI match in the terminal screen, only pick a session
  // actively written in this directory within the last 30 minutes so plain shells
  // never accidentally import stale unrelated sessions.
  const newest = all[0]!;
  if (Date.now() - newest.mtimeMs <= 30 * 60 * 1000) {
    return newest;
  }

  return null;
}

async function resolvePaseoCliBin(): Promise<string> {
  const candidates = [
    process.env.PASEO_CLI,
    "/Applications/Paseo.app/Contents/Resources/bin/paseo",
    path.join(os.homedir(), ".local", "bin", "paseo"),
    "/usr/local/bin/paseo",
    "/opt/homebrew/bin/paseo",
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try next
    }
  }
  return "paseo";
}

function parseImportedAgentId(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      id?: string;
      agentId?: string;
      agent?: { id?: string };
    };
    return parsed.agent?.id ?? parsed.agentId ?? parsed.id ?? null;
  } catch {
    const match = trimmed.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return match?.[0] ?? null;
  }
}


class DaemonSemanticImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DaemonSemanticImportError";
  }
}

async function resolveLocalDaemonWsTarget(): Promise<{ url: string; token: string } | null> {
  if (typeof WebSocket !== "function") return null;
  const paseoHome = process.env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo");
  let listen = "127.0.0.1:6767";
  try {
    const raw = await readFile(path.join(paseoHome, "config.json"), "utf8");
    const parsed = JSON.parse(raw) as { daemon?: { listen?: unknown } };
    if (typeof parsed?.daemon?.listen === "string" && parsed.daemon.listen.trim()) {
      listen = parsed.daemon.listen.trim();
    }
  } catch {
    // Use default listen address
  }

  // Unix domain sockets cannot be dialed via Node's WHATWG WebSocket; let CLI fallback handle them.
  if (listen.startsWith("/") || listen.startsWith("unix:") || listen.startsWith("ws+unix:")) {
    return null;
  }

  const normalizedListen = listen
    .replace(/^https?:\/\//i, "")
    .replace(/^wss?:\/\//i, "")
    .replace(/\/.*$/, "");

  const hostPort = normalizedListen.startsWith(":")
    ? `127.0.0.1${normalizedListen}`
    : normalizedListen
        .replace(/^0\.0\.0\.0:/, "127.0.0.1:")
        .replace(/^\[::\]:/, "[::1]:");

  let token = "";
  try {
    token = (await readFile(path.join(paseoHome, "local-credential"), "utf8")).trim();
  } catch {
    // Unauthenticated local daemon or password-only setup
  }

  return { url: `ws://${hostPort}/ws`, token };
}

/**
 * Send `import_agent_request` directly to the local Paseo daemon with an explicit
 * `workspaceId` so importing a session in a shared-cwd workspace always attaches to the
 * exact workspace where the terminal lives (the `paseo agent import` CLI currently lacks
 * a `--workspace` flag and otherwise defaults to the oldest workspace sharing that cwd).
 *
 * Returns `null` when local WS transport/auth is unavailable so callers can fall back to CLI.
 * Throws `DaemonSemanticImportError` when the daemon explicitly rejects the import request.
 */
async function sendLocalDaemonSessionRequest<T>(input: {
  clientIdPrefix: string;
  timeoutMs?: number;
  buildMessage: (requestId: string) => Record<string, unknown>;
  matchResponse: (
    msg: Record<string, unknown>,
    payload: Record<string, unknown> | null,
    requestId: string,
  ) => { done: true; value: T } | { done: true; error: Error } | null;
}): Promise<T | null> {
  const target = await resolveLocalDaemonWsTarget();
  if (!target) return null;

  const requestId = `req_${randomUUID()}`;
  const clientId = `${input.clientIdPrefix}-${randomUUID().slice(0, 8)}`;

  return await new Promise<T | null>((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(target.url);
    } catch {
      resolve(null);
      return;
    }

    let settled = false;
    let sentRequest = false;
    const finish = (err: Error | null, val: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => {
      if (sentRequest) {
        finish(new DaemonSemanticImportError("Timed out waiting for local daemon response."), null);
      } else {
        finish(null, null);
      }
    }, input.timeoutMs ?? 25_000);

    ws.addEventListener("open", () => {
      try {
        ws.send(
          JSON.stringify({
            type: "hello",
            clientId,
            clientType: "cli",
            protocolVersion: 1,
            ...(target.token ? { auth: { kind: "localCredential", token: target.token } } : {}),
          }),
        );
      } catch {
        finish(null, null);
      }
    });

    ws.addEventListener("message", (ev) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (data.type === "hello.rejected") {
        finish(null, null);
        return;
      }

      if (data.type !== "session" || !data.message || typeof data.message !== "object") {
        return;
      }

      const msg = data.message as Record<string, unknown>;
      const payload =
        msg.payload && typeof msg.payload === "object"
          ? (msg.payload as Record<string, unknown>)
          : null;

      if (!sentRequest && msg.type === "status" && payload?.status === "server_info") {
        sentRequest = true;
        try {
          ws.send(
            JSON.stringify({
              type: "session",
              message: input.buildMessage(requestId),
            }),
          );
        } catch {
          finish(null, null);
        }
        return;
      }

      if (
        msg.type === "rpc_error" &&
        (msg.requestId === requestId || payload?.requestId === requestId)
      ) {
        const errMsg =
          typeof msg.error === "string"
            ? msg.error
            : typeof payload?.error === "string"
              ? payload.error
              : typeof msg.message === "string"
                ? msg.message
                : "Daemon RPC error.";
        finish(new DaemonSemanticImportError(errMsg), null);
        return;
      }

      const matched = input.matchResponse(msg, payload, requestId);
      if (matched) {
        if ("error" in matched) finish(matched.error, null);
        else finish(null, matched.value);
      }
    });

    ws.addEventListener("error", () => finish(null, null));
    ws.addEventListener("close", () => finish(null, null));
  });
}

async function refreshAgentViaLocalDaemonWs(
  agentId: string,
): Promise<{ historyDiverged: boolean; timelineSize?: number } | null> {
  return await sendLocalDaemonSessionRequest({
    clientIdPrefix: "plugin-tui-refresh",
    buildMessage: (requestId) => ({
      type: "refresh_agent_request",
      agentId,
      requestId,
    }),
    matchResponse: (msg, payload, requestId) => {
      if (
        msg.type === "status" &&
        payload?.requestId === requestId &&
        payload.status === "agent_refreshed"
      ) {
        return {
          done: true,
          value: {
            historyDiverged: payload.historyDiverged === true,
            ...(typeof payload.timelineSize === "number"
              ? { timelineSize: payload.timelineSize }
              : {}),
          },
        };
      }
      return null;
    },
  });
}

async function deleteAgentViaLocalDaemonWs(agentId: string): Promise<boolean> {
  try {
    const res = await sendLocalDaemonSessionRequest<boolean>({
      clientIdPrefix: "plugin-tui-resync-del",
      buildMessage: (requestId) => ({
        type: "delete_agent_request",
        agentId,
        requestId,
      }),
      matchResponse: (msg, payload, requestId) => {
        if (
          msg.type === "agent_deleted" &&
          (payload?.requestId === requestId || msg.requestId === requestId)
        ) {
          return { done: true, value: true };
        }
        return null;
      },
    });
    return res === true;
  } catch {
    return false;
  }
}

async function providerSessionExistsOnDisk(input: {
  providerFamily: string;
  sessionId: string;
  nativeHandle?: string | null;
}): Promise<boolean> {
  const { providerFamily, sessionId, nativeHandle } = input;
  if (providerFamily === "claude") {
    const configDir = process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), ".claude");
    const projectsDir = path.join(configDir, "projects");
    try {
      const dirs = await readdir(projectsDir, { withFileTypes: true });
      for (const dir of dirs) {
        if (!dir.isDirectory()) continue;
        const candidate = path.join(projectsDir, dir.name, `${sessionId}.jsonl`);
        const st = await stat(candidate).catch(() => null);
        if (st && st.size > 0) return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  if (providerFamily === "pi" || providerFamily === "omp") {
    if (nativeHandle) {
      const st = await stat(nativeHandle).catch(() => null);
      if (st && st.size > 0) return true;
    }
    const sessionsDir = path.join(os.homedir(), ".pi", "agent", "sessions");
    try {
      const dirs = await readdir(sessionsDir, { withFileTypes: true });
      for (const dir of dirs) {
        if (!dir.isDirectory()) continue;
        const files = await readdir(path.join(sessionsDir, dir.name)).catch(() => []);
        if (files.some((f) => f.includes(sessionId) && f.endsWith(".jsonl"))) {
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  if (providerFamily === "codex") {
    const codexHome = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
    const sessionsDir = path.join(codexHome, "sessions");
    const scanDir = async (dir: string, depth: number): Promise<boolean> => {
      if (depth > 4) return false;
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isFile() && entry.name.includes(sessionId) && entry.name.endsWith(".jsonl")) {
          return true;
        }
        if (entry.isDirectory() && (await scanDir(full, depth + 1))) {
          return true;
        }
      }
      return false;
    };
    return await scanDir(sessionsDir, 0);
  }

  if (providerFamily === "opencode") {
    return sessionId.trim().length > 0;
  }

  return false;
}

/**
 * Reload a Paseo agent after returning from TUI.
 *
 * Paseo's `refresh_agent_request` strictly requires the provider's historical prompts
 * to prefix-match Paseo's stored prompt IDs. When the session previously went through
 * a Paseo Rewind (which forks Claude sessions with newly minted UUIDs), an interrupted
 * steer, or a TUI `/compact` / `/rewind`, Paseo responds with `historyDiverged: true`
 * and silently refuses to append ANY new TUI turns into Chat.
 *
 * When `historyDiverged` is detected and the provider's transcript is verified intact on
 * disk, we safely clear ONLY Paseo's stale timeline cache wrapper (`delete_agent_request`,
 * which never touches provider session files) and immediately re-import the exact same
 * provider session into the exact same workspace so Chat and TUI stay 100% in sync.
 */
export async function reloadOrResyncAgentFromTui(input: {
  paseo: PaseoApi;
  agentId: string;
  workspaceId?: string;
}): Promise<{
  ok: boolean;
  agentId: string;
  agentWorkspaceId?: string;
  provider?: string;
  imported: boolean;
  resynced: boolean;
  error?: string;
}> {
  const { paseo, agentId, workspaceId } = input;
  const persistedBefore = await readPersistedAgentRecord(agentId).catch(() => null);

  let refreshResult: { historyDiverged: boolean; timelineSize?: number } | null = null;
  try {
    refreshResult = await refreshAgentViaLocalDaemonWs(agentId);
  } catch {
    refreshResult = null;
  }

  if (!refreshResult) {
    try {
      const reloaded = await paseo.agents.ref(agentId).reload();
      return {
        ok: true,
        agentId,
        agentWorkspaceId:
          reloaded?.agent?.workspaceId ?? persistedBefore?.workspaceId ?? workspaceId,
        imported: false,
        resynced: false,
      };
    } catch (error) {
      return {
        ok: false,
        agentId,
        imported: false,
        resynced: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (!refreshResult.historyDiverged) {
    const refreshed = await paseo.agents.ref(agentId).refresh().catch(() => null);
    return {
      ok: true,
      agentId,
      agentWorkspaceId:
        refreshed?.agent?.workspaceId ?? persistedBefore?.workspaceId ?? workspaceId,
      imported: false,
      resynced: false,
    };
  }

  // History diverged: Paseo refused to sync new TUI turns into the old SQLite timeline.
  // Re-import the exact provider session into the exact workspace so Chat reflects the full TUI transcript.
  const persisted = (await readPersistedAgentRecord(agentId).catch(() => null)) ?? persistedBefore;
  const rawProvider =
    persisted?.persistence?.provider ??
    persisted?.runtimeInfo?.provider ??
    persisted?.provider ??
    null;
  const providerFamily = extractProviderFamily(rawProvider);
  const providerId = persisted?.provider ?? rawProvider ?? providerFamily;
  const sessionId =
    persisted?.persistence?.sessionId ??
    persisted?.runtimeInfo?.sessionId ??
    null;
  const nativeHandle = persisted?.persistence?.nativeHandle ?? null;
  const cwd = persisted?.cwd ?? null;
  const targetWorkspaceId = persisted?.workspaceId ?? workspaceId;

  const canResync =
    Boolean(sessionId) &&
    Boolean(cwd) &&
    (providerFamily === "claude" ||
      providerFamily === "codex" ||
      providerFamily === "pi" ||
      providerFamily === "omp" ||
      providerFamily === "opencode");

  if (canResync && sessionId && cwd) {
    const existsOnDisk = await providerSessionExistsOnDisk({
      providerFamily,
      sessionId,
      nativeHandle,
    });
    if (existsOnDisk) {
      const handleId =
        providerFamily === "pi" || providerFamily === "omp"
          ? nativeHandle || sessionId
          : sessionId;
      const deleted = await deleteAgentViaLocalDaemonWs(agentId);
      if (deleted) {
        await sleep(120);
        try {
          const imported = await importSessionViaLocalDaemonWs({
            provider: providerId,
            sessionId: handleId,
            cwd,
            workspaceId: targetWorkspaceId ?? undefined,
          });
          if (imported?.agentId) {
            // Preserve Paseo permission mode (e.g. bypassPermissions) and fall back to prior
            // model/thinking only if the freshly imported session did not resolve them.
            const importedSnap = await paseo.agents
              .ref(imported.agentId)
              .refresh()
              .catch(() => null);
            const importedAgent = importedSnap?.agent as
              | { model?: string | null; thinkingOptionId?: string | null; currentModeId?: string | null }
              | undefined;
            const prevModeId =
              persisted?.config?.modeId ??
              persisted?.runtimeInfo?.modeId ??
              persisted?.lastModeId ??
              persisted?.persistence?.metadata?.modeId ??
              null;
            const prevModel =
              persisted?.config?.model ??
              persisted?.runtimeInfo?.model ??
              persisted?.persistence?.metadata?.model ??
              null;
            const prevThinking =
              persisted?.config?.thinkingOptionId ??
              persisted?.persistence?.metadata?.thinkingOptionId ??
              null;
            const patch: Record<string, unknown> = {};
            if (prevModeId && importedAgent?.currentModeId !== prevModeId) {
              patch.modeId = prevModeId;
            }
            if (prevModel && !importedAgent?.model) {
              patch.model = prevModel;
            }
            if (prevThinking && !importedAgent?.thinkingOptionId) {
              patch.thinkingOptionId = prevThinking;
            }
            if (Object.keys(patch).length > 0) {
              await paseo.agents.ref(imported.agentId).setOptions(patch).catch(() => undefined);
            }

            return {
              ok: true,
              agentId: imported.agentId,
              agentWorkspaceId: imported.workspaceId ?? targetWorkspaceId ?? undefined,
              provider: providerFamily,
              imported: true,
              resynced: true,
            };
          }
        } catch {
          try {
            const paseoBin = await resolvePaseoCliBin();
            const { stdout } = await execFileAsync(
              paseoBin,
              ["agent", "import", handleId, "--provider", providerId, "--cwd", cwd, "--json"],
              { timeout: 25_000, maxBuffer: 2 * 1024 * 1024 },
            );
            const importedId = parseImportedAgentId(stdout);
            if (importedId) {
              return {
                ok: true,
                agentId: importedId,
                agentWorkspaceId: targetWorkspaceId ?? undefined,
                provider: providerFamily,
                imported: true,
                resynced: true,
              };
            }
          } catch {
            // Fall through
          }
        }
      }
    }
  }

  const refreshed = await paseo.agents.ref(agentId).refresh().catch(() => null);
  return {
    ok: true,
    agentId,
    agentWorkspaceId: refreshed?.agent?.workspaceId ?? targetWorkspaceId ?? undefined,
    imported: false,
    resynced: false,
  };
}

async function importSessionViaLocalDaemonWs(input: {
  provider: string;
  sessionId: string;
  cwd: string;
  workspaceId?: string;
}): Promise<{ agentId: string; workspaceId?: string } | null> {
  const target = await resolveLocalDaemonWsTarget();
  if (!target) return null;

  const requestId = `req_${randomUUID()}`;
  const clientId = `plugin-tui-import-${randomUUID().slice(0, 8)}`;

  return await new Promise<{ agentId: string; workspaceId?: string } | null>((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(target.url);
    } catch {
      resolve(null);
      return;
    }

    let settled = false;
    let sentImport = false;
    const finish = (err: Error | null, val: { agentId: string; workspaceId?: string } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => {
      if (sentImport) {
        finish(new DaemonSemanticImportError("Timed out waiting for daemon import response."), null);
      } else {
        finish(null, null);
      }
    }, 25_000);

    ws.addEventListener("open", () => {
      try {
        ws.send(
          JSON.stringify({
            type: "hello",
            clientId,
            clientType: "cli",
            protocolVersion: 1,
            ...(target.token ? { auth: { kind: "localCredential", token: target.token } } : {}),
          }),
        );
      } catch {
        finish(null, null);
      }
    });

    ws.addEventListener("message", (ev) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (data.type === "hello.rejected") {
        // Auth mismatch (e.g. password-protected daemon): let CLI fallback handle it.
        finish(null, null);
        return;
      }

      if (data.type !== "session" || !data.message || typeof data.message !== "object") {
        return;
      }

      const msg = data.message as Record<string, unknown>;
      const payload =
        msg.payload && typeof msg.payload === "object"
          ? (msg.payload as Record<string, unknown>)
          : null;

      if (!sentImport && msg.type === "status" && payload?.status === "server_info") {
        sentImport = true;
        try {
          ws.send(
            JSON.stringify({
              type: "session",
              message: {
                type: "import_agent_request",
                requestId,
                providerId: input.provider,
                providerHandleId: input.sessionId,
                cwd: input.cwd,
                ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
              },
            }),
          );
        } catch {
          finish(null, null);
        }
        return;
      }

      if (msg.type === "status" && payload?.requestId === requestId) {
        if (payload.status === "agent_resumed") {
          const agent =
            payload.agent && typeof payload.agent === "object"
              ? (payload.agent as Record<string, unknown>)
              : null;
          const agentId = typeof agent?.id === "string" ? agent.id : "";
          const agentWs = typeof agent?.workspaceId === "string" ? agent.workspaceId : undefined;
          if (agentId) {
            finish(null, { agentId, ...(agentWs ? { workspaceId: agentWs } : {}) });
          } else {
            finish(null, null);
          }
          return;
        }
        if (payload.status === "agent_create_failed") {
          const errMsg =
            typeof payload.error === "string" && payload.error
              ? payload.error
              : "Daemon rejected agent import.";
          finish(new DaemonSemanticImportError(errMsg), null);
          return;
        }
      }

      if (msg.type === "rpc_error" && msg.requestId === requestId) {
        const errMsg =
          typeof msg.error === "string"
            ? msg.error
            : typeof msg.message === "string"
              ? msg.message
              : "Daemon RPC error during agent import.";
        finish(new DaemonSemanticImportError(errMsg), null);
      }
    });

    ws.addEventListener("error", () => {
      finish(null, null);
    });

    ws.addEventListener("close", () => {
      finish(null, null);
    });
  });
}

export async function promoteTerminalSessionToChat(input: {
  paseo: PaseoApi;
  workspaceId?: string;
  terminalId: string;
}): Promise<{
  ok: boolean;
  agentId?: string;
  agentWorkspaceId?: string;
  provider?: string;
  imported?: boolean;
  error?: string;
}> {
  const { paseo, workspaceId, terminalId } = input;
  const termRef = paseo.terminals.ref(terminalId);
  const [term, captured, wsSnap] = await Promise.all([
    termRef.refresh().catch(() => null),
    termRef.capture({ stripAnsi: true }).catch(() => null),
    workspaceId ? paseo.workspaces.ref(workspaceId).refresh().catch(() => null) : Promise.resolve(null),
  ]);

  const cwd = term?.cwd || wsSnap?.workspaceDirectory || "";
  if (!cwd) {
    return {
      ok: false,
      error: "Could not determine working directory for this terminal.",
    };
  }

  const capturedText = extractCapturedText(captured);
  const detected = await detectTerminalSession(cwd, term?.name ?? "", capturedText);
  if (!detected) {
    return {
      ok: false,
      error: "No active Claude, Pi, or Codex CLI session was detected in this terminal.",
    };
  }

  // First check whether Paseo already has an active agent bound to this native sessionId
  // (preferring the current workspace, but also matching across workspaces sharing the same cwd
  // so Paseo never rejects with "Provider session is already imported").
  const activeBefore = await paseo.agents.list({ scope: "active" }).catch(() => ({ entries: [] }));
  const beforeIds = new Set(activeBefore.entries.map((e) => e.agent.id));

  const findBoundAgent = async (
    entries: typeof activeBefore.entries,
    preferWorkspaceId?: string,
  ): Promise<{ id: string; workspaceId?: string } | null> => {
    let crossWorkspaceMatch: { id: string; workspaceId?: string } | null = null;
    // Resolve every active agent's persisted session with bounded parallelism (each may fall back
    // to scanning $PASEO_HOME/agents/*), then apply the same in-order preference as before.
    const live = entries.filter((entry) => !entry.agent.archivedAt);
    const infos = await mapWithConcurrency(live, 8, (entry) =>
      resolveAgentTuiInfo(entry.agent, entry.agent.title ?? null).catch(() => null),
    );
    for (let i = 0; i < live.length; i++) {
      const entry = live[i]!;
      const info = infos[i];
      if (info?.sessionId && info.sessionId === detected.sessionId) {
        const match = {
          id: entry.agent.id,
          workspaceId: entry.agent.workspaceId ?? undefined,
        };
        if (!preferWorkspaceId || entry.agent.workspaceId === preferWorkspaceId) {
          return match;
        }
        if (!crossWorkspaceMatch) {
          crossWorkspaceMatch = match;
        }
      }
    }
    return crossWorkspaceMatch;
  };

  const existingMatch = await findBoundAgent(activeBefore.entries, workspaceId);
  if (existingMatch) {
    await termRef.kill().catch(() => undefined);
    await sleep(320);
    const synced = await reloadOrResyncAgentFromTui({
      paseo,
      agentId: existingMatch.id,
      workspaceId: existingMatch.workspaceId ?? workspaceId,
    });
    return {
      ok: synced.ok,
      agentId: synced.agentId,
      ...(synced.agentWorkspaceId ? { agentWorkspaceId: synced.agentWorkspaceId } : {}),
      provider: detected.provider,
      imported: synced.imported,
      ...(synced.error ? { error: synced.error } : {}),
    };
  }

  // Gracefully stop the CLI terminal so it flushes its latest session transcript and releases locks.
  await termRef.kill().catch(() => undefined);
  await sleep(320);

  // Prefer local daemon WebSocket import_agent_request so we can pin the exact `workspaceId`
  // (preventing shared-cwd workspaces from stealing the imported agent). Fall back to the
  // official `paseo agent import` CLI if local WS transport/auth is unavailable.
  try {
    let importedAgentId: string | null = null;
    let importedWorkspaceId: string | undefined;

    const wsImported = await importSessionViaLocalDaemonWs({
      provider: detected.provider,
      sessionId: detected.sessionId,
      cwd: detected.cwd,
      workspaceId,
    });
    if (wsImported) {
      importedAgentId = wsImported.agentId;
      importedWorkspaceId = wsImported.workspaceId;
    } else {
      const paseoBin = await resolvePaseoCliBin();
      const extraPath = [
        path.dirname(process.execPath),
        "/usr/local/bin",
        "/opt/homebrew/bin",
        path.join(os.homedir(), ".local", "bin"),
      ].join(path.delimiter);
      const mergedPath = process.env.PATH
        ? `${process.env.PATH}${path.delimiter}${extraPath}`
        : extraPath;

      const { stdout } = await execFileAsync(
        paseoBin,
        [
          "agent",
          "import",
          detected.sessionId,
          "--provider",
          detected.provider,
          "--cwd",
          detected.cwd,
          "--json",
        ],
        {
          timeout: 25_000,
          maxBuffer: 2 * 1024 * 1024,
          env: { ...process.env, PATH: mergedPath },
        },
      );
      importedAgentId = parseImportedAgentId(stdout);
    }
    if (!importedAgentId) {
      const activeAfter = await paseo.agents.list({ scope: "active" }).catch(() => ({ entries: [] }));
      const newlyAdded =
        activeAfter.entries.find(
          (e) =>
            !beforeIds.has(e.agent.id) &&
            !e.agent.archivedAt &&
            (!workspaceId || e.agent.workspaceId === workspaceId),
        ) ??
        activeAfter.entries.find(
          (e) => !beforeIds.has(e.agent.id) && !e.agent.archivedAt,
        );
      importedAgentId = newlyAdded?.agent.id ?? null;
      importedWorkspaceId = newlyAdded?.agent.workspaceId ?? undefined;
    }

    if (!importedAgentId) {
      return {
        ok: false,
        provider: detected.provider,
        error: `Imported ${detected.provider} session (${detected.sessionId.slice(0, 8)}) but could not resolve the new Paseo agent ID.`,
      };
    }

    if (!importedWorkspaceId) {
      const refreshed = await paseo.agents.ref(importedAgentId).refresh().catch(() => null);
      importedWorkspaceId = refreshed?.agent?.workspaceId ?? undefined;
    }

    return {
      ok: true,
      agentId: importedAgentId,
      ...(importedWorkspaceId ? { agentWorkspaceId: importedWorkspaceId } : {}),
      provider: detected.provider,
      imported: true,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : String(err);
    // Recovery if another workspace (or a concurrent click) already imported this exact provider session
    if (/already imported/i.test(message)) {
      const allAfter = await paseo.agents.list({ scope: "active" }).catch(() => ({ entries: [] }));
      const recovered = await findBoundAgent(allAfter.entries, workspaceId);
      if (recovered) {
        const synced = await reloadOrResyncAgentFromTui({
          paseo,
          agentId: recovered.id,
          workspaceId: recovered.workspaceId ?? workspaceId,
        });
        return {
          ok: synced.ok,
          agentId: synced.agentId,
          ...(synced.agentWorkspaceId ? { agentWorkspaceId: synced.agentWorkspaceId } : {}),
          provider: detected.provider,
          imported: synced.imported,
          ...(synced.error ? { error: synced.error } : {}),
        };
      }
    }
    return {
      ok: false,
      provider: detected.provider,
      error: `Failed to import ${detected.provider} session: ${message}`,
    };
  }
}
