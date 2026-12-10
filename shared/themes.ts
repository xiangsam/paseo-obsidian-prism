import type { PluginThemeColors } from "@getpaseo/plugin";

export type ObsidianPrismThemeId =
  | "obsidian-prism"
  | "obsidian-midnight"
  | "obsidian-warm"
  | "obsidian-crystal"
  | "obsidian-alabaster";

export interface ObsidianPrismPreset {
  readonly id: ObsidianPrismThemeId;
  readonly appearance: "dark" | "light";
  readonly colors: PluginThemeColors;
  readonly prismSpectrum: readonly [string, string, string, string];
  readonly specularEdge: string;
  readonly barGradient: string;
  readonly barGlow: string;
}

/**
 * Five core palettes inspired by Obsidian Prism (https://github.com/RMvdesi/obsidian-prism),
 * tuned to satisfy Paseo's WCAG contrast floors across sidebar, surface, and tertiary tokens.
 */
export const OBSIDIAN_PRISM_PRESETS: readonly ObsidianPrismPreset[] = [
  {
    id: "obsidian-prism",
    appearance: "dark",
    colors: {
      background: "#0B0B0E",
      foreground: "#F2F2F5",
      raised: "#141418",
      control: "#1C1C22",
      border: "#1A1C24",
      accent: "#669DF6",
      mutedForeground: "#8A8A98",
      ring: "#5A657E",
      sidebar: "#09090B",
      sidebarHover: "#171920",
      sidebarSelected: "#222633",
      surface3: "#252936",
      surface4: "#32384A",
      foregroundExtraMuted: "#737788",
    },
    prismSpectrum: ["#4285F4", "#9B72CB", "#EA4335", "#FBBC04"],
    specularEdge: "rgba(255, 255, 255, 0.11)",
    barGradient: "linear-gradient(180deg, #5CC6FC, #3186FF)",
    barGlow: "0 0 9px rgba(92, 198, 252, 0.65), 0 0 3px rgba(255, 255, 255, 0.35)",
  },
  {
    id: "obsidian-midnight",
    appearance: "dark",
    colors: {
      background: "#15171F",
      foreground: "#F2F3F6",
      raised: "#1B1D26",
      control: "#242630",
      border: "#252734",
      accent: "#5A84D8",
      mutedForeground: "#9A9DAE",
      ring: "#5F657A",
      sidebar: "#11131B",
      sidebarHover: "#191B24",
      sidebarSelected: "#222430",
      surface3: "#323442",
      surface4: "#444656",
      foregroundExtraMuted: "#7E8194",
    },
    prismSpectrum: ["#5A84D8", "#8F74C9", "#D86A60", "#E2B25C"],
    specularEdge: "rgba(255, 255, 255, 0.11)",
    barGradient: "linear-gradient(180deg, #749CE8, #446EC4)",
    barGlow: "0 0 8px rgba(90, 132, 216, 0.52), 0 0 3px rgba(255, 255, 255, 0.28)",
  },
  {
    id: "obsidian-warm",
    appearance: "dark",
    colors: {
      background: "#141413",
      foreground: "#F2EFE9",
      raised: "#1B1A18",
      control: "#22201D",
      border: "#24221E",
      accent: "#D97757",
      mutedForeground: "#A39E93",
      ring: "#7A7166",
      sidebar: "#10100F",
      sidebarHover: "#1D1B18",
      sidebarSelected: "#282520",
      surface3: "#2B2824",
      surface4: "#3A3630",
      foregroundExtraMuted: "#7E786E",
    },
    prismSpectrum: ["#D97757", "#F0A37E", "#F6BD60", "#E59377"],
    specularEdge: "rgba(255, 248, 236, 0.10)",
    barGradient: "linear-gradient(180deg, #F0A37E, #D97757)",
    barGlow: "0 0 9px rgba(217, 119, 87, 0.62), 0 0 3px rgba(255, 243, 234, 0.28)",
  },
  {
    id: "obsidian-crystal",
    appearance: "light",
    colors: {
      background: "#F4F7FB",
      foreground: "#0F172A",
      raised: "#FFFFFF",
      control: "#E9EFF8",
      border: "#DCE3EE",
      accent: "#2563EB",
      mutedForeground: "#4B5B73",
      ring: "#64748B",
      sidebar: "#E8EEF6",
      sidebarHover: "#D9E3F0",
      sidebarSelected: "#C7D5E8",
      surface3: "#D5E0F0",
      surface4: "#C0D0E6",
      foregroundExtraMuted: "#5F6F87",
    },
    prismSpectrum: ["#2563EB", "#7C3AED", "#EA4335", "#D97706"],
    specularEdge: "rgba(255, 255, 255, 0.92)",
    barGradient: "linear-gradient(180deg, #2563EB, #4F46E5)",
    barGlow: "0 0 8px rgba(37, 99, 235, 0.48)",
  },
  {
    id: "obsidian-alabaster",
    appearance: "light",
    colors: {
      background: "#F6F4EE",
      foreground: "#1C1814",
      raised: "#FFFFFF",
      control: "#EFECE3",
      border: "#DFD8CA",
      accent: "#C25934",
      mutedForeground: "#574F45",
      ring: "#7A6F62",
      sidebar: "#EBE6DC",
      sidebarHover: "#DDD6C8",
      sidebarSelected: "#CBC2B0",
      surface3: "#DFD9CC",
      surface4: "#CCC4B4",
      foregroundExtraMuted: "#6B6155",
    },
    prismSpectrum: ["#C25934", "#EA580C", "#D97706", "#9A3412"],
    specularEdge: "rgba(255, 252, 246, 0.94)",
    barGradient: "linear-gradient(180deg, #D97757, #B54D28)",
    barGlow: "0 0 8px rgba(194, 89, 52, 0.45)",
  },
];
