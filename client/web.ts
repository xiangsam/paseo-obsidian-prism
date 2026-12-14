import { Platform } from "react-native";
import type { ObsidianPrismEffectsSettings } from "../shared/effects-settings";
import { SIDEBAR_HARNESS_ICON_CSS } from "./sidebar-harness-icons";
import {
  OBSIDIAN_PRISM_PRESETS,
  type ObsidianPrismPreset,
  type ObsidianPrismThemeId,
} from "../shared/themes";

// Minimal ambient DOM types so this plugin typechecks cleanly without "DOM" in tsconfig.json.
interface MinimalStyleElement {
  id: string;
  textContent: string | null;
  remove(): void;
}

interface MinimalElement {
  dataset: Record<string, string | undefined>;
  style: { getPropertyValue(name: string): string };
  firstElementChild: MinimalElement | null;
  lastElementChild: MinimalElement | null;
  previousElementSibling: MinimalElement | null;
  nextElementSibling: MinimalElement | null;
  parentElement: MinimalElement | null;
  tagName?: string;
  isConnected?: boolean;
  childElementCount?: number;
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
  closest?(selector: string): MinimalElement | null;
  querySelector?(selector: string): MinimalElement | null;
  querySelectorAll?(selector: string): ArrayLike<MinimalElement>;
  contains?(other: unknown): boolean;
}

interface MinimalFocusEvent {
  target: unknown;
  relatedTarget: unknown;
  key?: string;
}

interface MinimalComputedStyle {
  getPropertyValue(name: string): string;
  backgroundColor: string;
  borderTopWidth?: string;
  borderRightWidth?: string;
  borderBottomWidth?: string;
  borderLeftWidth?: string;
  borderTopStyle?: string;
  borderRightStyle?: string;
  borderBottomStyle?: string;
  borderLeftStyle?: string;
  borderTopColor?: string;
  borderRightColor?: string;
  borderBottomColor?: string;
  borderLeftColor?: string;
  borderTopLeftRadius?: string;
  borderBottomLeftRadius?: string;
}

interface MinimalDocument {
  documentElement: MinimalElement;
  body: MinimalElement | null;
  head: MinimalElement & { append(node: MinimalStyleElement): void };
  activeElement: MinimalElement | null;
  hidden?: boolean;
  getElementById(id: string): MinimalStyleElement | MinimalElement | null;
  querySelector(selector: string): MinimalElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalElement>;
  createElement(tag: "style"): MinimalStyleElement;
  addEventListener(type: string, cb: (event: MinimalFocusEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, cb: (event: MinimalFocusEvent) => void, capture?: boolean): void;
}

interface MinimalMutationRecord {
  type?: string;
  target: MinimalElement | null;
  addedNodes?: ArrayLike<MinimalElement>;
  removedNodes?: ArrayLike<MinimalElement>;
}

interface MinimalMutationObserver {
  observe(
    target: MinimalElement,
    options: {
      childList?: boolean;
      subtree?: boolean;
      attributes?: boolean;
      characterData?: boolean;
      attributeFilter?: string[];
    },
  ): void;
  disconnect(): void;
}

interface MinimalMediaQueryList {
  addEventListener(type: "change", cb: () => void): void;
  removeEventListener(type: "change", cb: () => void): void;
}

declare const document: MinimalDocument | undefined;
declare const getComputedStyle: ((el: MinimalElement) => MinimalComputedStyle) | undefined;
declare const MutationObserver:
  | (new (cb: (records: readonly MinimalMutationRecord[]) => void) => MinimalMutationObserver)
  | undefined;
declare const matchMedia: ((query: string) => MinimalMediaQueryList) | undefined;
declare const requestAnimationFrame: ((cb: () => void) => number) | undefined;
declare const cancelAnimationFrame: ((id: number) => void) | undefined;
declare const requestIdleCallback:
  | ((cb: () => void, options?: { timeout?: number }) => number)
  | undefined;
declare const cancelIdleCallback: ((id: number) => void) | undefined;
declare const setTimeout: ((cb: () => void, ms: number) => number) | undefined;
declare const clearTimeout: ((id: number) => void) | undefined;

const STYLE_ELEMENT_ID = "paseo-obsidian-prism-web-effects";

function parseRgbChannels(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "transparent" || trimmed === "rgba(0, 0, 0, 0)") return null;

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      return [
        Number.parseInt(hex[0] + hex[0], 16),
        Number.parseInt(hex[1] + hex[1], 16),
        Number.parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16),
      ];
    }
    return null;
  }

  const rgbMatch = /^rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)/.exec(trimmed);
  if (!rgbMatch) return null;
  const r = Number(rgbMatch[1]);
  const g = Number(rgbMatch[2]);
  const b = Number(rgbMatch[3]);
  if (![r, g, b].every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) return null;
  return [r, g, b];
}

function normalizeColorToHex(raw: string | null | undefined): string | null {
  const rgb = parseRgbChannels(raw);
  if (!rgb) return null;
  return `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

function isBrightRedColor(raw: string | null | undefined): boolean {
  const rgb = parseRgbChannels(raw);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return r >= 165 && r - g >= 60 && r - b >= 60;
}

function buildPresetCssVariables(preset: ObsidianPrismPreset): string {
  const { colors, prismSpectrum, specularEdge, barGradient, barGlow, appearance } = preset;
  const isDark = appearance === "dark";
  const isMidnight = preset.id === "obsidian-midnight";
  const accent = colors.accent ?? colors.foreground;
  const glassBase = colors.raised;
  const shadow = isDark
    ? "0 18px 44px -14px rgba(0, 0, 0, 0.62), 0 2px 10px -2px rgba(0, 0, 0, 0.36)"
    : "0 14px 36px -12px rgba(15, 23, 42, 0.14), 0 2px 6px -2px rgba(15, 23, 42, 0.06)";
  const composerShadow = isDark
    ? "0 14px 36px -14px rgba(0, 0, 0, 0.64), 0 2px 8px -2px rgba(0, 0, 0, 0.36)"
    : "0 10px 28px -12px rgba(15, 23, 42, 0.12), 0 2px 6px -2px rgba(15, 23, 42, 0.05)";
  const specularSoft = isDark ? "rgba(255, 255, 255, 0.08)" : specularEdge;
  const specularStrong = isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.94)";
  const sheenTop = isDark ? "rgba(255, 255, 255, 0.032)" : "rgba(255, 255, 255, 0.62)";
  const glassRim = isDark ? "rgba(255, 255, 255, 0.072)" : "rgba(15, 23, 42, 0.088)";
  const glassRimSubtle = isDark ? "rgba(255, 255, 255, 0.056)" : "rgba(15, 23, 42, 0.072)";
  const pillRing = isDark ? "rgba(255, 255, 255, 0.062)" : "rgba(15, 23, 42, 0.085)";
  const pillShadow = isDark ? "rgba(0, 0, 0, 0.52)" : "rgba(15, 23, 42, 0.10)";
  const chipBg = isDark ? "rgba(255, 255, 255, 0.032)" : "rgba(15, 23, 42, 0.034)";
  const chipHover = isDark ? "rgba(255, 255, 255, 0.068)" : "rgba(15, 23, 42, 0.068)";
  const chipBorder = isDark ? "rgba(255, 255, 255, 0.065)" : "rgba(15, 23, 42, 0.09)";
  const borderHover = isDark ? "rgba(255, 255, 255, 0.125)" : "rgba(15, 23, 42, 0.18)";
  const hairline = isDark ? "rgba(218, 224, 240, 0.078)" : "rgba(15, 23, 42, 0.085)";
  const hairlineSubtle = isDark ? "rgba(218, 224, 240, 0.048)" : "rgba(15, 23, 42, 0.055)";
  const glassFloatBg = `color-mix(in srgb, ${glassBase} ${isDark ? "62%" : "74%"}, transparent)`;
  const pillGlassBg = `color-mix(in srgb, ${colors.control} ${isDark ? "44%" : "78%"}, transparent)`;
  const pillGlassHover = `color-mix(in srgb, ${colors.control} ${isDark ? "62%" : "88%"}, transparent)`;
  const pillSheen = isDark ? "rgba(255, 255, 255, 0.045)" : "rgba(255, 255, 255, 0.65)";
  const pillGlassRim = isDark ? "rgba(255, 255, 255, 0.09)" : "rgba(15, 23, 42, 0.085)";
  const composerGlassBg = `color-mix(in srgb, ${glassBase} ${isDark ? "72%" : "82%"}, transparent)`;
  const bubbleUserBg = `color-mix(in srgb, ${colors.surface3 ?? colors.control} ${isDark ? "44%" : "56%"}, transparent)`;
  const bubbleAsstBg = `color-mix(in srgb, ${glassBase} ${isDark ? "56%" : "78%"}, transparent)`;
  const sidebarActiveBg = `color-mix(in srgb, ${colors.sidebarSelected ?? colors.control} ${isDark ? "56%" : "72%"}, transparent)`;
  const stopBg = isDark
    ? preset.id === "obsidian-warm"
      ? "linear-gradient(180deg, #BA6254, #9E4E42)"
      : isMidnight
        ? "linear-gradient(180deg, #C45764, #A64350)"
        : "linear-gradient(180deg, #C0605C, #A44B48)"
    : preset.id === "obsidian-alabaster"
      ? "linear-gradient(180deg, #C25347, #AA4338)"
      : "linear-gradient(180deg, #CF5A55, #B84742)";
  const stopHover = isDark
    ? preset.id === "obsidian-warm"
      ? "linear-gradient(180deg, #C96E60, #AD584B)"
      : isMidnight
        ? "linear-gradient(180deg, #D26471, #B44D5B)"
        : "linear-gradient(180deg, #CE6C68, #B25552)"
    : preset.id === "obsidian-alabaster"
      ? "linear-gradient(180deg, #CE5E52, #B64D42)"
      : "linear-gradient(180deg, #DA6560, #C3514C)";
  const stopBorder = isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.10)";
  const stopBorderHover = isDark ? "rgba(255, 255, 255, 0.22)" : "rgba(15, 23, 42, 0.16)";
  const stopFg = isDark ? "#F5EAEA" : "#FFFBF8";
  const stopGlow = isDark ? "rgba(192, 96, 92, 0.42)" : "rgba(184, 71, 66, 0.28)";
  const shimmerBase = isDark ? "rgba(196, 202, 218, 0.50)" : "rgba(75, 91, 115, 0.54)";
  const shimmerPeak = isDark ? "rgba(255, 255, 255, 0.96)" : "rgba(15, 23, 42, 0.96)";
  const monogramFg = isDark ? "rgba(186, 198, 222, 0.72)" : "rgba(71, 85, 105, 0.76)";
  const heroTitleGrad = isDark
    ? preset.id === "obsidian-warm"
      ? "linear-gradient(180deg, #FAF7F0 0%, rgba(226, 218, 206, 0.72) 100%)"
      : "linear-gradient(180deg, #F8FAFF 0%, rgba(208, 219, 242, 0.72) 100%)"
    : preset.id === "obsidian-alabaster"
      ? "linear-gradient(180deg, #1E1B18 0%, rgba(78, 70, 62, 0.78) 100%)"
      : "linear-gradient(180deg, #0F172A 0%, rgba(51, 65, 85, 0.78) 100%)";
  const stageGlowA = isDark
    ? `color-mix(in srgb, ${prismSpectrum[0]} 10%, transparent)`
    : `color-mix(in srgb, ${prismSpectrum[0]} 9%, transparent)`;
  const stageGlowB = isDark
    ? `color-mix(in srgb, ${prismSpectrum[2]} 8%, transparent)`
    : `color-mix(in srgb, ${prismSpectrum[2]} 7%, transparent)`;
  const inlineCodeBg = isDark
    ? preset.id === "obsidian-warm"
      ? "rgba(217, 119, 87, 0.13)"
      : isMidnight
        ? "rgba(90, 132, 216, 0.11)"
        : "rgba(102, 157, 246, 0.115)"
    : preset.id === "obsidian-alabaster"
      ? "rgba(194, 89, 52, 0.085)"
      : "rgba(37, 99, 235, 0.08)";
  const inlineCodeFg = isDark
    ? preset.id === "obsidian-warm"
      ? "#F3B594"
      : isMidnight
        ? "#A3BEF2"
        : "#9EC5FF"
    : preset.id === "obsidian-alabaster"
      ? "#A33D1B"
      : "#1D4ED8";
  const inlineCodeBorder = isDark
    ? preset.id === "obsidian-warm"
      ? "rgba(217, 119, 87, 0.26)"
      : isMidnight
        ? "rgba(90, 132, 216, 0.22)"
        : "rgba(102, 157, 246, 0.24)"
    : preset.id === "obsidian-alabaster"
      ? "rgba(194, 89, 52, 0.22)"
      : "rgba(37, 99, 235, 0.20)";
  const codeWellBg = isDark
    ? preset.id === "obsidian-warm"
      ? "#0C0B0A"
      : isMidnight
        ? "#101219"
        : "#07080C"
    : preset.id === "obsidian-alabaster"
      ? "#EFEAE0"
      : "#EDF2FA";
  const codeWellWash = isDark
    ? preset.id === "obsidian-warm"
      ? "linear-gradient(135deg, rgba(217, 119, 87, 0.07) 0%, rgba(246, 189, 96, 0.03) 34%, transparent 70%)"
      : isMidnight
        ? "linear-gradient(135deg, rgba(90, 132, 216, 0.05) 0%, rgba(143, 116, 201, 0.025) 34%, transparent 70%)"
        : "linear-gradient(135deg, rgba(66, 133, 244, 0.065) 0%, rgba(155, 114, 203, 0.03) 34%, transparent 70%)"
    : preset.id === "obsidian-alabaster"
      ? "linear-gradient(135deg, rgba(194, 89, 52, 0.05) 0%, rgba(217, 119, 6, 0.025) 38%, transparent 72%)"
      : "linear-gradient(135deg, rgba(37, 99, 235, 0.045) 0%, rgba(124, 58, 237, 0.02) 38%, transparent 72%)";
  const codeWellBorder = isDark
    ? preset.id === "obsidian-warm"
      ? "rgba(240, 196, 166, 0.13)"
      : isMidnight
        ? "rgba(206, 212, 230, 0.11)"
        : "rgba(148, 174, 230, 0.12)"
    : preset.id === "obsidian-alabaster"
      ? "rgba(194, 89, 52, 0.15)"
      : "rgba(37, 99, 235, 0.14)";
  const codeWellBorderHover = isDark
    ? preset.id === "obsidian-warm"
      ? "rgba(240, 196, 166, 0.24)"
      : isMidnight
        ? "rgba(206, 212, 230, 0.20)"
        : "rgba(148, 174, 230, 0.22)"
    : preset.id === "obsidian-alabaster"
      ? "rgba(194, 89, 52, 0.28)"
      : "rgba(37, 99, 235, 0.26)";
  const codeWellShadow = isDark
    ? preset.id === "obsidian-warm"
      ? "inset 0 2px 12px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 236, 218, 0.05)"
      : "inset 0 2px 12px rgba(0, 0, 0, 0.54), inset 0 1px 0 rgba(255, 255, 255, 0.055)"
    : preset.id === "obsidian-alabaster"
      ? "inset 0 1px 5px rgba(28, 24, 20, 0.06)"
      : "inset 0 1px 5px rgba(15, 23, 42, 0.06)";

  return `
html[data-obsidian-prism="${preset.id}"] {
  --op-p0: ${prismSpectrum[0]};
  --op-p1: ${prismSpectrum[1]};
  --op-p2: ${prismSpectrum[2]};
  --op-p3: ${prismSpectrum[3]};
  --op-accent: ${accent};
  --op-accent-55: color-mix(in srgb, ${accent} 55%, transparent);
  --op-accent-38: color-mix(in srgb, ${accent} 38%, transparent);
  --op-accent-24: color-mix(in srgb, ${accent} 24%, transparent);
  --op-accent-14: color-mix(in srgb, ${accent} 14%, transparent);
  --op-glass-bg: ${glassBase};
  --op-glass-float-bg: ${glassFloatBg};
  --op-pill-glass-bg: ${pillGlassBg};
  --op-pill-glass-hover: ${pillGlassHover};
  --op-pill-sheen: ${pillSheen};
  --op-pill-glass-rim: ${pillGlassRim};
  --op-composer-glass-bg: ${composerGlassBg};
  --op-bubble-user-bg: ${bubbleUserBg};
  --op-bubble-asst-bg: ${bubbleAsstBg};
  --op-sidebar-active-bg: ${sidebarActiveBg};
  --op-surface3: ${colors.surface3 ?? colors.control};
  --op-glass-border: ${colors.border};
  --op-glass-rim: ${glassRim};
  --op-glass-rim-subtle: ${glassRimSubtle};
  --op-border-hover: ${borderHover};
  --op-hairline: ${hairline};
  --op-hairline-subtle: ${hairlineSubtle};
  --op-specular: ${specularSoft};
  --op-specular-strong: ${specularStrong};
  --op-sheen-top: ${sheenTop};
  --op-pill-ring: ${pillRing};
  --op-pill-shadow: ${pillShadow};
  --op-chip-bg: ${chipBg};
  --op-chip-hover: ${chipHover};
  --op-chip-border: ${chipBorder};
  --op-stop-bg: ${stopBg};
  --op-stop-hover: ${stopHover};
  --op-stop-border: ${stopBorder};
  --op-stop-border-hover: ${stopBorderHover};
  --op-stop-fg: ${stopFg};
  --op-stop-glow: ${stopGlow};
  --op-shimmer-base: ${shimmerBase};
  --op-shimmer-peak: ${shimmerPeak};
  --op-monogram-fg: ${monogramFg};
  --op-hero-title-grad: ${heroTitleGrad};
  --op-stage-glow-a: ${stageGlowA};
  --op-stage-glow-b: ${stageGlowB};
  --op-inline-code-bg: ${inlineCodeBg};
  --op-inline-code-fg: ${inlineCodeFg};
  --op-inline-code-border: ${inlineCodeBorder};
  --op-code-bg: ${codeWellBg};
  --op-code-wash: ${codeWellWash};
  --op-code-border: ${codeWellBorder};
  --op-code-border-hover: ${codeWellBorderHover};
  --op-code-shadow: ${codeWellShadow};
  --op-bar-grad: ${barGradient};
  --op-bar-glow: ${barGlow};
  --op-shadow: ${shadow};
  --op-composer-shadow: ${composerShadow};
  --op-aura-blend: ${isDark ? "screen" : "normal"};
  --op-ribbon-opacity: ${isDark ? "0.78" : "0.58"};
}`;
}

function buildWebEffectsCss(): string {
  const presetBlocks = OBSIDIAN_PRISM_PRESETS.map(buildPresetCssVariables).join("\n");

  return `/* Obsidian Prism for Paseo - Desktop & Web visual polish */
@property --op-prism-angle {
  syntax: "<angle>";
  inherits: false;
  initial-value: 0deg;
}

@keyframes op-prism-spin {
  from { --op-prism-angle: 0deg; }
  to { --op-prism-angle: 360deg; }
}

@keyframes op-ribbon-flow {
  0% { background-position: 0% 50%; }
  100% { background-position: 200% 50%; }
}

@keyframes op-shimmer-sweep {
  0% { background-position: 115% 50%; }
  100% { background-position: -15% 50%; }
}

@keyframes op-butterfly-flutter {
  0%, 100% {
    transform: perspective(64px) rotateY(0deg) rotateZ(0deg) scaleX(1) scaleY(1) translateY(0px);
  }
  22% {
    transform: perspective(64px) rotateY(46deg) rotateZ(-6deg) scaleX(0.76) scaleY(1.06) translateY(-1.1px);
  }
  42% {
    transform: perspective(64px) rotateY(8deg) rotateZ(2deg) scaleX(0.96) scaleY(0.98) translateY(0.2px);
  }
  64% {
    transform: perspective(64px) rotateY(54deg) rotateZ(-8deg) scaleX(0.70) scaleY(1.08) translateY(-1.5px);
  }
  84% {
    transform: perspective(64px) rotateY(12deg) rotateZ(1deg) scaleX(0.95) scaleY(0.99) translateY(-0.2px);
  }
}

@keyframes op-aura-breathe {
  0%, 100% { opacity: var(--op-aura-strength, 0.075); }
  50% { opacity: calc(var(--op-aura-strength, 0.075) * 1.42); }
}

@keyframes op-composer-glow-opacity {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 0.92; }
}

