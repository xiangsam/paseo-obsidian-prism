import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHandlerContext["paseo"];
import { execCommand } from "@getpaseo/plugin/server";
import type { AgentTuiInfo, TuiTarget } from "../shared/tui-contracts";

const REX_APP_PATH = "/Applications/Rex.app";

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function detectRexAvailable(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  return fileExists(REX_APP_PATH);
}

export async function resolveHerdrBin(): Promise<string | null> {
  const candidates = [
    process.env.HERDR_BIN?.trim(),
    path.join(os.homedir(), ".local", "bin", "herdr"),
    "/opt/homebrew/bin/herdr",
    "/usr/local/bin/herdr",
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }

  try {
    await execCommand("herdr", ["--version"], { timeout: 2500 });
    return "herdr";
  } catch {
    return null;
  }
}

function makeTabLabel(info: AgentTuiInfo): string {
  const base = info.title.replace(/\s+/g, " ").trim();
  const short = base.length > 26 ? `${base.slice(0, 25)}…` : base;
  return `${info.providerFamily}: ${short}`;
}

function extractPaneIdFromJson(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const direct =
      parsed.pane_id ??
      parsed.paneId ??
      (parsed.result as Record<string, unknown> | undefined)?.pane_id ??
      (parsed.result as Record<string, unknown> | undefined)?.paneId ??
      (parsed.tab as Record<string, unknown> | undefined)?.pane_id ??
      (parsed.tab as Record<string, unknown> | undefined)?.paneId ??
      (parsed.data as Record<string, unknown> | undefined)?.pane_id ??
      (parsed.data as Record<string, unknown> | undefined)?.paneId;
    if (typeof direct === "string" && direct.length > 0) return direct;
    // Deep scan for pane_id / paneId
    const stack: unknown[] = [parsed];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if ((key === "pane_id" || key === "paneId") && typeof value === "string" && value.length > 0) {
          return value;
        }
        if (value && typeof value === "object") stack.push(value);
      }
    }
  } catch {
    // Fallback regex if output includes leading text
    const match = trimmed.match(/"(?:pane_id|paneId)"\s*:\s*"([^"]+)"/);
    if (match?.[1]) return match[1];
  }
  return null;
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export async function launchTuiSession(input: {
  paseo: PaseoApi;
  workspaceId: string;
  info: AgentTuiInfo;
  target: TuiTarget;
  detachBeforeHandoff: boolean;
}): Promise<{
  ok: boolean;
  target: TuiTarget;
  terminalId?: string;
  commandLine?: string;
  message?: string;
  error?: string;
}> {
  const { paseo, workspaceId, info, target, detachBeforeHandoff } = input;

  if (!info.supported || !info.command || !info.commandLine) {
    return {
      ok: false,
      target,
      error:
        info.unsupportedReason === "no-session-id"
          ? `Agent has no persisted session ID yet. Send at least one message first.`
          : `Provider "${info.providerFamily}" does not have a supported interactive TUI resume command.`,
    };
  }

  // Release Paseo's live harness handle so the TUI has exclusive ownership of the session file.
  if (detachBeforeHandoff && info.status !== "closed") {
    try {
      await paseo.agents.ref(info.id).detach();
    } catch {
      // Best-effort detach; continue even if already closed.
    }
  }

  if (target === "paseo") {
    const terminal = await paseo.terminals.create({
      workspaceId,
      cwd: info.cwd,
      name: makeTabLabel(info),
      command: info.command,
      args: info.args,
    });
    return {
      ok: true,
      target: "paseo",
      terminalId: terminal.id,
      commandLine: info.commandLine,
      message: `Opened in Paseo Terminal (${info.providerFamily})`,
    };
  }

  if (target === "rex") {
    const hasRex = await detectRexAvailable();
    if (!hasRex) {
      return {
        ok: false,
        target: "rex",
        commandLine: info.commandLine,
        error: "Rex.app is not available on this host (requires macOS with /Applications/Rex.app).",
      };
    }

    await execCommand(
      "osascript",
      [
        "-e",
        "on run argv",
        "-e",
        'tell application "Rex"',
        "-e",
        "run command (item 1 of argv) at (item 2 of argv)",
        "-e",
        "activate",
        "-e",
        "end tell",
        "-e",
        "end run",
        "--",
        info.commandLine,
        info.cwd,
      ],
      { timeout: 10000 },
    );

    return {
      ok: true,
      target: "rex",
      commandLine: info.commandLine,
      message: `Opened in Rex (${info.providerFamily})`,
    };
  }

  // target === "herdr"
  const herdrBin = await resolveHerdrBin();
  if (!herdrBin) {
    return {
      ok: false,
      target: "herdr",
      commandLine: info.commandLine,
      error: "herdr CLI was not found on this host.",
    };
  }

  const label = makeTabLabel(info);
  const createTab = () =>
    execCommand(herdrBin, ["tab", "create", "--cwd", info.cwd, "--label", label, "--focus"], {
      timeout: 8000,
    });

  let stdout = "";
  try {
    const res = await createTab();
    stdout = res.stdout;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (process.platform === "darwin" && /server_not_running|not running/i.test(msg)) {
      await execCommand("open", ["-a", "Herdr"], { timeout: 5000 }).catch(() => undefined);
      await sleep(1600);
      const retry = await createTab();
      stdout = retry.stdout;
    } else {
      return {
        ok: false,
        target: "herdr",
        commandLine: info.commandLine,
        error: `Herdr is not running or rejected tab creation: ${msg}`,
      };
    }
  }

  const paneId = extractPaneIdFromJson(stdout);
  if (!paneId) {
    return {
      ok: false,
      target: "herdr",
      commandLine: info.commandLine,
      error: "Created Herdr tab, but could not parse pane_id to run the resume command.",
    };
  }

  await execCommand(herdrBin, ["pane", "run", paneId, info.command, ...info.args], {
    timeout: 8000,
  });

  if (process.platform === "darwin") {
    await execCommand("open", ["-a", "Herdr"], { timeout: 4000 }).catch(() => undefined);
  }

  return {
    ok: true,
    target: "herdr",
    commandLine: info.commandLine,
    message: `Opened in Herdr (${info.providerFamily})`,
  };
}
