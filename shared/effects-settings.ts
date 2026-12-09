import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const AmbientIntensitySchema = z.enum(["off", "subtle", "balanced", "vivid"]);
export type AmbientIntensity = z.infer<typeof AmbientIntensitySchema>;

export const FontPresetSchema = z.enum(["off", "obsidian", "editorial", "mono"]);
export type FontPreset = z.infer<typeof FontPresetSchema>;

export const TuiTargetSchema = z.enum(["paseo", "rex", "herdr"]);
export type TuiTarget = z.infer<typeof TuiTargetSchema>;

export const PaseoPlacementSchema = z.enum(["focused", "beside"]);
export type PaseoPlacement = z.infer<typeof PaseoPlacementSchema>;

export const ObsidianPrismEffectsSchema = z.object({
  effectsEnabled: z.boolean().default(true),
  topRibbon: z.boolean().default(false),
  ambientIntensity: AmbientIntensitySchema.default("balanced"),
  animatedPrism: z.boolean().default(true),
  softDividers: z.boolean().default(true),
  compactThinking: z.boolean().default(true),
  glassBlur: z.boolean().default(true),
  prismFocus: z.boolean().default(true),
  sidebarPolish: z.boolean().default(true),
  compactSidebar: z.boolean().default(true),
  sidebarHarnessIcons: z.boolean().default(true),
  composerPolish: z.boolean().default(true),
  smoothTransitions: z.boolean().default(true),
  fontPreset: FontPresetSchema.default("obsidian"),
  codeLigatures: z.boolean().default(true),
  tuiHandoff: z.boolean().default(true),
  tuiDefaultTarget: TuiTargetSchema.default("paseo"),
  tuiPaseoPlacement: PaseoPlacementSchema.default("focused"),
  tuiCancelRunningBeforeHandoff: z.boolean().default(true),
});

export type ObsidianPrismEffectsSettings = z.infer<typeof ObsidianPrismEffectsSchema>;

export const DEFAULT_EFFECTS_SETTINGS: ObsidianPrismEffectsSettings =
  ObsidianPrismEffectsSchema.parse({});

export const obsidianPrismEffectsSettings = defineSettings({
  id: "effects",
  scope: "host",
  version: 5,
  schema: ObsidianPrismEffectsSchema,
  migrate(values) {
    if (!values || typeof values !== "object") return DEFAULT_EFFECTS_SETTINGS;
    return ObsidianPrismEffectsSchema.parse(values);
  },
});