@keyframes op-alma-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes op-alma-radar {
  0% { transform: scale(0.95); opacity: 0.72; }
  75% { transform: scale(2.45); opacity: 0; }
  100% { transform: scale(2.45); opacity: 0; }
}

@media (prefers-reduced-motion: no-preference) {
  [data-testid="op-alma-spinner"] {
    will-change: transform;
    animation: op-alma-spin 0.92s linear infinite;
  }

  [data-testid="op-alma-radar-ring"] {
    will-change: transform, opacity;
    animation: op-alma-radar 1.85s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }
}

html[data-obsidian-prism] [data-testid="op-alma-active-bar"] {
  background: var(--op-bar-grad, var(--op-accent)) !important;
  box-shadow: var(--op-bar-glow, none) !important;
}

html[data-obsidian-prism] [data-testid="op-alma-card-selected"] {
  background-color: var(--op-sidebar-active-bg) !important;
  background-image: linear-gradient(180deg, var(--op-sheen-top), transparent 72%) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    0 6px 18px -12px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism] [data-testid="op-alma-row-active"] {
  background-color: var(--op-sidebar-active-bg) !important;
  background-image: linear-gradient(
    96deg,
    color-mix(in srgb, var(--op-accent) 9%, var(--op-sheen-top)) 0%,
    transparent 74%
  ) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    inset 0 0 0 1px var(--op-pill-ring),
    0 4px 16px -10px var(--op-pill-shadow) !important;
}

${presetBlocks}

html[data-obsidian-prism][data-op-ambient="subtle"] {
  --op-aura-strength: 0.04;
  --op-ribbon-scale: 0.55;
}

html[data-obsidian-prism][data-op-ambient="balanced"] {
  --op-aura-strength: 0.075;
  --op-ribbon-scale: 0.85;
}

html[data-obsidian-prism][data-op-ambient="vivid"] {
  --op-aura-strength: 0.125;
  --op-ribbon-scale: 1;
}

/* 1. Optional window top spectral prism ribbon & ambient wash */
html[data-obsidian-prism][data-op-ribbon="on"][data-op-ambient]:not([data-op-ambient="off"])::before {
  content: "";
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 1.5px;
  pointer-events: none;
  z-index: 99999;
  opacity: calc(var(--op-ribbon-opacity, 0.75) * var(--op-ribbon-scale, 0.85));
  background: linear-gradient(
    90deg,
    var(--op-p0) 0%,
    var(--op-p1) 25%,
    var(--op-p2) 50%,
    var(--op-p3) 75%,
    var(--op-p0) 100%
  );
  background-size: 200% 100%;
}

html[data-obsidian-prism][data-op-ribbon="on"][data-op-ambient]:not([data-op-ambient="off"])::after {
  content: "";
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 190px;
  pointer-events: none;
  z-index: 99998;
  mix-blend-mode: var(--op-aura-blend, screen);
  opacity: var(--op-aura-strength, 0.075);
  background:
    radial-gradient(46% 145px at 32% 0%, var(--op-p0), transparent 72%),
    radial-gradient(42% 135px at 56% 0%, var(--op-p1), transparent 74%),
    radial-gradient(36% 125px at 74% 0%, var(--op-p3), transparent 76%);
}

@media (prefers-reduced-motion: no-preference) {
  html[data-obsidian-prism][data-op-ribbon="on"][data-op-anim="on"][data-op-ambient]:not([data-op-ambient="off"])::before {
    animation: op-ribbon-flow 12s linear infinite;
  }

  html[data-obsidian-prism][data-op-ribbon="on"][data-op-anim="on"][data-op-ambient]:not([data-op-ambient="off"])::after {
    animation: op-aura-breathe 9s ease-in-out infinite;
  }
}

/* 2. Feathered dividers & unified top header (left sidebar, settings sidebar, right explorer & top chrome) */
html[data-obsidian-prism][data-op-dividers="on"] [data-testid="sidebar-nav-separator"],
html[data-obsidian-prism][data-op-dividers="on"] [data-testid="sidebar-footer-separator"] {
  border-bottom-color: transparent !important;
  border-image: none !important;
  height: 1px !important;
  margin-left: 14px !important;
  margin-right: 14px !important;
  margin-top: 3px !important;
  margin-bottom: 3px !important;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-hairline) 24%,
    var(--op-hairline) 76%,
    transparent 100%
  ) !important;
}

html[data-obsidian-prism][data-op-dividers="on"] [data-op-seam="t"],
html[data-obsidian-prism][data-op-dividers="on"] [data-op-seam="b"] {
  border-image-source: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-hairline) 14%,
    var(--op-hairline) 86%,
    transparent 100%
  ) !important;
  border-image-slice: 1 !important;
}

html[data-obsidian-prism][data-op-dividers="on"] [data-op-seam="l"],
html[data-obsidian-prism][data-op-dividers="on"] [data-op-seam="r"] {
  border-image-source: linear-gradient(
    180deg,
    transparent 0%,
    var(--op-hairline-subtle) 10%,
    var(--op-hairline-subtle) 90%,
    transparent 100%
  ) !important;
  border-image-slice: 1 !important;
}

html[data-obsidian-prism][data-op-dividers="on"] [data-op-top-header="1"] {
  border-bottom-color: transparent !important;
  border-image: none !important;
  box-shadow: none !important;
}

html[data-obsidian-prism][data-op-dividers="on"] [data-testid="workspace-tabs-row"] {
  border-image-source: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-hairline) 12%,
    var(--op-hairline) 88%,
    transparent 100%
  ) !important;
  border-image-slice: 1 !important;
}

