import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import {
  PaseoPlacementSchema,
  TuiTargetSchema,
  type PaseoPlacement,
  type TuiTarget,
} from "./effects-settings";

export { PaseoPlacementSchema, TuiTargetSchema, type PaseoPlacement, type TuiTarget };

export const AgentTuiInfoSchema = z.object({
  id: z.string(),
  title: z.string(),
  provider: z.string(),
  providerFamily: z.string(),
  model: z.string().nullable(),
  status: z.string(),
  cwd: z.string(),
  sessionId: z.string().nullable(),
  nativeHandle: z.string().nullable(),
  supported: z.boolean(),
  command: z.string().nullable(),
  args: z.array(z.string()),
  commandLine: z.string().nullable(),
  unsupportedReason: z.string().nullable(),
});

export type AgentTuiInfo = z.infer<typeof AgentTuiInfoSchema>;

export const inspectWorkspaceAgentsRpc = defineRpc({
  name: "obsidian-prism.tui-inspect-agents",
  input: z.object({
    workspaceId: z.string().min(1),
  }),
  output: z.object({
    hostPlatform: z.string(),
    hasRex: z.boolean(),
    hasHerdr: z.boolean(),
    agents: z.array(AgentTuiInfoSchema),
  }),
});

export const TuiConflictReasonSchema = z.enum(["agent-running", "terminal-busy"]);
export type TuiConflictReason = z.infer<typeof TuiConflictReasonSchema>;

export const handoffToTuiRpc = defineRpc({
  name: "obsidian-prism.tui-handoff",
  input: z.object({
    workspaceId: z.string().min(1),
    agentId: z.string().min(1),
    target: TuiTargetSchema.optional(),
    force: z.boolean().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    target: TuiTargetSchema,
    terminalId: z.string().optional(),
    commandLine: z.string().optional(),
    message: z.string().optional(),
    conflict: z.boolean().optional(),
    conflictReason: TuiConflictReasonSchema.optional(),
    error: z.string().optional(),
  }),
});

export const syncAgentFromTuiRpc = defineRpc({
  name: "obsidian-prism.tui-sync-back",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    agentId: z.string().optional(),
    resynced: z.boolean().optional(),
    error: z.string().optional(),
  }),
});

export const returnToChatRpc = defineRpc({
  name: "obsidian-prism.tui-return-to-chat",
  input: z.object({
    terminalId: z.string().min(1),
    agentId: z.string().optional(),
    workspaceId: z.string().optional(),
    force: z.boolean().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    agentId: z.string().optional(),
    agentWorkspaceId: z.string().optional(),
    provider: z.string().optional(),
    imported: z.boolean().optional(),
    resynced: z.boolean().optional(),
    conflict: z.boolean().optional(),
    conflictReason: TuiConflictReasonSchema.optional(),
    error: z.string().optional(),
  }),
});

export const listActiveHandoffsRpc = defineRpc({
  name: "obsidian-prism.tui-list-active",
  input: z.object({
    workspaceId: z.string().min(1),
  }),
  output: z.object({
    mappings: z.array(
      z.object({
        terminalId: z.string(),
        agentId: z.string(),
      }),
    ),
  }),
});
