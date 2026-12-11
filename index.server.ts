import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  DEFAULT_EFFECTS_SETTINGS,
  obsidianPrismEffectsSettings,
  type ObsidianPrismEffectsSettings,
} from "./shared/effects-settings";
import {
  handoffToTuiRpc,
  inspectWorkspaceAgentsRpc,
  listActiveHandoffsRpc,
  returnToChatRpc,
  syncAgentFromTuiRpc,
} from "./shared/tui-contracts";
import { detectRexAvailable, launchTuiSession, resolveHerdrBin } from "./server/tui-launcher";
import { resolveAgentTuiInfo, resolveSingleAgentTuiInfo } from "./server/tui-session-resolver";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import {
  promoteTerminalSessionToChat,
  reloadOrResyncAgentFromTui,
} from "./server/tui-terminal-importer";

type PaseoApi = PluginHandlerContext["paseo"];

const SPINNER_OR_ACTIVE_RE =
  /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]|\b(?:esc to interrupt|ctrl\+c to cancel|thinking…|working…|running tool)\b/i;

function extractCaptureText(capture: unknown): string {
  if (!capture || typeof capture !== "object") return "";
  const rec = capture as Record<string, unknown>;
  if (typeof rec.text === "string") return rec.text;
  if (typeof rec.output === "string") return rec.output;
  if (Array.isArray(rec.lines)) return rec.lines.join("\n");
  return "";
}

async function detectTerminalActivelyWriting(
  paseo: PaseoApi,
  terminalId: string,
): Promise<boolean> {
  try {
    const ref = paseo.terminals.ref(terminalId);
    const first = extractCaptureText(await ref.capture({ stripAnsi: true }));
    const tailLines = first
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-6)
      .join("\n");
    if (SPINNER_OR_ACTIVE_RE.test(tailLines)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 300));
    const second = extractCaptureText(await ref.capture({ stripAnsi: true }));
    return Boolean(first && second && second !== first);
  } catch {
    return false;
  }
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(obsidianPrismEffectsSettings);
  const terminalToAgent = new Map<string, { workspaceId: string; agentId: string }>();

  async function readSettings(): Promise<ObsidianPrismEffectsSettings> {
    const state = await settings.read();
    return state.status === "ready" ? state.values : DEFAULT_EFFECTS_SETTINGS;
  }

  server.handle(inspectWorkspaceAgentsRpc, async ({ workspaceId }, { paseo }) => {
    const [listResult, hasRex, herdrBin] = await Promise.all([
      paseo.agents.list({ scope: "active" }),
      detectRexAvailable(),
      resolveHerdrBin(),
    ]);

    const activeEntries = listResult.entries.filter(
      (entry) => !entry.agent.archivedAt && entry.agent.workspaceId === workspaceId,
    );

    const agents = await Promise.all(
      activeEntries.map((entry) =>
        resolveAgentTuiInfo(entry.agent, entry.agent.title ?? null),
      ),
    );

    return {
      hostPlatform: process.platform,
      hasRex,
      hasHerdr: Boolean(herdrBin),
      agents,
    };
  });

  server.handle(handoffToTuiRpc, async ({ workspaceId, agentId, target, force }, { paseo }) => {
    const currentSettings = await readSettings();
    const resolvedTarget = target ?? currentSettings.tuiDefaultTarget;

    const info = await resolveSingleAgentTuiInfo(paseo, agentId);
    if (!info) {
      return {
        ok: false,
        target: resolvedTarget,
        error: `Agent "${agentId}" not found on this host.`,
      };
    }

    // Concurrent-write guard: warn before detaching an actively generating Chat turn
    if (
      !force &&
      (info.status === "running" || info.status === "initializing")
    ) {
      return {
        ok: false,
        target: resolvedTarget,
        conflict: true,
        conflictReason: "agent-running" as const,
        error:
          "Agent Chat is actively generating a reply. Wait for it to finish, or click again to force switch to TUI.",
      };
    }

    try {
      const result = await launchTuiSession({
        paseo,
        workspaceId,
        info,
        target: resolvedTarget,
        detachBeforeHandoff: currentSettings.tuiCancelRunningBeforeHandoff,
      });
      if (result.ok && result.target === "paseo" && result.terminalId) {
        terminalToAgent.set(result.terminalId, { workspaceId, agentId });
      }
      return result;
    } catch (error) {
      return {
        ok: false,
        target: resolvedTarget,
        commandLine: info.commandLine ?? undefined,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(syncAgentFromTuiRpc, async ({ agentId }, { paseo }) => {
    const res = await reloadOrResyncAgentFromTui({ paseo, agentId });
    return {
      ok: res.ok,
      agentId: res.agentId,
      resynced: res.resynced,
      ...(res.error ? { error: res.error } : {}),
    };
  });

  server.handle(returnToChatRpc, async ({ terminalId, agentId, workspaceId, force }, { paseo }) => {
    const mapped = terminalToAgent.get(terminalId);
    const resolvedAgentId = agentId ?? mapped?.agentId;

    // Concurrent-write guard: detect if the terminal CLI is still actively outputting
    if (!force) {
      const terminalBusy = await detectTerminalActivelyWriting(paseo, terminalId);
      if (terminalBusy) {
        return {
          ok: false,
          ...(resolvedAgentId ? { agentId: resolvedAgentId } : {}),
          conflict: true,
          conflictReason: "terminal-busy" as const,
          error:
            "Terminal CLI is actively writing output. Wait for it to finish, or click again to force switch to Chat.",
        };
      }
    }

    terminalToAgent.delete(terminalId);

    // Case 1: Terminal was originally handed off from an existing Paseo Chat agent
    if (resolvedAgentId) {
      try {
        await paseo.terminals.ref(terminalId).kill();
        await new Promise((r) => setTimeout(r, 320));
      } catch {
        // Terminal may already have exited; proceed with reloading the agent session.
      }
      const res = await reloadOrResyncAgentFromTui({
        paseo,
        agentId: resolvedAgentId,
        workspaceId: workspaceId ?? mapped?.workspaceId,
      });
      return {
        ok: res.ok,
        agentId: res.agentId,
        ...(res.agentWorkspaceId ? { agentWorkspaceId: res.agentWorkspaceId } : {}),
        ...(res.provider ? { provider: res.provider } : {}),
        imported: res.imported,
        resynced: res.resynced,
        ...(res.error ? { error: res.error } : {}),
      };
    }

    // Case 2: Terminal was started directly (e.g. user ran claude/pi/codex in terminal)
    // Detect & import the live CLI session into Paseo Chat without touching plain shells!
    return promoteTerminalSessionToChat({
      paseo,
      workspaceId: workspaceId ?? mapped?.workspaceId,
      terminalId,
    });
  });

  server.handle(listActiveHandoffsRpc, async ({ workspaceId }) => {
    const mappings: Array<{ terminalId: string; agentId: string }> = [];
    for (const [terminalId, entry] of terminalToAgent.entries()) {
      if (entry.workspaceId === workspaceId) {
        mappings.push({ terminalId, agentId: entry.agentId });
      }
    }
    return { mappings };
  });

  return () => {
    terminalToAgent.clear();
  };
}