/* 3. Frosted glass overlays, popovers & floating navigation controls */
html[data-obsidian-prism][data-op-glass="on"] [role="dialog"],
html[data-obsidian-prism][data-op-glass="on"] [role="menu"],
html[data-obsidian-prism][data-op-glass="on"] [role="listbox"],
html[data-obsidian-prism][data-op-glass="on"] [data-testid="combobox-desktop-container"],
html[data-obsidian-prism][data-op-glass="on"] [data-testid="composer-autocomplete-popover"],
html[data-obsidian-prism][data-op-glass="on"] [data-testid="command-center-panel"],
html[data-obsidian-prism][data-op-glass="on"] [data-testid="chat-outline-preview"],
html[data-obsidian-prism][data-op-glass="on"] [data-testid="chat-outline-list"] {
  background-color: var(--op-glass-float-bg) !important;
  backdrop-filter: blur(26px) saturate(175%) !important;
  -webkit-backdrop-filter: blur(26px) saturate(175%) !important;
  border-color: var(--op-glass-rim) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    var(--op-shadow) !important;
}

html[data-obsidian-prism][data-op-glass="on"] [data-testid="scroll-to-bottom-button"] {
  background-color: var(--op-glass-float-bg) !important;
  backdrop-filter: blur(22px) saturate(165%) !important;
  -webkit-backdrop-filter: blur(22px) saturate(165%) !important;
  border: 1px solid var(--op-glass-rim) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    0 8px 24px -8px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-glass="on"] [data-testid="scroll-to-bottom-button"]:hover {
  border-color: var(--op-accent-38) !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 0 14px -4px var(--op-accent-38),
    0 8px 22px -6px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-glass="on"] [data-testid="scroll-to-bottom-button"]:active {
  transform: scale(0.93);
}

/* 3.45. Compact single-line native sidebar density (Alma-inspired high-density rows) */
html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid="sidebar-nav-scroll"] [role="button"] {
  min-height: 28px !important;
  padding-top: 4px !important;
  padding-bottom: 4px !important;
}

html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid^="sidebar-workspace-row-"] {
  min-height: 29px !important;
  padding-top: 4px !important;
  padding-bottom: 4px !important;
  margin-bottom: 1px !important;
}

html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid^="sidebar-workspace-row-"] > div > div {
  align-items: center !important;
}

html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid^="sidebar-workspace-row-"] > div > div > div:nth-child(2) > div:nth-child(1) {
  align-items: center !important;
}

html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid^="sidebar-workspace-row-"] > div > div > div:nth-child(2) > div:nth-child(2) {
  display: none !important;
}

html[data-obsidian-prism][data-op-compact-sidebar="on"] [data-testid^="sidebar-status-group-rows-"] {
  padding-bottom: 4px !important;
}

/* 3.5. Workspace top tabs & left turn navigation rail */
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-tabs-row"] [data-testid^="workspace-tab-"] {
  position: relative;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-tabs-row"] [data-testid^="workspace-tab-"]:not([aria-selected="true"]):hover {
  box-shadow: inset 0 1px 0 var(--op-specular);
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-tabs-row"] [data-testid^="workspace-tab-"][aria-selected="true"] {
  background-image: linear-gradient(180deg, var(--op-sheen-top), transparent 68%);
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    inset 0 0 0 1px var(--op-pill-ring);
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-tabs-row"] [data-testid^="workspace-tab-"][aria-selected="true"]::after {
  content: "";
  position: absolute;
  left: 16%;
  right: 16%;
  bottom: 0;
  height: 1.5px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-p0) 22%,
    var(--op-p1) 50%,
    var(--op-p2) 78%,
    transparent 100%
  );
  box-shadow: 0 0 8px var(--op-accent-38);
  pointer-events: none;
  z-index: 3;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="chat-outline-rail"] [data-testid^="chat-outline-tick-"][aria-selected="true"] > div {
  background: var(--op-bar-grad) !important;
  box-shadow: 0 0 8px var(--op-accent-55) !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="chat-outline-rail"] [data-testid^="chat-outline-tick-"]:not([aria-selected="true"]):hover > div {
  background-color: var(--op-accent-55) !important;
}

/* 3.6. Conversation surfaces: smoked crystal bubbles, recessed code blocks, markdown & timeline cards */
html[data-obsidian-prism][data-op-composer="on"] [data-testid="user-message"] > div > div:not([role="button"]):not([data-testid="user-message-trailing-row"]) {
  background-color: var(--op-bubble-user-bg) !important;
  border: 1px solid var(--op-glass-rim-subtle) !important;
  background-image: linear-gradient(180deg, var(--op-sheen-top) 0%, transparent 56%) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular),
    0 6px 20px -12px var(--op-pill-shadow) !important;
}

/* Native collapsed user-message preview: Paseo's EdgeFade paints an opaque surface3 SVG gradient
   over the bottom of the bubble, which clashes with translucent smoked-glass bubbles as a bright
   rectangular halo. Hide the opaque SVG fade and fade the clipped preview container via true CSS
   alpha mask-image so text dissolves seamlessly into the glass surface across all themes. */
html[data-obsidian-prism][data-op-composer="on"] [data-testid="user-message"] > div > div:not([role="button"]):not([data-testid="user-message-trailing-row"]) > div:first-child:has(> div:nth-child(2) svg) {
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 48px), transparent 100%) !important;
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 48px), transparent 100%) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="user-message"] > div > div:not([role="button"]):not([data-testid="user-message-trailing-row"]) > div:first-child > div:nth-child(2):has(svg) {
  opacity: 0 !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-pb-assistant-bubble="1"] {
  background-color: var(--op-bubble-asst-bg) !important;
  background-image: linear-gradient(180deg, var(--op-sheen-top) 0%, transparent 48%) !important;
  border-color: var(--op-glass-rim-subtle) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular),
    0 8px 24px -16px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-pb-assistant-bubble="1"][data-pb-decision-unread="1"] {
  border-color: rgba(245, 158, 11, 0.36) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-paseo-markdown-tag="pre"] {
  background-color: var(--op-code-bg) !important;
  background-image: var(--op-code-wash) !important;
  border: 1px solid var(--op-code-border) !important;
  border-radius: 10px !important;
  box-shadow: var(--op-code-shadow) !important;
  margin-top: 10px !important;
  margin-bottom: 12px !important;
}

html[data-obsidian-prism][data-op-composer="on"] .enrm-text > [data-paseo-markdown-tag="pre"]:first-child {
  margin-top: 0 !important;
}

html[data-obsidian-prism][data-op-composer="on"] .enrm-text > [data-paseo-markdown-tag="pre"]:last-child {
  margin-bottom: 0 !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-paseo-markdown-tag="pre"]:hover {
  border-color: var(--op-code-border-hover) !important;
}

/* Fix Chromium/WebKit CJK line-break stall between consecutive inline <code> spans (enrm sets unicode-bidi: embed) */
html[data-obsidian-prism] [data-testid="assistant-message"] .enrm-text,
html[data-obsidian-prism] [data-testid="assistant-message"] li,
html[data-obsidian-prism] [data-testid="assistant-message"] p {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: break-word;
}

html[data-obsidian-prism] [data-testid="assistant-message"] code {
  unicode-bidi: normal !important;
  overflow-wrap: anywhere;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

html[data-obsidian-prism] [data-paseo-markdown-tag="pre"] code {
  overflow-wrap: normal;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] code {
  background-color: var(--op-inline-code-bg) !important;
  color: var(--op-inline-code-fg) !important;
  border: 1px solid var(--op-inline-code-border) !important;
  border-radius: 6px !important;
  padding: 0.06em 0.38em !important;
  box-shadow: none !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-paseo-markdown-tag="pre"] code,
html[data-obsidian-prism][data-op-composer="on"] pre code {
  background-color: transparent !important;
  color: inherit !important;
  border: none !important;
  border-radius: 0 !important;
  padding: 0 !important;
  box-shadow: none !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] blockquote {
  border-left-color: var(--op-accent-55) !important;
  border-radius: 0 8px 8px 0;
  background-image: linear-gradient(90deg, var(--op-chip-bg), transparent 76%);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] table {
  border-collapse: separate;
  border-spacing: 0;
  border: 1px solid var(--op-chip-border);
  border-radius: 8px;
  overflow: hidden;
  box-shadow: inset 0 1px 0 var(--op-specular);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] table thead tr {
  background: var(--op-chip-bg);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] table th,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] table td {
  border-color: var(--op-hairline) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="assistant-message"] table tbody tr:hover {
  background: var(--op-chip-bg);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="timeline-plan-card"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="permission-plan-card"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="provider-switch-marker-details"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="tool-call-group-sheet"] {
  box-shadow:
    inset 0 1px 0 var(--op-specular),
    0 6px 20px -10px var(--op-pill-shadow);
}

/* 4. Left sidebar glass pills, glowing prism indicator bar & sash glow */
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-row-"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-global-new-workspace"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-history"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-archived"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-search"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-schedules"] {
  position: relative;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-row-"]:hover:not([aria-selected="true"]),
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-global-new-workspace"]:hover:not([aria-selected="true"]),
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-history"]:hover:not([aria-selected="true"]),
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-archived"]:hover:not([aria-selected="true"]),
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-search"]:hover:not([aria-selected="true"]),
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-schedules"]:hover:not([aria-selected="true"]) {
  box-shadow: inset 0 1px 0 var(--op-specular);
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-row-"][aria-selected="true"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-global-new-workspace"][aria-selected="true"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-history"][aria-selected="true"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-archived"][aria-selected="true"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-search"][aria-selected="true"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-schedules"][aria-selected="true"] {
  position: relative;
  background-color: var(--op-sidebar-active-bg) !important;
  background-image: linear-gradient(
    96deg,
    color-mix(in srgb, var(--op-accent) 9%, var(--op-sheen-top)) 0%,
    transparent 72%
  ) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    inset 0 0 0 1px var(--op-pill-ring),
    0 4px 16px -10px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-row-"][aria-selected="true"]::before,
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-history"][aria-selected="true"]::before,
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-archived"][aria-selected="true"]::before,
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-schedules"][aria-selected="true"]::before {
  content: "";
  position: absolute;
  left: 2px;
  top: 24%;
  bottom: 24%;
  width: 2.5px;
  border-radius: 999px;
  background: var(--op-bar-grad);
  box-shadow: var(--op-bar-glow);
  pointer-events: none;
  z-index: 4;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-status-indicator-running"],
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-status-indicator-loading"] {
  filter: drop-shadow(0 0 6px var(--op-accent-55));
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="workspace-status-indicator-waiting"] {
  filter: drop-shadow(0 0 4px var(--op-accent-38));
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="left-sidebar-resize-handle"]:hover {
  background: linear-gradient(180deg, transparent 8%, var(--op-accent-38) 50%, transparent 92%) !important;
  box-shadow: 0 0 10px var(--op-accent-24);
}

/* 4.5. Left sidebar project hierarchy, sculpted monogram tiles & vertical tree guide */
html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-project-list"] [role="group"] {
  padding-bottom: 10px !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-project-list"] [role="group"] + [role="group"] {
  position: relative;
  padding-top: 8px !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid="sidebar-project-list"] [role="group"] + [role="group"]::before {
  content: "";
  position: absolute;
  left: 10px;
  right: 10px;
  top: 0;
  height: 1px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-hairline-subtle) 22%,
    var(--op-hairline-subtle) 78%,
    transparent 100%
  );
  pointer-events: none;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-row-"] {
  padding-top: 5px !important;
  padding-bottom: 5px !important;
  margin-bottom: 2px !important;
  border-radius: 8px !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-row-"] [dir="auto"] {
  font-size: 12px !important;
  font-weight: 600 !important;
  letter-spacing: 0.015em;
  opacity: 0.80;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-row-"]:hover [dir="auto"] {
  opacity: 1;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-op-project-monogram="1"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-project-picker-trigger"] [data-op-project-monogram="1"] {
  position: relative !important;
  background-color: transparent !important;
  background-image: none !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-op-project-monogram="1"] > div,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-project-picker-trigger"] [data-op-project-monogram="1"] > div {
  opacity: 0 !important;
  font-size: 0 !important;
  color: transparent !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-op-project-monogram="1"]::after,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-project-picker-trigger"] [data-op-project-monogram="1"]::after {
  content: "";
  position: absolute;
  inset: 0.5px;
  background-color: var(--op-monogram-fg);
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'/%3E%3C/svg%3E");
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: 15px 15px;
  mask-size: 15px 15px;
  pointer-events: none;
  transition: background-color 140ms ease;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-row-"]:hover [data-op-project-monogram="1"]::after,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-project-picker-trigger"]:hover [data-op-project-monogram="1"]::after {
  background-color: var(--op-accent);
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-list-"] {
  position: relative;
  padding-left: 14px !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-workspace-list-"]::before {
  content: "";
  position: absolute;
  left: 15.5px;
  top: 2px;
  bottom: 8px;
  width: 1px;
  background: linear-gradient(
    180deg,
    var(--op-hairline) 0%,
    var(--op-hairline-subtle) 82%,
    transparent 100%
  );
  pointer-events: none;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-new-workspace-row-"] {
  margin-left: 20px !important;
  margin-right: 4px !important;
  margin-top: 2px !important;
  padding: 5px 10px !important;
  border-radius: 7px !important;
  border: 1px dashed var(--op-hairline) !important;
  opacity: 0.62;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-new-workspace-row-"] [dir="auto"] {
  font-size: 12px !important;
}

