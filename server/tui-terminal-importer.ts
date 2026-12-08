import { execFile } from "node:child_process";
import { access, open, readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { resolveAgentTuiInfo } from "./tui-session-resolver";

const execFileAsync = promisify(execFile);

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
    for (const file of files) {
      if (!file.endsWith(".jsonl") || file.startsWith("agent-")) continue;
      const full = path.join(dir, file);
      const st = await stat(full).catch(() => null);
      if (!st || !st.isFile() || st.size === 0) continue;
      const sessionId = file.slice(0, -".jsonl".length);
      if (!/^[0-9a-f-]{16,64}$/i.test(sessionId)) continue;
      results.push({
        provider: "claude",
        sessionId,
        cwd: normCwd,
        mtimeMs: st.mtimeMs,
        source: "recent-disk",
      });
    }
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
    for (const file of files) {
      if (!file.endsWith(".jsonl")) continue;
      const full = path.join(dir, file);
      const st = await stat(full).catch(() => null);
      if (!st || !st.isFile() || st.size === 0) continue;
      withStats.push({ file, full, mtimeMs: st.mtimeMs });
    }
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
          const files = await readdir(dDir).catch(() => []);
          for (const f of files) {
            if (!f.endsWith(".jsonl")) continue;
            const full = path.join(dDir, f);
            const st = await stat(full).catch(() => null);
            if (st?.isFile() && st.size > 0) {
              filePaths.push({ full, mtimeMs: st.mtimeMs });
            }
          }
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
    for (const entry of entries) {
      if (entry.agent.archivedAt) continue;
      const info = await resolveAgentTuiInfo(entry.agent, entry.agent.title ?? null).catch(() => null);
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
    await sleep(250);
    await paseo.agents.ref(existingMatch.id).reload().catch(() => undefined);
    return {
      ok: true,
      agentId: existingMatch.id,
      ...(existingMatch.workspaceId ? { agentWorkspaceId: existingMatch.workspaceId } : {}),
      provider: detected.provider,
      imported: false,
    };
  }

  // Gracefully stop the CLI terminal so it flushes its latest session transcript and releases locks.
  await termRef.kill().catch(() => undefined);
  await sleep(320);

  // Import the native CLI session into Paseo via the official paseo CLI.
  const paseoBin = await resolvePaseoCliBin();
  const extraPath = [
    path.dirname(process.execPath),
    "/usr/local/bin",
    "/opt/homebrew/bin",
    path.join(os.homedir(), ".local", "bin"),
  ].join(path.delimiter);
  const mergedPath = process.env.PATH ? `${process.env.PATH}${path.delimiter}${extraPath}` : extraPath;
  try {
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

    let importedAgentId = parseImportedAgentId(stdout);
    let importedWorkspaceId: string | undefined;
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
        await paseo.agents.ref(recovered.id).reload().catch(() => undefined);
        return {
          ok: true,
          agentId: recovered.id,
          ...(recovered.workspaceId ? { agentWorkspaceId: recovered.workspaceId } : {}),
          provider: detected.provider,
          imported: false,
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