html[data-obsidian-prism][data-op-sidebar="on"] [data-testid^="sidebar-project-new-workspace-row-"]:hover {
  opacity: 1;
  border-color: var(--op-accent-38) !important;
  background: var(--op-chip-bg) !important;
  box-shadow: inset 0 1px 0 var(--op-specular);
}

${SIDEBAR_HARNESS_ICON_CSS}

/* 5. Sculpted smoked-glass composer card, quiet frosted capsules & restrained glass stop button */
html[data-obsidian-prism][data-op-composer="on"] [data-op-composer-card="1"] {
  position: relative !important;
  background-color: var(--op-composer-glass-bg) !important;
  background-image: linear-gradient(180deg, var(--op-sheen-top) 0%, transparent 46%) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular),
    inset 0 -1px 0 rgba(0, 0, 0, 0.18),
    var(--op-composer-shadow);
}

html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-op-composer-card="1"] {
  backdrop-filter: blur(22px) saturate(155%);
  -webkit-backdrop-filter: blur(22px) saturate(155%);
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-composer-card="1"]:not([data-op-composer-focused="1"]) {
  border-color: var(--op-glass-rim) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-composer-card="1"]:not([data-op-composer-focused="1"]):hover {
  border-color: var(--op-border-hover) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="combined-model-selector"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="agent-thinking-selector"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="mode-control"] {
  background: var(--op-chip-bg) !important;
  border: 1px solid var(--op-chip-border) !important;
  border-radius: 999px !important;
  padding-left: 9px !important;
  padding-right: 9px !important;
  box-shadow: inset 0 0.5px 0 var(--op-specular) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="combined-model-selector"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="agent-thinking-selector"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="mode-control"]:hover {
  background: var(--op-chip-hover) !important;
  border-color: var(--op-accent-38) !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 0 12px -4px var(--op-accent-24) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="combined-model-selector"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="agent-thinking-selector"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="mode-control"]:active {
  transform: scale(0.97);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid^="plugin-composer-pill-"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="subagents-track-header"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="background-work"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-diff-stat-pill"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-parent-agent-pill"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="browser-routing-pill"],
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-import-agent-pill"] {
  background-color: var(--op-pill-glass-bg) !important;
  background-image: linear-gradient(180deg, var(--op-pill-sheen) 0%, transparent 62%) !important;
  border-color: var(--op-pill-glass-rim) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    0 10px 26px -12px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid^="plugin-composer-pill-"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="subagents-track-header"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="background-work"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="composer-diff-stat-pill"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="composer-parent-agent-pill"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="browser-routing-pill"],
html[data-obsidian-prism][data-op-composer="on"][data-op-glass="on"] [data-testid="composer-import-agent-pill"] {
  backdrop-filter: blur(24px) saturate(170%) !important;
  -webkit-backdrop-filter: blur(24px) saturate(170%) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid^="plugin-composer-pill-"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="subagents-track-header"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="background-work"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-diff-stat-pill"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-parent-agent-pill"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="browser-routing-pill"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-import-agent-pill"]:hover {
  background-color: var(--op-pill-glass-hover) !important;
  border-color: var(--op-accent-38) !important;
  box-shadow:
    inset 0 0.5px 0 var(--op-specular-strong),
    0 0 12px -4px var(--op-accent-24),
    0 10px 26px -12px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid^="plugin-composer-pill-"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="subagents-track-header"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="background-work"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-diff-stat-pill"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-parent-agent-pill"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="browser-routing-pill"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-testid="composer-import-agent-pill"]:active {
  transform: scale(0.97);
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-circle="1"] {
  background: var(--op-stop-bg) !important;
  border: 1px solid var(--op-stop-border) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.2),
    0 2px 10px -4px rgba(0, 0, 0, 0.48) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-circle="1"]:hover,
html[data-obsidian-prism][data-op-composer="on"] button:hover [data-op-stop-circle="1"] {
  background: var(--op-stop-hover) !important;
  border-color: var(--op-stop-border-hover) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.26),
    0 0 14px -4px var(--op-stop-glow) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-circle="1"]:active,
html[data-obsidian-prism][data-op-composer="on"] button:active [data-op-stop-circle="1"] {
  transform: scale(0.94);
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-circle="1"] svg {
  width: 11px !important;
  height: 11px !important;
  color: var(--op-stop-fg) !important;
  fill: var(--op-stop-fg) !important;
  stroke: var(--op-stop-fg) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-circle="1"] svg * {
  fill: var(--op-stop-fg) !important;
  stroke: var(--op-stop-fg) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-stop-glyph="1"] {
  background-color: var(--op-stop-fg) !important;
  transform: scale(0.84);
}

/* 6. Focus aura, rotating spectral composer rim, selection & scrollbars */
html[data-obsidian-prism][data-op-focus="on"] ::selection {
  background: var(--op-accent-24);
  color: inherit;
}

html[data-obsidian-prism][data-op-focus="on"] textarea,
html[data-obsidian-prism][data-op-focus="on"] input,
html[data-obsidian-prism][data-op-focus="on"] [contenteditable="true"] {
  caret-color: var(--op-accent);
}

html[data-obsidian-prism][data-op-focus="on"] [data-testid="message-input-root"] textarea,
html[data-obsidian-prism][data-op-focus="on"] [data-testid="message-input-root"] textarea:focus,
html[data-obsidian-prism][data-op-focus="on"] [data-testid="message-input-root"] textarea:focus-visible,
html[data-obsidian-prism][data-op-focus="on"] [data-composer-input],
html[data-obsidian-prism][data-op-focus="on"] [data-composer-input]:focus,
html[data-obsidian-prism][data-op-focus="on"] [data-composer-input]:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}

html[data-obsidian-prism][data-op-focus="on"] [data-op-composer-focused="1"] {
  position: relative !important;
  border-color: transparent !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 0 20px -6px var(--op-accent-24),
    var(--op-composer-shadow) !important;
}

html[data-obsidian-prism][data-op-focus="on"] [data-op-composer-focused="1"]::before {
  content: "";
  position: absolute;
  inset: 0;
  padding: 1.5px;
  border-radius: inherit;
  pointer-events: none;
  z-index: 6;
  background: conic-gradient(
    from var(--op-prism-angle),
    var(--op-p0),
    var(--op-p1) 24%,
    var(--op-p2) 48%,
    var(--op-p3) 72%,
    var(--op-accent) 88%,
    var(--op-p0)
  );
  -webkit-mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  mask-composite: exclude;
  opacity: 0.9;
}

html[data-obsidian-prism][data-op-focus="on"] [data-op-composer-focused="1"]::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  z-index: 5;
  box-shadow: inset 0 0 16px -6px var(--op-accent-38);
  opacity: 0.65;
}

@media (prefers-reduced-motion: no-preference) {
  html[data-obsidian-prism][data-op-focus="on"][data-op-anim="on"] [data-op-composer-focused="1"]::after {
    animation: op-composer-glow-opacity 4.4s ease-in-out infinite;
  }

  html[data-obsidian-prism][data-op-focus="on"][data-op-anim="on"] [data-op-composer-focused="1"]::before {
    animation: op-prism-spin 6.5s linear infinite;
  }
}

/* Pause decorative animations while tab/window is hidden */
html[data-obsidian-prism][data-op-hidden="1"]::before,
html[data-obsidian-prism][data-op-hidden="1"]::after,
html[data-obsidian-prism][data-op-hidden="1"] [data-op-composer-focused="1"]::before,
html[data-obsidian-prism][data-op-hidden="1"] [data-op-composer-focused="1"]::after,
html[data-obsidian-prism][data-op-hidden="1"] [data-testid="op-thinking-streaming"] [data-testid="op-thinking-line"],
html[data-obsidian-prism][data-op-hidden="1"] [data-testid="op-thinking-streaming"] [data-testid="op-thinking-label"],
html[data-obsidian-prism][data-op-hidden="1"] [data-testid="op-butterfly-flap"] {
  animation-play-state: paused !important;
}

html[data-obsidian-prism][data-op-focus="on"] button:focus-visible,
html[data-obsidian-prism][data-op-focus="on"] [role="button"]:focus-visible,
html[data-obsidian-prism][data-op-focus="on"] a:focus-visible {
  outline: 2px solid var(--op-accent-38);
  outline-offset: 2px;
}

html[data-obsidian-prism][data-op-focus="on"] *::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--op-accent) 62%, transparent);
  background-clip: content-box;
}

/* 6.5. New Workspace centered hero stage: horizon aura, prism title, glass metadata capsules & import pill */
html[data-obsidian-prism] [data-op-nw-stage="1"] {
  position: relative;
  isolation: isolate;
  overflow: hidden;
}

html[data-obsidian-prism][data-op-ambient="on"] [data-op-nw-stage="1"]::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background:
    radial-gradient(ellipse 64% 38% at 50% 47%, var(--op-stage-glow-a) 0%, transparent 72%),
    radial-gradient(ellipse 46% 30% at 58% 54%, var(--op-stage-glow-b) 0%, transparent 70%);
}

html[data-obsidian-prism][data-op-ambient="on"] [data-op-nw-stage="1"]::after {
  content: "";
  position: absolute;
  left: 8%;
  right: 8%;
  top: 50%;
  height: 1px;
  pointer-events: none;
  z-index: 0;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--op-hairline-subtle) 24%,
    var(--op-accent-24) 50%,
    var(--op-hairline-subtle) 76%,
    transparent 100%
  );
  opacity: 0.72;
}

html[data-obsidian-prism] [data-op-nw-form="1"] {
  position: relative;
  z-index: 1;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-form="1"] [data-op-composer-card="1"] {
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 24px 60px -24px var(--op-pill-shadow),
    var(--op-composer-shadow);
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-title="1"] {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  gap: 11px !important;
  margin-bottom: 20px !important;
  padding-left: 18px !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-title="1"]::before {
  content: "";
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 2px;
  transform: rotate(45deg);
  background: var(--op-bar-grad);
  box-shadow: 0 0 12px var(--op-accent-55);
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-title="1"] > div {
  font-size: 24px !important;
  font-weight: 500 !important;
  letter-spacing: -0.025em !important;
  line-height: 1.25 !important;
  background-image: var(--op-hero-title-grad);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] {
  gap: 7px !important;
  margin-bottom: 12px !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-project-picker-trigger"],
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="host-picker-trigger"],
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="workspace-create-isolation-trigger"],
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-worktree-picker-trigger"],
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-ref-picker-trigger"],
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"] {
  background: var(--op-chip-bg) !important;
  border: 1px solid var(--op-chip-border) !important;
  border-radius: 999px !important;
  padding-left: 10px !important;
  padding-right: 9px !important;
  box-shadow: inset 0 1px 0 var(--op-specular) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-project-picker-trigger"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="host-picker-trigger"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="workspace-create-isolation-trigger"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-worktree-picker-trigger"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-ref-picker-trigger"]:hover,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"]:hover {
  background: var(--op-chip-hover) !important;
  border-color: var(--op-border-hover) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"] {
  border-color: var(--op-accent-24) !important;
  background-image: linear-gradient(175deg, var(--op-sheen-top), transparent 72%) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"]:hover {
  border-color: var(--op-accent-38) !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 0 12px -4px var(--op-accent-24) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-project-picker-trigger"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="host-picker-trigger"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="workspace-create-isolation-trigger"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-worktree-picker-trigger"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-ref-picker-trigger"]:active,
html[data-obsidian-prism][data-op-composer="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"]:active {
  transform: scale(0.97);
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-import-session"] {
  background: var(--op-chip-bg) !important;
  border: 1px solid var(--op-chip-border) !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular),
    0 4px 14px -8px var(--op-pill-shadow) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-import-session"]:hover {
  background: var(--op-chip-hover) !important;
  border-color: var(--op-accent-38) !important;
  box-shadow:
    inset 0 1px 0 var(--op-specular-strong),
    0 0 14px -5px var(--op-accent-24) !important;
}

html[data-obsidian-prism][data-op-composer="on"] [data-testid="new-workspace-import-session"]:active {
  transform: scale(0.97);
}

/* 7. Typography & code font refinement */
html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

html[data-obsidian-prism][data-op-font="obsidian"] {
  --font-family-ui: "Google Sans Flex", "Google Sans", "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", system-ui, sans-serif;
  --font-family-mono: "SF Mono", "JetBrains Mono", "Cascadia Code", "Fira Code", "Noto Sans Mono CJK SC", ui-monospace, monospace;
}

html[data-obsidian-prism][data-op-font="editorial"] {
  --font-family-ui: "BearSansUI", "Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", system-ui, sans-serif;
  --font-family-mono: "SF Mono", "JetBrains Mono", "Cascadia Code", "Noto Sans Mono CJK SC", ui-monospace, monospace;
}

html[data-obsidian-prism][data-op-font="mono"] {
  --font-family-ui: "SF Mono", "JetBrains Mono", "Cascadia Code", "Noto Sans Mono CJK SC", "PingFang SC", ui-monospace, monospace;
  --font-family-mono: "SF Mono", "JetBrains Mono", "Cascadia Code", "Noto Sans Mono CJK SC", ui-monospace, monospace;
}

html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) body {
  font-family: var(--font-family-ui);
  font-feature-settings: "cv02", "cv03", "cv04", "cv11";
}

html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) [data-testid^="sidebar-workspace-title-"] {
  letter-spacing: -0.008em;
}

html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) [data-testid^="sidebar-workspace-row-"] {
  font-variant-numeric: tabular-nums;
}

html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) code,
html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) pre,
html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) [data-paseo-markdown-tag="pre"],
html[data-obsidian-prism][data-op-font]:not([data-op-font="off"]) [data-paseo-markdown-tag="code"] {
  font-family: var(--font-family-mono) !important;
}

html[data-obsidian-prism][data-op-ligatures="on"] code,
html[data-obsidian-prism][data-op-ligatures="on"] pre,
html[data-obsidian-prism][data-op-ligatures="on"] [data-paseo-markdown-tag="pre"],
html[data-obsidian-prism][data-op-ligatures="on"] [data-paseo-markdown-tag="code"] {
  font-variant-ligatures: contextual;
  font-feature-settings: "calt" 1, "liga" 1;
}

/* 8. Streaming thinking row unified left-to-right white highlight shimmer */
@media (prefers-reduced-motion: no-preference) {
  html[data-obsidian-prism][data-op-anim="on"] [data-testid="op-thinking-streaming"] [data-testid="op-thinking-line"],
  html[data-obsidian-prism][data-op-anim="on"] [data-testid="op-thinking-streaming"] [data-testid="op-thinking-label"] {
    opacity: 1 !important;
    background-image: linear-gradient(
      90deg,
      var(--op-shimmer-base) 0%,
      var(--op-shimmer-base) 38%,
      var(--op-shimmer-peak) 50%,
      var(--op-shimmer-base) 62%,
      var(--op-shimmer-base) 100%
    );
    background-size: 260% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
    color: transparent !important;
    animation: op-shimmer-sweep 1.85s linear infinite;
  }

  html[data-obsidian-prism][data-op-anim="on"] [data-testid="op-thinking-streaming"] [data-testid="op-thinking-line"] * {
    opacity: 1 !important;
    -webkit-text-fill-color: transparent !important;
    color: transparent !important;
  }

  html[data-obsidian-prism][data-op-anim="on"] [data-testid="op-butterfly-flap"] {
    transform-origin: 48% 58%;
    will-change: transform;
    animation: op-butterfly-flutter 1.35s ease-in-out infinite;
  }

  html[data-obsidian-prism][data-op-anim="on"] [data-testid="op-thinking-streaming"] svg {
    filter: drop-shadow(0 0 5px var(--op-accent-55));
  }
}

/* 9. Smooth micro-transitions (strictly scoped to interactive chrome controls) */
@media (prefers-reduced-motion: no-preference) {
  html[data-obsidian-prism][data-op-motion="on"] [role="menuitem"],
  html[data-obsidian-prism][data-op-motion="on"] [role="option"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-composer-card="1"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-stop-circle="1"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="scroll-to-bottom-button"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="workspace-tabs-row"] [data-testid^="workspace-tab-"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="combined-model-selector"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="agent-thinking-selector"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="mode-control"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid^="plugin-composer-pill-"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="subagents-track-header"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="background-work"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="composer-diff-stat-pill"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="composer-parent-agent-pill"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="browser-routing-pill"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="composer-import-agent-pill"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-project-picker-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="host-picker-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="workspace-create-isolation-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-worktree-picker-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-ref-picker-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-nw-row="desktop"] [data-testid="new-workspace-launch-trigger"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="new-workspace-import-session"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid^="sidebar-workspace-row-"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid^="sidebar-project-row-"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid^="sidebar-project-new-workspace-row-"],
  html[data-obsidian-prism][data-op-motion="on"] [data-op-project-monogram="1"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="sidebar-global-new-workspace"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="sidebar-history"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="sidebar-archived"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="sidebar-search"],
  html[data-obsidian-prism][data-op-motion="on"] [data-testid="sidebar-schedules"] {
    transition:
      box-shadow 140ms cubic-bezier(0.16, 1, 0.3, 1),
      border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
      background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
      transform 120ms cubic-bezier(0.34, 1.4, 0.64, 1);
  }
}
`;
}

function readTokenHexFromStyles(styles: readonly MinimalComputedStyle[], prop: string): string | null {
  for (const style of styles) {
    const val = normalizeColorToHex(style.getPropertyValue(prop));
    if (val) return val;
  }
  return null;
}

function detectActiveObsidianPreset(): ObsidianPrismThemeId | null {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return null;

  const candidates: MinimalElement[] = [document.documentElement];
  let bodyStyleIndex = -1;
  if (document.body) {
    bodyStyleIndex = candidates.length;
    candidates.push(document.body);
  }
  const rootEl = document.getElementById("root") as MinimalElement | null;
  if (rootEl && "style" in rootEl) {
    candidates.push(rootEl);
    if (rootEl.firstElementChild) candidates.push(rootEl.firstElementChild);
  }

  const styles = candidates.map((el) => getComputedStyle(el));
  const bodyBg =
    bodyStyleIndex >= 0 ? normalizeColorToHex(styles[bodyStyleIndex]?.backgroundColor) : null;
  const surface0 = readTokenHexFromStyles(styles, "--colors-surface0") ?? bodyBg;
  const accent = readTokenHexFromStyles(styles, "--colors-accent");
  const sidebar = readTokenHexFromStyles(styles, "--colors-surface-sidebar");

  for (const preset of OBSIDIAN_PRISM_PRESETS) {
    const bgMatch = surface0 === preset.colors.background.toLowerCase();
    const accentMatch = accent === (preset.colors.accent ?? "").toLowerCase();
    const sidebarMatch = sidebar === (preset.colors.sidebar ?? "").toLowerCase();

    if (bgMatch && (accentMatch || sidebarMatch || (!accent && !sidebar))) {
      return preset.id;
    }
  }

  return null;
}

const CONTROLLER_KEY = Symbol.for("paseo.obsidian-prism.web-controller.v1");
const SEAM_BATCH_LIMIT = 120;
const SEAM_SKIP_TESTIDS = new Set([
  "assistant-message",
  "user-message",
  "tool-call-group",
  "tool-call-badge",
  "op-thinking-streaming",
  "op-thinking-done",
  "message-input-root",
]);
const NON_STOP_BUTTON_TESTIDS = new Set([
  "combined-model-selector",
  "agent-thinking-selector",
  "mode-control",
  "composer-diff-stat-pill",
  "composer-parent-agent-pill",
]);

interface WebEffectsController {
  refCount: number;
  settings: ObsidianPrismEffectsSettings;
  activePresetId: ObsidianPrismThemeId | null;
  lastSyncKey: string | null;
  activeObserver: MinimalMutationObserver | null;
  bodyObserver: MinimalMutationObserver | null;
  colorSchemeQuery: MinimalMediaQueryList | null;
  onColorSchemeChange: (() => void) | null;
  scheduledFrame: number | null;
  themeFollowUpTimer?: number | null;
  chromeTagTimer: number | null;
  seamIdleHandle: number | null;
  seamIdleIsNative: boolean;
  focusedComposerCard: MinimalElement | null;
  taggedStopCircles: Set<MinimalElement>;
  taggedStopGlyphs: Set<MinimalElement>;
  checkedSeamNodes: WeakSet<MinimalElement>;
  checkedHeaderNodes: WeakSet<MinimalElement>;
  composerButtonCache: WeakMap<MinimalElement, { sig: string; circle: MinimalElement | null }>;
  pendingChromeRoots: Set<MinimalElement>;
  pendingSeamQueue: MinimalElement[];
  /** Composer subtree mutated since the last chrome batch. */
  pendingComposerScan: boolean;
  pendingHeaderScan: boolean;
  /** pendingChromeRoots overflowed; next batch must do one full pass. */
  pendingFullScan: boolean;
  /** Last seen new-workspace ref picker row (avoids per-batch document.querySelector). */
  newWorkspaceRow: MinimalElement | null;
  /** Composer roots discovered so far; disconnected entries are pruned on each composer pass. */
  knownComposerRoots: Set<MinimalElement>;
  onFocusIn: ((event: MinimalFocusEvent) => void) | null;
  onFocusOut: ((event: MinimalFocusEvent) => void) | null;
  onVisibilityChange: ((event: MinimalFocusEvent) => void) | null;
  onThemeClick?: ((event: MinimalFocusEvent) => void) | null;
  onThemeKeyUp?: ((event: MinimalFocusEvent) => void) | null;
}

function getController(): WebEffectsController | undefined {
  return (globalThis as Record<PropertyKey, unknown>)[CONTROLLER_KEY] as
    | WebEffectsController
    | undefined;
}

function createController(initial: ObsidianPrismEffectsSettings): WebEffectsController {
  const ctrl: WebEffectsController = {
    refCount: 0,
    settings: { ...initial },
    activePresetId: null,
    lastSyncKey: null,
    activeObserver: null,
    bodyObserver: null,
    colorSchemeQuery: null,
    onColorSchemeChange: null,
    scheduledFrame: null,
    themeFollowUpTimer: null,
    chromeTagTimer: null,
    seamIdleHandle: null,
    seamIdleIsNative: false,
    focusedComposerCard: null,
    taggedStopCircles: new Set<MinimalElement>(),
    taggedStopGlyphs: new Set<MinimalElement>(),
    checkedSeamNodes: new WeakSet<MinimalElement>(),
    checkedHeaderNodes: new WeakSet<MinimalElement>(),
    composerButtonCache: new WeakMap<MinimalElement, { sig: string; circle: MinimalElement | null }>(),
    pendingChromeRoots: new Set<MinimalElement>(),
    pendingSeamQueue: [],
    pendingComposerScan: false,
    pendingHeaderScan: false,
    pendingFullScan: false,
    newWorkspaceRow: null,
    knownComposerRoots: new Set<MinimalElement>(),
    onFocusIn: null,
    onFocusOut: null,
    onVisibilityChange: null,
    onThemeClick: null,
    onThemeKeyUp: null,
  };
  (globalThis as Record<PropertyKey, unknown>)[CONTROLLER_KEY] = ctrl;
  return ctrl;
}

function findComposerCardFromTextarea(el: MinimalElement | null): MinimalElement | null {
  if (!el || typeof el.closest !== "function") return null;
  const root = el.closest('[data-testid="message-input-root"]');
  if (!root) return null;

  for (
    let child: MinimalElement = el, box = el.parentElement;
    box && box !== root;
    child = box, box = box.parentElement
  ) {
    if (box.lastElementChild !== child && box.lastElementChild?.querySelector?.("button")) {
      return box;
    }
  }
  return root;
}

function isFreeTextEntryTarget(target: unknown): boolean {
  const el = target as (MinimalElement & { isContentEditable?: boolean }) | null;
  if (!el || typeof el.getAttribute !== "function") return false;
  if (el.tagName?.toUpperCase() === "TEXTAREA") return true;
  if (el.isContentEditable === true) return true;
  return el.getAttribute("data-composer-input") !== null;
}

function findComposerCardFromTarget(target: unknown): MinimalElement | null {
  const el = target as MinimalElement | null;
  if (!el || typeof el.closest !== "function") return null;
  const tag = el.tagName?.toUpperCase();
  if (tag !== "TEXTAREA" && el.getAttribute?.("data-composer-input") === null) return null;
  const explicitCard = el.closest('[data-op-composer-card="1"]');
  if (explicitCard) return explicitCard;
  return findComposerCardFromTextarea(el);
}

function collectBorderedHeaderCandidates(
  ctrl: WebEffectsController,
  node: MinimalElement | null,
  out: MinimalElement[],
  depth = 0,
): void {
  if (!node || depth > 3 || node.isConnected === false) return;
  if (!ctrl.checkedHeaderNodes.has(node)) {
    ctrl.checkedHeaderNodes.add(node);
    out.push(node);
  }
  let child = node.firstElementChild;
  let guard = 0;
  while (child && guard < 4) {
    collectBorderedHeaderCandidates(ctrl, child, out, depth + 1);
    child = child.nextElementSibling ?? null;
    guard++;
  }
}

function tagTopWorkspaceHeaders(ctrl: WebEffectsController): void {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return;
  const tabRows = document.querySelectorAll('[data-testid="workspace-tabs-row"]');
  const candidates: MinimalElement[] = [];

  for (let i = 0; i < tabRows.length; i++) {
    const row = tabRows[i];
    const pane = row?.closest?.('[data-testid^="workspace-pane-"]') ?? null;
    if (!row || !pane) continue;
    let cur: MinimalElement | null = row;
    while (cur && cur.parentElement && cur.parentElement !== pane) {
      if (cur.previousElementSibling) {
        collectBorderedHeaderCandidates(ctrl, cur.previousElementSibling, candidates);
      }
      cur = cur.parentElement;
    }
    if (cur?.previousElementSibling) {
      collectBorderedHeaderCandidates(ctrl, cur.previousElementSibling, candidates);
    }
  }

  if (candidates.length === 0) return;

  // Read phase
  const toTag: MinimalElement[] = [];
  for (const node of candidates) {
    if (node.isConnected === false) continue;
    const cs = getComputedStyle(node);
    const bw = Number.parseFloat(cs.borderBottomWidth ?? "0");
    if (bw > 0 && cs.borderBottomStyle !== "none") {
      toTag.push(node);
    }
  }

  // Write phase
  for (const node of toTag) {
    if (node.getAttribute?.("data-op-top-header") !== "1") {
      node.setAttribute?.("data-op-top-header", "1");
    }
  }
}

function findRedCircleInside(node: MinimalElement | null, depth = 0): MinimalElement | null {
  if (!node || depth > 3 || typeof getComputedStyle !== "function") return null;
  if (node.getAttribute?.("data-op-stop-circle") === "1") return node;
  if (isBrightRedColor(getComputedStyle(node).backgroundColor)) return node;
  let child = node.firstElementChild;
  let guard = 0;
  while (child && guard < 4) {
    const found = findRedCircleInside(child, depth + 1);
    if (found) return found;
    child = child.nextElementSibling ?? null;
    guard++;
  }
  return null;
}

function isStopButtonWrapper(btn: MinimalElement): boolean {
  const label = (btn.getAttribute?.("aria-label") ?? "").toLowerCase();
  const testId = (btn.getAttribute?.("data-testid") ?? "").toLowerCase();
  return (
    label.includes("stop") ||
    label.includes("停止") ||
    label.includes("终止") ||
    label.includes("abort") ||
    testId.includes("stop")
  );
}

function isNearWhiteColor(raw: string | null | undefined): boolean {
  const rgb = parseRgbChannels(raw);
  if (!rgb) return false;
  return rgb[0] >= 220 && rgb[1] >= 220 && rgb[2] >= 220;
}

function findStopCircleTarget(btn: MinimalElement): MinimalElement | null {
  const isStopLabeled = isStopButtonWrapper(btn);
  const redEl = findRedCircleInside(btn);
  if (redEl) {
    // If React reused a previously tagged button for Send/Voice, verify it's still Stop.
    if (redEl.getAttribute?.("data-op-stop-circle") === "1" && !isStopLabeled) {
      const hasSquare =
        Boolean(redEl.querySelector?.("svg rect")) ||
        Boolean(redEl.firstElementChild?.getAttribute?.("data-op-stop-glyph") === "1");
      if (!hasSquare) return null;
    }
    return redEl;
  }
  // Fallback: labeled Stop button whose circle child is firstElementChild
  if (isStopLabeled) {
    return btn.firstElementChild ?? btn;
  }
  return null;
}

function colorsClose(a: [number, number, number], b: [number, number, number]): boolean {
  return (
    Math.abs(a[0] - b[0]) <= 18 &&
    Math.abs(a[1] - b[1]) <= 18 &&
    Math.abs(a[2] - b[2]) <= 18
  );
}

const SEAM_SKIP_ANCESTOR =
  '[data-testid="assistant-message"], [data-testid="user-message"], [data-testid="tool-call-group"], [data-testid="tool-call-badge"], [data-testid="op-thinking-streaming"], [data-testid="op-thinking-done"], [data-testid="message-input-root"], .enrm-text, pre, code, table, .xterm, [data-paseo-markdown-tag="pre"]';

function classifySingleBorderSeam(
  el: MinimalElement,
  themeBorderRgb: [number, number, number],
): "t" | "b" | "l" | "r" | null {
  if (typeof getComputedStyle !== "function") return null;
  if (el.isConnected === false) return null;
  if (el.getAttribute?.("data-op-top-header") === "1") return null;
  if (el.closest?.(SEAM_SKIP_ANCESTOR)) {
    return null;
  }

  const cs = getComputedStyle(el);
  const tlRadius = Number.parseFloat(cs.borderTopLeftRadius ?? "0");
  const blRadius = Number.parseFloat(cs.borderBottomLeftRadius ?? "0");
  if (tlRadius > 0 || blRadius > 0) return null;

  const sides: Array<{ key: "t" | "r" | "b" | "l"; w: number; s: string; c: string }> = [
    {
      key: "t",
      w: Number.parseFloat(cs.borderTopWidth ?? "0"),
      s: cs.borderTopStyle ?? "none",
      c: cs.borderTopColor ?? "",
    },
    {
      key: "r",
      w: Number.parseFloat(cs.borderRightWidth ?? "0"),
      s: cs.borderRightStyle ?? "none",
      c: cs.borderRightColor ?? "",
    },
    {
      key: "b",
      w: Number.parseFloat(cs.borderBottomWidth ?? "0"),
      s: cs.borderBottomStyle ?? "none",
      c: cs.borderBottomColor ?? "",
    },
    {
      key: "l",
      w: Number.parseFloat(cs.borderLeftWidth ?? "0"),
      s: cs.borderLeftStyle ?? "none",
      c: cs.borderLeftColor ?? "",
    },
  ];

  const active = sides.filter((side) => side.w > 0 && side.w <= 1.5 && side.s !== "none");
  if (active.length !== 1) return null;

  const only = active[0];
  if (!only) return null;
  const rgb = parseRgbChannels(only.c);
  if (!rgb || !colorsClose(rgb, themeBorderRgb)) return null;
  return only.key;
}

function collectSeamCandidatesInSubtree(
  ctrl: WebEffectsController,
  root: MinimalElement,
  out: MinimalElement[],
  depth = 0,
): void {
  if (depth > 8 || root.isConnected === false) return;
  const tag = root.tagName?.toUpperCase();
  if (tag !== "DIV") return;
  const testId = root.getAttribute?.("data-testid") ?? "";
  if (testId && SEAM_SKIP_TESTIDS.has(testId)) {
    return;
  }
  if (!ctrl.checkedSeamNodes.has(root)) {
    ctrl.checkedSeamNodes.add(root);
    out.push(root);
  }
  let child = root.firstElementChild;
  let guard = 0;
  while (child && guard < 48) {
    collectSeamCandidatesInSubtree(ctrl, child, out, depth + 1);
    child = child.nextElementSibling ?? null;
    guard++;
  }
}

function cancelSeamIdleWork(ctrl: WebEffectsController): void {
  if (ctrl.seamIdleHandle === null) return;
  if (ctrl.seamIdleIsNative && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(ctrl.seamIdleHandle);
  } else if (typeof clearTimeout === "function") {
    clearTimeout(ctrl.seamIdleHandle);
  }
  ctrl.seamIdleHandle = null;
  ctrl.seamIdleIsNative = false;
}

function drainSeamQueueBatch(ctrl: WebEffectsController): void {
  if (ctrl.pendingSeamQueue.length === 0) return;

  const activePreset = OBSIDIAN_PRISM_PRESETS.find((p) => p.id === ctrl.activePresetId);
  const themeBorderRgb = activePreset ? parseRgbChannels(activePreset.colors.border) : null;
  if (!themeBorderRgb || !ctrl.settings.softDividers) {
    ctrl.pendingSeamQueue = [];
    return;
  }

  const batch = ctrl.pendingSeamQueue.splice(0, SEAM_BATCH_LIMIT);

  // Read phase: classify all candidate nodes before writing any attributes
  const toApply: Array<{ el: MinimalElement; seam: "t" | "b" | "l" | "r" }> = [];
  for (const div of batch) {
    const seam = classifySingleBorderSeam(div, themeBorderRgb);
    if (seam) {
      toApply.push({ el: div, seam });
    }
  }

  // Write phase: batch DOM attribute mutations
  for (const { el, seam } of toApply) {
    if (el.isConnected === false) continue;
    if (el.getAttribute?.("data-op-seam") !== seam) {
      el.setAttribute?.("data-op-seam", seam);
    }
  }

  if (ctrl.pendingSeamQueue.length > 0) {
    scheduleSeamIdleDrain(ctrl);
  }
}

function scheduleSeamIdleDrain(ctrl: WebEffectsController): void {
  if (ctrl.seamIdleHandle !== null || ctrl.pendingSeamQueue.length === 0) return;
  const run = () => {
    ctrl.seamIdleHandle = null;
    ctrl.seamIdleIsNative = false;
    drainSeamQueueBatch(ctrl);
  };
  if (typeof requestIdleCallback === "function") {
    ctrl.seamIdleIsNative = true;
    ctrl.seamIdleHandle = requestIdleCallback(run, { timeout: 250 });
  } else if (typeof setTimeout === "function") {
    ctrl.seamIdleIsNative = false;
    ctrl.seamIdleHandle = setTimeout(run, 16);
  } else {
    drainSeamQueueBatch(ctrl);
  }
}

function setFocusedComposerCard(ctrl: WebEffectsController, next: MinimalElement | null): void {
  if (next && next.getAttribute?.("data-op-composer-card") !== "1") {
    next.setAttribute?.("data-op-composer-card", "1");
  }
  if (ctrl.focusedComposerCard === next) return;
  ctrl.focusedComposerCard?.removeAttribute?.("data-op-composer-focused");
  ctrl.focusedComposerCard = next;
  ctrl.focusedComposerCard?.setAttribute?.("data-op-composer-focused", "1");
}

/**
 * @param useKnownRoots Incremental batches reuse composer roots already discovered (from full
 *   passes, observer records and newly mounted subtrees) instead of a full-document query.
 */
function tagComposerElementsOnly(ctrl: WebEffectsController, useKnownRoots = false): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;

  if (ctrl.focusedComposerCard && ctrl.focusedComposerCard.isConnected === false) {
    setFocusedComposerCard(ctrl, null);
  }

  // Scope queries strictly within each composer root (never scan all document buttons)
  let composerRoots: ArrayLike<MinimalElement>;
  if (useKnownRoots) {
    for (const known of Array.from(ctrl.knownComposerRoots)) {
      if (known.isConnected === false) ctrl.knownComposerRoots.delete(known);
    }
    composerRoots = Array.from(ctrl.knownComposerRoots);
  } else {
    composerRoots = document.querySelectorAll('[data-testid="message-input-root"]');
    ctrl.knownComposerRoots.clear();
    for (let r = 0; r < composerRoots.length; r++) {
      const root = composerRoots[r];
      if (root) ctrl.knownComposerRoots.add(root);
    }
  }
  const seenStopCircles = new Set<MinimalElement>();
  const seenStopGlyphs = new Set<MinimalElement>();

  for (let r = 0; r < composerRoots.length; r++) {
    const root = composerRoots[r];
    if (!root || root.isConnected === false || typeof root.querySelectorAll !== "function") {
      continue;
    }

    // 1. Composer card
    const textareas = root.querySelectorAll("textarea");
    for (let i = 0; i < textareas.length; i++) {
      const card = findComposerCardFromTextarea(textareas[i] ?? null);
      if (card && card.getAttribute?.("data-op-composer-card") !== "1") {
        card.setAttribute?.("data-op-composer-card", "1");
      }
    }

    // 2. Composer stop buttons: target ONLY the actual circular inner element
    const composerButtons = root.querySelectorAll('button, [role="button"]');
    for (let i = 0; i < composerButtons.length; i++) {
      const btn = composerButtons[i];
      if (!btn || btn.isConnected === false) continue;

      const testId = btn.getAttribute?.("data-testid") ?? "";
      if (testId && NON_STOP_BUTTON_TESTIDS.has(testId)) continue;

      const ariaLabel = btn.getAttribute?.("aria-label") ?? "";
      const childCount = btn.childElementCount ?? 0;
      const sig = `${ariaLabel}|${testId}|${childCount}`;
      const cached = ctrl.composerButtonCache.get(btn);

      let circle: MinimalElement | null;
      if (
        cached &&
        cached.sig === sig &&
        (cached.circle === null || cached.circle.isConnected !== false) &&
        !isStopButtonWrapper(btn)
      ) {
        circle = cached.circle;
      } else {
        circle = findStopCircleTarget(btn);
        ctrl.composerButtonCache.set(btn, { sig, circle });
      }

      if (!circle || circle.isConnected === false) continue;
      seenStopCircles.add(circle);
      if (!ctrl.taggedStopCircles.has(circle)) {
        circle.setAttribute?.("data-op-stop-circle", "1");
        ctrl.taggedStopCircles.add(circle);
      }

      const inner = circle.firstElementChild;
      if (
        inner &&
        inner.tagName?.toUpperCase() === "DIV" &&
        !inner.querySelector?.("svg") &&
        typeof getComputedStyle === "function" &&
        (inner.getAttribute?.("data-op-stop-glyph") === "1" ||
          isNearWhiteColor(getComputedStyle(inner).backgroundColor))
      ) {
        seenStopGlyphs.add(inner);
        if (!ctrl.taggedStopGlyphs.has(inner)) {
          inner.setAttribute?.("data-op-stop-glyph", "1");
          ctrl.taggedStopGlyphs.add(inner);
        }
      }
    }
  }

  for (const prev of Array.from(ctrl.taggedStopCircles)) {
    if (!seenStopCircles.has(prev)) {
      prev.removeAttribute?.("data-op-stop-circle");
      ctrl.taggedStopCircles.delete(prev);
    }
  }
  for (const prev of Array.from(ctrl.taggedStopGlyphs)) {
    if (!seenStopGlyphs.has(prev)) {
      prev.removeAttribute?.("data-op-stop-glyph");
      ctrl.taggedStopGlyphs.delete(prev);
    }
  }
}

function tagProjectMonogramInSlot(slot: MinimalElement | null | undefined): void {
  if (!slot || slot.isConnected === false) return;
  const iconBox = slot.firstElementChild;
  const iconEl = iconBox?.firstElementChild;
  if (!iconEl || iconEl.tagName?.toUpperCase() !== "DIV") return;
  // Only restyle generated fallback letter tiles; never touch custom <img> or <svg> project logos.
  if (iconEl.querySelector?.("img, svg")) {
    if (iconEl.getAttribute?.("data-op-project-monogram") === "1") {
      iconEl.removeAttribute?.("data-op-project-monogram");
    }
    return;
  }
  if (iconEl.getAttribute?.("data-op-project-monogram") !== "1") {
    iconEl.setAttribute?.("data-op-project-monogram", "1");
  }
}

const PROJECT_SLOT_SELECTOR =
  '[data-testid="project-icon-only"], [data-testid^="project-status-indicator-"]';

/**
 * Without `scopeRoots`, walks the whole document (initial / preset-change pass).
 * With `scopeRoots` (incremental MutationObserver batches), only inspects slots that are, contain,
 * or enclose the newly mounted subtrees, so streaming long timelines never trigger a full-DOM
 * attribute-prefix scan.
 */
function tagProjectMonograms(scopeRoots?: readonly MinimalElement[]): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  if (!scopeRoots) {
    const slots = document.querySelectorAll(PROJECT_SLOT_SELECTOR);
    for (let i = 0; i < slots.length; i++) {
      tagProjectMonogramInSlot(slots[i]);
    }
    return;
  }
  for (const root of scopeRoots) {
    const enclosing = root.closest?.(PROJECT_SLOT_SELECTOR);
    if (enclosing) {
      tagProjectMonogramInSlot(enclosing);
      continue;
    }
    const slots = root.querySelectorAll?.(PROJECT_SLOT_SELECTOR);
    if (!slots) continue;
    for (let i = 0; i < slots.length; i++) {
      tagProjectMonogramInSlot(slots[i]);
    }
  }
}

function tagNewWorkspaceStage(ctrl: WebEffectsController): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const row = document.querySelector('[data-testid="new-workspace-ref-picker-row"]');
  ctrl.newWorkspaceRow = row && row.isConnected !== false ? row : null;
  if (ctrl.newWorkspaceRow) {
    tagNewWorkspaceStageForRow(ctrl.newWorkspaceRow);
  }
}

function tagNewWorkspaceStageForRow(row: MinimalElement): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  if (row.isConnected === false) return;

  // Desktop NewWorkspaceLayout renders a sibling title container directly above the picker row;
  // compact mode renders an empty spacer view instead.
  const prev = row.previousElementSibling;
  const hasDesktopTitle = Boolean(
    prev &&
      prev.tagName?.toUpperCase() === "DIV" &&
      !prev.querySelector?.("input, textarea, button") &&
      (prev.textContent?.trim().length ?? 0) > 0,
  );
  if (hasDesktopTitle && prev) {
    if (prev.getAttribute?.("data-op-nw-title") !== "1") {
      prev.setAttribute?.("data-op-nw-title", "1");
    }
    if (row.getAttribute?.("data-op-nw-row") !== "desktop") {
      row.setAttribute?.("data-op-nw-row", "desktop");
    }
  } else if (row.getAttribute?.("data-op-nw-row") === "desktop") {
    row.removeAttribute?.("data-op-nw-row");
  }

  // Locate ComposerDock's form container (lowest common ancestor of the picker row and composer)
  // and its parent centered stage container.
  let formEl: MinimalElement | null = row.parentElement;
  for (let hop = 0; hop < 6 && formEl; hop++) {
    if (
      formEl.querySelector?.(
        '[data-testid="message-input-root"], [data-testid="new-workspace-import-session"]',
      )
    ) {
      break;
    }
    formEl = formEl.parentElement;
  }
  if (formEl && formEl !== document.body) {
    if (formEl.getAttribute?.("data-op-nw-form") !== "1") {
      formEl.setAttribute?.("data-op-nw-form", "1");
    }
    const stageEl = formEl.parentElement;
    if (stageEl && stageEl !== document.body && stageEl.tagName?.toUpperCase() === "DIV") {
      if (stageEl.getAttribute?.("data-op-nw-stage") !== "1") {
        stageEl.setAttribute?.("data-op-nw-stage", "1");
      }
    }
  }

  // Also replace generated single-letter fallback box inside the project picker trigger.
  const projectTrigger = row.querySelector?.('[data-testid="new-workspace-project-picker-trigger"]');
  const iconBox = projectTrigger?.firstElementChild;
  const iconEl = iconBox?.firstElementChild;
  if (iconEl && iconEl.tagName?.toUpperCase() === "DIV") {
    if (iconEl.querySelector?.("img, svg") || (iconEl.textContent?.trim().length ?? 0) !== 1) {
      if (iconEl.getAttribute?.("data-op-project-monogram") === "1") {
        iconEl.removeAttribute?.("data-op-project-monogram");
      }
    } else if (iconEl.getAttribute?.("data-op-project-monogram") !== "1") {
      iconEl.setAttribute?.("data-op-project-monogram", "1");
    }
  }
}

function collectComposerRootsInSubtrees(
  ctrl: WebEffectsController,
  roots: readonly MinimalElement[],
): void {
  for (const root of roots) {
    if (root.getAttribute?.("data-testid") === "message-input-root") {
      ctrl.knownComposerRoots.add(root);
      continue;
    }
    const found = root.querySelectorAll?.('[data-testid="message-input-root"]');
    if (!found) continue;
    for (let i = 0; i < found.length; i++) {
      const el = found[i];
      if (el) ctrl.knownComposerRoots.add(el);
    }
  }
}

function tagChromeElements(
  ctrl: WebEffectsController,
  incrementalRoots?: readonly MinimalElement[],
  includeHeaders = true,
): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;

  if (!incrementalRoots || incrementalRoots.length === 0) {
    tagComposerElementsOnly(ctrl);
    tagProjectMonograms();
    tagNewWorkspaceStage(ctrl);
  } else {
    // Incremental batch: avoid three full-document scans per mutation batch. Composer roots are
    // tracked incrementally, monograms are scoped to the new subtrees, and new-workspace rows are
    // detected synchronously in the observer callback (then cached on the controller).
    collectComposerRootsInSubtrees(ctrl, incrementalRoots);
    tagComposerElementsOnly(ctrl, true);
    tagProjectMonograms(incrementalRoots);
    if (ctrl.newWorkspaceRow) {
      if (ctrl.newWorkspaceRow.isConnected === false) {
        ctrl.newWorkspaceRow = null;
      } else {
        tagNewWorkspaceStageForRow(ctrl.newWorkspaceRow);
      }
    }
  }

  if (includeHeaders) {
    tagTopWorkspaceHeaders(ctrl);
  }

  // Incremental, bounded, read/write-separated feathered seam tagging
  const activePreset = OBSIDIAN_PRISM_PRESETS.find((p) => p.id === ctrl.activePresetId);
  const themeBorderRgb = activePreset ? parseRgbChannels(activePreset.colors.border) : null;
  if (!themeBorderRgb || !ctrl.settings.softDividers) return;

  const candidates: MinimalElement[] = [];
  if (incrementalRoots && incrementalRoots.length > 0) {
    for (const root of incrementalRoots) {
      collectSeamCandidatesInSubtree(ctrl, root, candidates);
    }
  } else {
    const appRoot = (document.getElementById("root") as MinimalElement | null) ?? document.body;
    if (appRoot) {
      collectSeamCandidatesInSubtree(ctrl, appRoot, candidates);
    }
  }

  if (candidates.length === 0) return;

  for (const candidate of candidates) {
    ctrl.pendingSeamQueue.push(candidate);
  }

  // Process first bounded chunk immediately, yield overflow to idle callback
  drainSeamQueueBatch(ctrl);
}

function maybeContainsWorkspaceChrome(el: MinimalElement): boolean {
  const testId = el.getAttribute?.("data-testid") ?? "";
  if (testId === "workspace-tabs-row" || testId.startsWith("workspace-pane-")) {
    return true;
  }
  return Boolean(
    el.querySelector?.('[data-testid="workspace-tabs-row"], [data-testid^="workspace-pane-"]'),
  );
}

function scheduleTagChromeElements(
  ctrl: WebEffectsController,
  records?: readonly MinimalMutationRecord[],
): void {
  if (records && records.length > 0) {
    let sawComposer = false;
    let sawChrome = false;
    const targetState = new Map<MinimalElement, "skip" | "composer" | "chrome">();

    for (const rec of records) {
      const target = rec.target;
      if (!target || typeof target.closest !== "function") continue;

      let state = targetState.get(target);
      if (state === undefined) {
        const skippedAncestor = target.closest(SEAM_SKIP_ANCESTOR);
        if (skippedAncestor) {
          state =
            skippedAncestor.getAttribute?.("data-testid") === "message-input-root"
              ? "composer"
              : "skip";
          if (state === "composer") ctrl.knownComposerRoots.add(skippedAncestor);
        } else {
          state = "chrome";
        }
        targetState.set(target, state);
      }

      if (state === "skip") continue;
      if (state === "composer") {
        sawComposer = true;
        continue;
      }

      if (rec.addedNodes && rec.addedNodes.length > 0) {
        for (let i = 0; i < rec.addedNodes.length; i++) {
          const added = rec.addedNodes[i];
          if (!added || added.isConnected === false) continue;
          const addedTag = added.tagName?.toUpperCase();
          if (addedTag !== "DIV") {
            // A custom project logo (<img>/<svg>) swapped into an existing icon slot: re-evaluate
            // just that slot (incremental batches no longer rescan every slot in the document).
            if (addedTag === "IMG" || addedTag === "SVG") {
              const slot = target.closest(PROJECT_SLOT_SELECTOR);
              if (slot) tagProjectMonogramInSlot(slot);
            }
            continue;
          }
          const addedTestId = added.getAttribute?.("data-testid") ?? "";
          if (addedTestId && SEAM_SKIP_TESTIDS.has(addedTestId)) {
            if (addedTestId === "message-input-root") {
              sawComposer = true;
              ctrl.knownComposerRoots.add(added);
            }
            continue;
          }
          // Tag newly mounted project icon slots synchronously (pre-paint) to prevent 1-frame flash.
          if (
            addedTestId === "project-icon-only" ||
            addedTestId.startsWith("project-status-indicator-")
          ) {
            tagProjectMonogramInSlot(added);
          }
          if (
            addedTestId === "new-workspace-ref-picker-row" ||
            added.querySelector?.('[data-testid="new-workspace-ref-picker-row"]')
          ) {
            tagNewWorkspaceStage(ctrl);
          }
          if (ctrl.pendingChromeRoots.size < 256) {
            ctrl.pendingChromeRoots.add(added);
          } else {
            ctrl.pendingFullScan = true;
          }
          if (!ctrl.pendingHeaderScan && maybeContainsWorkspaceChrome(added)) {
            ctrl.pendingHeaderScan = true;
          }
          sawChrome = true;
        }
      }
    }

    if (!sawChrome && !sawComposer) return;
    if (sawComposer) {
      ctrl.pendingComposerScan = true;
    }
  }

  if (ctrl.chromeTagTimer !== null || typeof setTimeout !== "function") return;
  ctrl.chromeTagTimer = setTimeout(() => {
    ctrl.chromeTagTimer = null;
    const roots = Array.from(ctrl.pendingChromeRoots).filter((el) => el.isConnected !== false);
    const composerChanged = ctrl.pendingComposerScan;
    const includeHeaders = ctrl.pendingHeaderScan;
    const fullScan = ctrl.pendingFullScan;
    ctrl.pendingChromeRoots.clear();
    ctrl.pendingComposerScan = false;
    ctrl.pendingHeaderScan = false;
    ctrl.pendingFullScan = false;

    if (fullScan) {
      // Root cap overflowed (e.g. whole workspace pane remount): one bounded full pass.
      tagChromeElements(ctrl, undefined, true);
    } else if (roots.length > 0) {
      tagChromeElements(ctrl, roots, includeHeaders);
    } else if (composerChanged) {
      tagComposerElementsOnly(ctrl, ctrl.knownComposerRoots.size > 0);
    }
    // Otherwise every newly mounted chrome subtree was already unmounted (transient streaming /
    // tooltip / virtualized-row churn): nothing left to tag, so skip the former full-document rescan.
  }, 140);
}

function clearRootAttributes(root: MinimalElement): void {
  delete root.dataset.obsidianPrism;
  delete root.dataset.opRibbon;
  delete root.dataset.opAmbient;
  delete root.dataset.opAnim;
  delete root.dataset.opDividers;
  delete root.dataset.opGlass;
  delete root.dataset.opFocus;
  delete root.dataset.opSidebar;
  delete root.dataset.opCompactSidebar;
  delete root.dataset.opHarnessIcons;
  delete root.dataset.opComposer;
  delete root.dataset.opMotion;
  delete root.dataset.opFont;
  delete root.dataset.opLigatures;
  delete root.dataset.opHidden;
}

function syncVisibilityAttribute(): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  document.documentElement.dataset.opHidden = document.hidden ? "1" : "0";
}

function syncDocumentAttributes(ctrl: WebEffectsController): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const root = document.documentElement;

  if (!ctrl.settings.effectsEnabled) {
    if (ctrl.lastSyncKey === "disabled") return;
    ctrl.activePresetId = null;
    ctrl.lastSyncKey = "disabled";
    clearRootAttributes(root);
    return;
  }

  const detected = detectActiveObsidianPreset();
  const presetChanged = detected !== ctrl.activePresetId;
  ctrl.activePresetId = detected;
  if (!detected) {
    if (ctrl.lastSyncKey === "none") return;
    ctrl.lastSyncKey = "none";
    clearRootAttributes(root);
    return;
  }

  const syncKey = `${detected}|${JSON.stringify(ctrl.settings)}`;
  if (syncKey === ctrl.lastSyncKey) return;
  ctrl.lastSyncKey = syncKey;

  if (presetChanged) {
    ctrl.checkedSeamNodes = new WeakSet<MinimalElement>();
    ctrl.checkedHeaderNodes = new WeakSet<MinimalElement>();
    ctrl.pendingSeamQueue = [];
  }

  root.dataset.obsidianPrism = detected;
  root.dataset.opRibbon = ctrl.settings.topRibbon ? "on" : "off";
  root.dataset.opAmbient = ctrl.settings.ambientIntensity;
  root.dataset.opAnim = ctrl.settings.animatedPrism ? "on" : "off";
  root.dataset.opDividers = ctrl.settings.softDividers ? "on" : "off";
  root.dataset.opGlass = ctrl.settings.glassBlur ? "on" : "off";
  root.dataset.opFocus = ctrl.settings.prismFocus ? "on" : "off";
  root.dataset.opSidebar = ctrl.settings.sidebarPolish ? "on" : "off";
  root.dataset.opCompactSidebar = ctrl.settings.compactSidebar ? "on" : "off";
  root.dataset.opHarnessIcons = ctrl.settings.sidebarHarnessIcons ? "on" : "off";
  root.dataset.opComposer = ctrl.settings.composerPolish ? "on" : "off";
  root.dataset.opMotion = ctrl.settings.smoothTransitions ? "on" : "off";
  root.dataset.opFont = ctrl.settings.fontPreset;
  root.dataset.opLigatures = ctrl.settings.codeLigatures ? "on" : "off";
  syncVisibilityAttribute();
  tagChromeElements(ctrl, undefined, true);
}

function scheduleSync(ctrl: WebEffectsController): void {
  if (ctrl.scheduledFrame !== null) return;
  if (typeof requestAnimationFrame === "function") {
    ctrl.scheduledFrame = requestAnimationFrame(() => {
      ctrl.scheduledFrame = null;
      syncDocumentAttributes(ctrl);
    });
  } else {
    syncDocumentAttributes(ctrl);
  }
}

/**
 * Paseo reuses a single Unistyles theme slot (`pluginDark` / `pluginLight`) across all
 * dark or light plugin themes and mutates CSS variables via CSSOM `insertRule`/`deleteRule`
 * without altering `<html class>` or `<head>` childList. Resync immediately on the next
 * animation frame plus one short post-commit follow-up to catch async theme writes.
 */
function scheduleThemeResync(ctrl: WebEffectsController): void {
  scheduleSync(ctrl);
  if (typeof setTimeout !== "function") return;
  if (ctrl.themeFollowUpTimer != null && typeof clearTimeout === "function") {
    clearTimeout(ctrl.themeFollowUpTimer);
  }
  ctrl.themeFollowUpTimer = setTimeout(() => {
    ctrl.themeFollowUpTimer = null;
    if (ctrl.refCount > 0) {
      syncDocumentAttributes(ctrl);
    }
  }, 85);
}

export function syncPrismWebTheme(): void {
  const ctrl = getController();
  if (!ctrl || Platform.OS !== "web" || ctrl.refCount <= 0) return;
  scheduleThemeResync(ctrl);
}

function hasRelevantStyleMutation(records: readonly MinimalMutationRecord[]): boolean {
  for (const rec of records) {
    if (rec.type === "attributes") return true;
    const lists = [rec.addedNodes, rec.removedNodes];
    for (const list of lists) {
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const tag = list[i]?.tagName?.toUpperCase();
        if (tag === "STYLE" || tag === "LINK") {
          return true;
        }
      }
    }
  }
  return false;
}

export function updatePrismWebEffects(settings: ObsidianPrismEffectsSettings): void {
  const ctrl = getController();
  if (!ctrl) return;
  ctrl.settings = { ...settings };
  if (Platform.OS !== "web" || ctrl.refCount <= 0) return;
  syncDocumentAttributes(ctrl);
}

export function installPrismWebEffects(initial: ObsidianPrismEffectsSettings): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") {
    return () => {};
  }

  let ctrl = getController();
  const isFirstInstall = !ctrl || ctrl.refCount <= 0;
  if (!ctrl) {
    ctrl = createController(initial);
  }
  // Hot-reload: a controller created by an older plugin build (kept alive by another host)
  // may predate newer fields.
  if (!ctrl.knownComposerRoots) ctrl.knownComposerRoots = new Set<MinimalElement>();
  if (ctrl.newWorkspaceRow === undefined) ctrl.newWorkspaceRow = null;
  ctrl.settings = { ...initial };
  ctrl.refCount += 1;

  let styleEl = document.getElementById(STYLE_ELEMENT_ID) as MinimalStyleElement | null;
  const nextCss = buildWebEffectsCss();
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ELEMENT_ID;
    document.head.append(styleEl);
  }
  const cssChanged = styleEl.textContent !== nextCss;
  if (cssChanged) {
    styleEl.textContent = nextCss;
    ctrl.lastSyncKey = null;
  }

  if (isFirstInstall) {
    syncDocumentAttributes(ctrl);

    if (typeof MutationObserver === "function") {
      ctrl.activeObserver?.disconnect();
      const activeCtrl = ctrl;
      const observer = new MutationObserver((records) => {
        if (hasRelevantStyleMutation(records)) {
          scheduleSync(activeCtrl);
        }
      });
      // Watch only direct style/link additions in head (ignore <title> characterData churn)
      observer.observe(document.head, { childList: true });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });
      if (document.body) {
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ["class", "style"],
        });
        ctrl.bodyObserver?.disconnect();
        const bObs = new MutationObserver((records) => scheduleTagChromeElements(activeCtrl, records));
        bObs.observe(document.body, { childList: true, subtree: true });
        ctrl.bodyObserver = bObs;
      }
      ctrl.activeObserver = observer;
    }

    const activeCtrl = ctrl;
    ctrl.onFocusIn = (event: MinimalFocusEvent) => {
      scheduleSync(activeCtrl);
      setFocusedComposerCard(activeCtrl, findComposerCardFromTarget(event.target));
    };
    ctrl.onFocusOut = (event: MinimalFocusEvent) => {
      if (!activeCtrl.focusedComposerCard) return;
      if (event.relatedTarget && activeCtrl.focusedComposerCard.contains?.(event.relatedTarget)) {
        return;
      }
      setFocusedComposerCard(activeCtrl, null);
    };
    ctrl.onVisibilityChange = () => {
      syncVisibilityAttribute();
      if (!document.hidden) {
        scheduleSync(activeCtrl);
      }
    };
    document.addEventListener("focusin", ctrl.onFocusIn, true);
    document.addEventListener("focusout", ctrl.onFocusOut, true);
    document.addEventListener("visibilitychange", ctrl.onVisibilityChange, false);
    setFocusedComposerCard(ctrl, findComposerCardFromTarget(document.activeElement));

    if (typeof matchMedia === "function") {
      ctrl.colorSchemeQuery = matchMedia("(prefers-color-scheme: dark)");
      ctrl.onColorSchemeChange = () => scheduleThemeResync(activeCtrl);
      ctrl.colorSchemeQuery.addEventListener("change", ctrl.onColorSchemeChange);
    }
  } else {
    syncDocumentAttributes(ctrl);
  }

  // Always ensure CSSOM theme-switch interaction listeners are attached (including after
  // hot-reload when another host kept ctrl.refCount > 0).
  if (!ctrl.onThemeClick) {
    const activeCtrl = ctrl;
    ctrl.onThemeClick = () => {
      scheduleThemeResync(activeCtrl);
    };
    document.addEventListener("click", ctrl.onThemeClick, true);
  }
  if (!ctrl.onThemeKeyUp) {
    const activeCtrl = ctrl;
    ctrl.onThemeKeyUp = (event: MinimalFocusEvent) => {
      // Typing in the composer / free-text areas (Space, arrows, Enter) can never switch the
      // theme; skip the double getComputedStyle preset re-detection on every such keystroke.
      if (isFreeTextEntryTarget(event.target)) return;
      const k = event.key;
      if (
        k === "Enter" ||
        k === " " ||
        k === "ArrowUp" ||
        k === "ArrowDown" ||
        k === "ArrowLeft" ||
        k === "ArrowRight" ||
        k === "Escape"
      ) {
        scheduleThemeResync(activeCtrl);
      }
    };
    document.addEventListener("keyup", ctrl.onThemeKeyUp, true);
  }

  let disposedThisHandle = false;
  return () => {
    if (disposedThisHandle) return;
    disposedThisHandle = true;

    const current = getController();
    if (!current) return;

    current.refCount = Math.max(0, current.refCount - 1);
    // Multi-host protection: keep observers & styles alive until the last host unloads.
    if (current.refCount > 0) {
      return;
    }

    if (current.onFocusIn) document.removeEventListener("focusin", current.onFocusIn, true);
    if (current.onFocusOut) document.removeEventListener("focusout", current.onFocusOut, true);
    if (current.onVisibilityChange) {
      document.removeEventListener("visibilitychange", current.onVisibilityChange, false);
    }
    if (current.onThemeClick) {
      document.removeEventListener("click", current.onThemeClick, true);
    }
    if (current.onThemeKeyUp) {
      document.removeEventListener("keyup", current.onThemeKeyUp, true);
    }
    if (current.colorSchemeQuery && current.onColorSchemeChange) {
      current.colorSchemeQuery.removeEventListener("change", current.onColorSchemeChange);
    }
    current.activeObserver?.disconnect();
    current.bodyObserver?.disconnect();
    if (current.scheduledFrame !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(current.scheduledFrame);
    }
    if (current.themeFollowUpTimer != null && typeof clearTimeout === "function") {
      clearTimeout(current.themeFollowUpTimer);
    }
    if (current.chromeTagTimer !== null && typeof clearTimeout === "function") {
      clearTimeout(current.chromeTagTimer);
    }
    cancelSeamIdleWork(current);

    setFocusedComposerCard(current, null);
    current.taggedStopCircles.clear();
    current.taggedStopGlyphs.clear();
    current.pendingChromeRoots.clear();
    current.pendingSeamQueue = [];
    current.newWorkspaceRow = null;
    current.knownComposerRoots?.clear();

    const taggedNodes = document.querySelectorAll(
      "[data-op-composer-card], [data-op-composer-focused], [data-op-stop-circle], [data-op-stop-glyph], [data-op-seam], [data-op-top-header], [data-op-project-monogram], [data-op-nw-stage], [data-op-nw-form], [data-op-nw-title], [data-op-nw-row]",
    );
    for (let i = 0; i < taggedNodes.length; i++) {
      const node = taggedNodes[i];
      node?.removeAttribute?.("data-op-composer-card");
      node?.removeAttribute?.("data-op-composer-focused");
      node?.removeAttribute?.("data-op-stop-circle");
      node?.removeAttribute?.("data-op-stop-glyph");
      node?.removeAttribute?.("data-op-seam");
      node?.removeAttribute?.("data-op-top-header");
      node?.removeAttribute?.("data-op-project-monogram");
      node?.removeAttribute?.("data-op-nw-stage");
      node?.removeAttribute?.("data-op-nw-form");
      node?.removeAttribute?.("data-op-nw-title");
      node?.removeAttribute?.("data-op-nw-row");
    }

    const existing = document.getElementById(STYLE_ELEMENT_ID) as MinimalStyleElement | null;
    existing?.remove();
    clearRootAttributes(document.documentElement);
    delete (globalThis as Record<PropertyKey, unknown>)[CONTROLLER_KEY];
  };
}
