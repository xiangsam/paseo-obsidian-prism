import {
  getPaseoClient,
  type PluginClientContext,
} from "@getpaseo/plugin/client";
import { Platform } from "react-native";

interface MinimalDomElement {
  dataset: Record<string, string | undefined>;
  tagName?: string;
  getAttribute?(name: string): string | null;
  closest?(selector: string): MinimalDomElement | null;
  querySelector?(selector: string): MinimalDomElement | null;
  querySelectorAll?(selector: string): ArrayLike<MinimalDomElement>;
}

interface MinimalDomMutationRecord {
  type?: string;
  target: MinimalDomElement | null;
  addedNodes: ArrayLike<MinimalDomElement>;
}

interface MinimalDomDocument {
  body: MinimalDomElement | null;
  querySelector(selector: string): MinimalDomElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
}

interface MinimalDomObserver {
  observe(
    target: MinimalDomElement,
    options: {
      childList?: boolean;
      subtree?: boolean;
      attributes?: boolean;
      attributeFilter?: string[];
    },
  ): void;
  disconnect(): void;
}

declare const document: MinimalDomDocument | undefined;
declare const MutationObserver:
  | (new (cb: (records: readonly MinimalDomMutationRecord[]) => void) => MinimalDomObserver)
  | undefined;
declare const requestAnimationFrame: ((cb: () => void) => number) | undefined;
declare const cancelAnimationFrame: ((id: number) => void) | undefined;

const ICON_TESTID_PREFIX = "sidebar-row-project-icon-";
const WORKSPACE_ROW_PREFIX = "sidebar-workspace-row-";
const SIDEBAR_LIST_SELECTOR =
  '[data-testid="sidebar-status-list-scroll"], [data-testid="sidebar-project-workspace-list-scroll"], [data-testid="sidebar-pinned-list"], [data-testid="sidebar-project-list"]';
const NON_SIDEBAR_HOT_SELECTOR =
  '[data-testid="message-input-root"], [data-testid="agent-timeline"], [data-testid="chat-timeline"], [data-paseo-markdown-tag]';
const SYNC_DOM_SELECTOR = `[data-testid^="${ICON_TESTID_PREFIX}"], [data-testid^="${WORKSPACE_ROW_PREFIX}"], [data-op-harness-dot]`;

function svgMaskDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// Authentic Paseo / official Harness SVGs (monochrome mask + crisp brand tint per theme)
const HARNESS_SVG_MASKS: Record<string, string> = {
  claude: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" fill-rule="evenodd"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>',
  ),
  codex: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" fill-rule="evenodd"><path d="M21.55 10.004a5.416 5.416 0 00-.478-4.501c-1.217-2.09-3.662-3.166-6.05-2.66A5.59 5.59 0 0010.831 1C8.39.995 6.224 2.546 5.473 4.838A5.553 5.553 0 001.76 7.496a5.487 5.487 0 00.691 6.5 5.416 5.416 0 00.477 4.502c1.217 2.09 3.662 3.165 6.05 2.66A5.586 5.586 0 0013.168 23c2.443.006 4.61-1.546 5.361-3.84a5.553 5.553 0 003.715-2.66 5.488 5.488 0 00-.693-6.497v.001zm-8.381 11.558a4.199 4.199 0 01-2.675-.954c.034-.018.093-.05.132-.074l4.44-2.53a.71.71 0 00.364-.623v-6.176l1.877 1.069c.02.01.033.029.036.05v5.115c-.003 2.274-1.87 4.118-4.174 4.123zM4.192 17.78a4.059 4.059 0 01-.498-2.763c.032.02.09.055.131.078l4.44 2.53c.225.13.504.13.73 0l5.42-3.088v2.138a.068.068 0 01-.027.057L9.9 19.288c-1.999 1.136-4.552.46-5.707-1.51h-.001zM3.023 8.216A4.15 4.15 0 015.198 6.41l-.002.151v5.06a.711.711 0 00.364.624l5.42 3.087-1.876 1.07a.067.067 0 01-.063.005l-4.489-2.559c-1.995-1.14-2.679-3.658-1.53-5.63h.001zm15.417 3.54l-5.42-3.088L14.896 7.6a.067.067 0 01.063-.006l4.489 2.557c1.998 1.14 2.683 3.662 1.529 5.633a4.163 4.163 0 01-2.174 1.807V12.38a.71.71 0 00-.363-.623zm1.867-2.773a6.04 6.04 0 00-.132-.078l-4.44-2.53a.731.731 0 00-.729 0l-5.42 3.088V7.325a.068.068 0 01.027-.057L14.1 4.713c2-1.137 4.555-.46 5.707 1.513.487.833.664 1.809.499 2.757h.001zm-11.741 3.81l-1.877-1.068a.065.065 0 01-.036-.051V6.559c.001-2.277 1.873-4.122 4.181-4.12.976 0 1.92.338 2.671.954-.034.018-.092.05-.131.073l-4.44 2.53a.71.71 0 00-.365.623l-.003 6.173v.002zm1.02-2.168L12 9.25l2.414 1.375v2.75L12 14.75l-2.415-1.375v-2.75z"/></svg>',
  ),
  pi: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="100 100 600 600" fill="black"><path fill-rule="evenodd" d="M165.29 165.29 H517.36 V400 H400 V517.36 H282.65 V634.72 H165.29 Z M282.65 282.65 V400 H400 V282.65 Z"/><path d="M517.36 400 H634.72 V634.72 H517.36 Z"/></svg>',
  ),
  opencode: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="96 64 288 384" fill="black"><path opacity="0.45" d="M320 224V352H192V224H320Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z"/></svg>',
  ),
  antigravity: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black"><path transform="translate(12 12) scale(0.24) translate(-55.738 -56.945)" d="M89.6992 93.695C94.3659 97.195 101.366 94.8617 94.9492 88.445C75.6992 69.7783 79.7825 18.445 55.8659 18.445C31.9492 18.445 36.0325 69.7783 16.7825 88.445C9.78251 95.445 17.3658 97.195 22.0325 93.695C40.1159 81.445 38.9492 59.8617 55.8659 59.8617C72.7825 59.8617 71.6159 81.445 89.6992 93.695Z"/></svg>',
  ),
  kiro: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" fill-rule="evenodd"><path d="M7.97 16.376c-1.644 3.642 1.86 4.556 4.443 2.424.76 2.39 3.608.607 4.631-1.247 2.251-4.084 1.342-8.249 1.108-9.108-1.6-5.859-9.6-5.869-10.976.03-.323 1.033-.328 2.206-.507 3.423-.09.617-.16 1.009-.393 1.655-.139.373-.323.7-.62 1.257-.458.865-.264 2.53 2.101 1.665l.224-.1h-.01l-.001.001zM12.722 10.985c-.656 0-.755-.785-.755-1.252 0-.423.074-.756.218-.97a.61.61 0 01.537-.283c.229 0 .428.095.567.289.159.218.243.55.243.964 0 .785-.303 1.252-.805 1.252h-.005zm2.703 0c-.656 0-.755-.785-.755-1.252 0-.423.074-.756.219-.97a.61.61 0 01.536-.283c.229 0 .428.095.567.289.159.218.243.55.243.964 0 .785-.303 1.252-.805 1.252h-.005z"/></svg>',
  ),
  minimax: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" fill-rule="evenodd"><path d="M16.278 2c1.156 0 2.093.927 2.093 2.07v12.501a.74.74 0 00.744.709.74.74 0 00.743-.709V9.099a2.06 2.06 0 012.071-2.049A2.06 2.06 0 0124 9.1v6.561a.649.649 0 01-.652.645.649.649 0 01-.653-.645V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v7.472a2.037 2.037 0 01-2.048 2.026 2.037 2.037 0 01-2.048-2.026v-12.5a.785.785 0 00-.788-.753.785.785 0 00-.789.752l-.001 15.904A2.037 2.037 0 0113.441 22a2.037 2.037 0 01-2.048-2.026V18.04c0-.356.292-.645.652-.645.36 0 .652.289.652.645v1.934c0 .263.142.506.372.638.23.131.514.131.744 0a.734.734 0 00.372-.638V4.07c0-1.143.937-2.07 2.093-2.07zm-5.674 0c1.156 0 2.093.927 2.093 2.07v11.523a.648.648 0 01-.652.645.648.648 0 01-.652-.645V4.07a.785.785 0 00-.789-.78.785.785 0 00-.789.78v14.013a2.06 2.06 0 01-2.07 2.048 2.06 2.06 0 01-2.071-2.048V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v3.8a2.06 2.06 0 01-2.071 2.049A2.06 2.06 0 010 12.9v-1.378c0-.357.292-.646.652-.646.36 0 .653.29.653.646V12.9c0 .418.343.757.766.757s.766-.339.766-.757V9.099a2.06 2.06 0 012.07-2.048 2.06 2.06 0 012.071 2.048v8.984c0 .419.343.758.767.758.423 0 .766-.339.766-.758V4.07c0-1.143.937-2.07 2.093-2.07z"/></svg>',
  ),
  omp: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 56 56" fill="black"><path d="M10 14h44v9H43v33h-9V23h-9v22h-9V23H10z"/></svg>',
  ),
  gemini: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black"><path d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10z"/></svg>',
  ),
  cursor: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3L18.6 8 12 11.7 5.4 8 12 4.3zM5 9.9l6 3.4v6.4l-6-3.3V9.9zm14 0v6.5l-6 3.3v-6.4l6-3.4z"/></svg>',
  ),
  bot: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>',
  ),
  folder: svgMaskDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  ),
};

const HARNESS_COLORS_DARK: Record<string, string> = {
  claude: "#DE7356",
  codex: "#D8DEE9",
  pi: "#9B9EFF",
  opencode: "#7CC4FA",
  antigravity: "#B096FF",
  kiro: "#A78BFA",
  minimax: "#F472B6",
  omp: "#2DD4BF",
  gemini: "#60A5FA",
  cursor: "#E2E8F0",
  bot: "#9CA3AF",
  folder: "var(--op-monogram-fg, #8E95A5)",
};

const HARNESS_COLORS_LIGHT: Record<string, string> = {
  claude: "#C85A38",
  codex: "#1F2937",
  pi: "#4F46E5",
  opencode: "#2563EB",
  antigravity: "#6D28D9",
  kiro: "#6D28D9",
  minimax: "#DB2777",
  omp: "#0F766E",
  gemini: "#2563EB",
  cursor: "#1E293B",
  bot: "#64748B",
  folder: "var(--op-monogram-fg, #64748B)",
};

export function normalizeHarnessProvider(raw: string | null | undefined): string {
  const lower = (raw ?? "").trim().toLowerCase().split("/")[0] ?? "";
  if (!lower) return "bot";
  if (lower.includes("claude")) return "claude";
  if (lower.includes("codex") || lower === "openai") return "codex";
  if (lower === "pi" || lower.startsWith("pi-") || lower === "pi_agent") return "pi";
  if (lower.includes("opencode")) return "opencode";
  if (lower.includes("antigravity") || lower === "agy") return "antigravity";
  if (lower.includes("kiro")) return "kiro";
  if (lower.includes("minimax")) return "minimax";
  if (lower === "omp" || lower.startsWith("omp-")) return "omp";
  if (lower.includes("gemini")) return "gemini";
  if (lower.includes("cursor")) return "cursor";
  return "bot";
}

function buildHarnessRulesCss(): string {
  const darkVars = Object.entries(HARNESS_COLORS_DARK)
    .map(([k, color]) => `  --op-harness-${k}: ${color};`)
    .join("\n");
  const lightVars = Object.entries(HARNESS_COLORS_LIGHT)
    .map(([k, color]) => `  --op-harness-${k}: ${color};`)
    .join("\n");

  const perProviderRules = Object.entries(HARNESS_SVG_MASKS)
    .map(
      ([k, mask]) => `html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness="${k}"] > div::before,
html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid="workspace-status-indicator-done"][data-op-harness-dot="${k}"]::before {
  background-color: var(--op-harness-${k});
  -webkit-mask-image: ${mask};
  mask-image: ${mask};
}`,
    )
    .join("\n\n");

  return `
/* 4.5. Sidebar workspace Harness / Provider icons (Orca-style) */
html[data-obsidian-prism="obsidian-prism"],
html[data-obsidian-prism="obsidian-warm"] {
${darkVars}
}

html[data-obsidian-prism="obsidian-crystal"],
html[data-obsidian-prism="obsidian-alabaster"] {
${lightVars}
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness] > div {
  position: relative !important;
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
}

/*
 * Paseo wraps ProjectIconView in withUnistyles(), which emits an intermediate
 * <div style="display: contents">. Setting opacity: 0 on a display:contents
 * wrapper is a CSS no-op, so we must use display: none !important to completely
 * remove the colored project box / initial tile while preserving the sibling
 * [data-testid="project-status-badge"] running/attention overlay.
 */
html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness] > div > :not([data-testid="project-status-badge"]) {
  display: none !important;
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness] > div > [data-testid="project-status-badge"] {
  z-index: 2 !important;
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness] > div::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: 16px 16px;
  mask-size: 16px 16px;
  pointer-events: none;
  transition: transform 140ms ease, opacity 140ms ease;
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="sidebar-workspace-row-"]:hover [data-testid^="${ICON_TESTID_PREFIX}"][data-op-harness] > div::before,
html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid^="sidebar-workspace-row-"]:hover [data-testid="workspace-status-indicator-done"][data-op-harness-dot]::before {
  transform: scale(1.06);
}

/*
 * Group-by-Project mode: replace ONLY the idle dot (workspace-status-indicator-done)
 * with a crisp 14x14 Harness icon. Scoping strictly to [data-testid="workspace-status-indicator-done"]
 * ensures React reusing the same DOM <div> when transitioning done -> running/loading/needs_input/attention
 * can NEVER hide the live spinning StatusRing or alert badge.
 */
html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid="workspace-status-indicator-done"][data-op-harness-dot] {
  position: relative !important;
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid="workspace-status-indicator-done"][data-op-harness-dot] > * {
  display: none !important;
}

html[data-obsidian-prism][data-op-harness-icons="on"] [data-testid="workspace-status-indicator-done"][data-op-harness-dot]::before {
  content: "";
  position: absolute;
  inset: 0;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: 14px 14px;
  mask-size: 14px 14px;
  pointer-events: none;
  transition: transform 140ms ease, opacity 140ms ease;
}

${perProviderRules}
`;
}

export const SIDEBAR_HARNESS_ICON_CSS = buildHarnessRulesCss();

interface TrackedAgent {
  id: string;
  workspaceId: string | null;
  provider: string;
  status: string;
  requiresAttention: boolean;
  updatedAtMs: number;
  archived: boolean;
  background: boolean;
}

interface HostTracker {
  agents: Map<string, TrackedAgent>;
  loaded: boolean;
  /** Value of `loaded` at the last DOM sync request (null = never synced). */
  syncedLoaded: boolean | null;
  cleanup: () => void;
}

const harnessEnabledListeners = new Set<(enabled: boolean) => void>();
let harnessEnabledGlobal = true;

export function setSidebarHarnessIconsEnabled(enabled: boolean): void {
  harnessEnabledGlobal = enabled;
  for (const listener of harnessEnabledListeners) {
    listener(enabled);
  }
}

export function subscribeSidebarHarnessIconsEnabled(
  listener: (enabled: boolean) => void,
): () => void {
  harnessEnabledListeners.add(listener);
  return () => {
    harnessEnabledListeners.delete(listener);
  };
}

export function isSidebarHarnessIconsEnabled(): boolean {
  return harnessEnabledGlobal;
}

export interface SidebarHarnessIconController {
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

function scoreAgentPriority(a: TrackedAgent): number {
  const isRunning = a.status === "running" || a.status === "initializing";
  if (isRunning) return 3;
  if (a.requiresAttention) return 2;
  return 1;
}

function toTrackedAgent(raw: Record<string, unknown>): TrackedAgent | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  return {
    id,
    workspaceId: typeof raw.workspaceId === "string" ? raw.workspaceId : null,
    provider: typeof raw.provider === "string" ? raw.provider : "",
    status: typeof raw.status === "string" ? raw.status : "idle",
    requiresAttention: Boolean(raw.requiresAttention),
    updatedAtMs:
      typeof raw.updatedAt === "string" ? Date.parse(raw.updatedAt) || 0 : 0,
    archived: Boolean(raw.archivedAt),
    background: Boolean(raw.background),
  };
}

export function createSidebarHarnessIconController(
  client?: PluginClientContext,
): SidebarHarnessIconController {
  if (Platform.OS !== "web" || typeof document === "undefined") {
    return { setEnabled: () => {}, dispose: () => {} };
  }

  let enabled = false;
  let disposed = false;
  let observer: MinimalDomObserver | null = null;
  let scheduledFrame: number | null = null;
  const hostTrackers = new Map<string, HostTracker>();
  const workspaceHarness = new Map<string, string>();
  const isAlmaViewActive = (): boolean => Boolean(client?.sidebarView?.isActive("alma-compact"));
  let unsubSidebarView: (() => void) | null = null;

  function recomputeHostWorkspaces(serverId: string): void {
    const tracker = hostTrackers.get(serverId);
    if (!tracker) return;

    const bestByWorkspace = new Map<string, TrackedAgent>();
    for (const agent of tracker.agents.values()) {
      if (agent.archived || agent.background || !agent.workspaceId) continue;
      const existing = bestByWorkspace.get(agent.workspaceId);
      if (!existing) {
        bestByWorkspace.set(agent.workspaceId, agent);
        continue;
      }
      const pNew = scoreAgentPriority(agent);
      const pOld = scoreAgentPriority(existing);
      if (pNew > pOld || (pNew === pOld && agent.updatedAtMs > existing.updatedAtMs)) {
        bestByWorkspace.set(agent.workspaceId, agent);
      }
    }

    // Diff against the previous mapping for this serverId. Agent upserts arrive on every
    // activity tick while agents stream, so only touch the DOM when a harness actually changed
    // (otherwise every streamed chunk would trigger full-document sidebar scans).
    const prefix = `${serverId}:`;
    let changed = false;
    for (const key of Array.from(workspaceHarness.keys())) {
      if (key.startsWith(prefix) && !bestByWorkspace.has(key.slice(prefix.length))) {
        workspaceHarness.delete(key);
        changed = true;
      }
    }

    for (const [wsId, agent] of bestByWorkspace.entries()) {
      const key = `${prefix}${wsId}`;
      const harness = normalizeHarnessProvider(agent.provider);
      if (workspaceHarness.get(key) !== harness) {
        workspaceHarness.set(key, harness);
        changed = true;
      }
    }

    // `loaded` flips unmatched rows to the "folder" fallback, so it also needs a DOM pass.
    if (changed || tracker.syncedLoaded !== tracker.loaded) {
      tracker.syncedLoaded = tracker.loaded;
      scheduleDomSync();
    }
  }

  function ensureHostSubscribed(serverId: string): void {
    if (!enabled || disposed || !serverId || hostTrackers.has(serverId)) return;

    const agents = new Map<string, TrackedAgent>();
    let releaseListSub: (() => void) | null = null;
    let unsubEvents: (() => void) | null = null;
    let trackerDisposed = false;

    const tracker: HostTracker = {
      agents,
      loaded: false,
      syncedLoaded: null,
      cleanup: () => {
        trackerDisposed = true;
        try {
          unsubEvents?.();
        } catch {
          // ignore
        }
        try {
          releaseListSub?.();
        } catch {
          // ignore
        }
        agents.clear();
      },
    };
    hostTrackers.set(serverId, tracker);

    try {
      const api = getPaseoClient(serverId);

      unsubEvents = api.agents.subscribe((update) => {
        if (trackerDisposed) return;
        if (update.kind === "remove") {
          agents.delete(update.agentId);
        } else if (update.kind === "upsert" && update.agent) {
          const parsed = toTrackedAgent(update.agent as unknown as Record<string, unknown>);
          if (parsed) agents.set(parsed.id, parsed);
        }
        recomputeHostWorkspaces(serverId);
      });

      void api.agents
        .list({ scope: "active", subscribe: {} })
        .then((res) => {
          if (trackerDisposed) {
            void res.subscription?.release();
            return;
          }
          if (res.subscription) {
            releaseListSub = () => {
              void res.subscription?.release();
            };
          }
          for (const entry of res.entries) {
            const parsed = toTrackedAgent(entry.agent as unknown as Record<string, unknown>);
            if (parsed) agents.set(parsed.id, parsed);
          }
          tracker.loaded = true;
          recomputeHostWorkspaces(serverId);
        })
        .catch(() => {
          // Host may be temporarily offline; remove tracker so future scan retries
          if (!trackerDisposed) {
            tracker.cleanup();
            hostTrackers.delete(serverId);
            scheduleDomSync();
          }
        });
    } catch {
      tracker.cleanup();
      hostTrackers.delete(serverId);
    }
  }

  function resolveWorkspaceHarness(workspaceKey: string): string | undefined {
    const colonIdx = workspaceKey.indexOf(":");
    const serverId = colonIdx > 0 ? workspaceKey.slice(0, colonIdx) : "";
    if (serverId) {
      ensureHostSubscribed(serverId);
    }
    const tracker = serverId ? hostTrackers.get(serverId) : undefined;
    return workspaceHarness.get(workspaceKey) ?? (tracker?.loaded ? "folder" : undefined);
  }

  function syncDom(): void {
    if (!enabled || disposed || typeof document === "undefined") return;
    // Skip native sidebar DOM scans whenever the Alma plugin sidebar view is active
    // (Alma renders provider icons natively via React without DOM patching).
    if (isAlmaViewActive()) return;

    // Single document walk (attribute-prefix selectors cannot use any index, so each
    // querySelectorAll is a full O(DOM) traversal — expensive with long chat timelines mounted).
    const nodes = document.querySelectorAll(SYNC_DOM_SELECTOR);
    const rowNodes: MinimalDomElement[] = [];

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!el) continue;
      const testId = el.getAttribute?.("data-testid") ?? "";

      // Strip stale data-op-harness-dot from any reused DOM element whose testid changed away from "done".
      if (testId !== "workspace-status-indicator-done" && el.dataset.opHarnessDot !== undefined) {
        delete el.dataset.opHarnessDot;
      }

      // 1. Group-by-Status & Pinned rows (render ProjectStatusIndicator with sidebar-row-project-icon-*)
      if (testId.startsWith(ICON_TESTID_PREFIX)) {
        const workspaceKey = testId.slice(ICON_TESTID_PREFIX.length);
        const harness = resolveWorkspaceHarness(workspaceKey);
        if (harness) {
          if (el.dataset.opHarness !== harness) {
            el.dataset.opHarness = harness;
          }
        } else if (el.dataset.opHarness !== undefined) {
          delete el.dataset.opHarness;
        }
        continue;
      }

      if (testId.startsWith(WORKSPACE_ROW_PREFIX)) {
        rowNodes.push(el);
      }
    }

    // 2b. Group-by-Project rows (render workspace-status-indicator-done idle dot instead of project icon)
    for (const row of rowNodes) {
      const rowTestId = row.getAttribute?.("data-testid") ?? "";
      const workspaceKey = rowTestId.slice(WORKSPACE_ROW_PREFIX.length);
      const harness = resolveWorkspaceHarness(workspaceKey);

      const doneDot = row.querySelector?.('[data-testid="workspace-status-indicator-done"]');
      if (!doneDot) continue;
      if (harness && harness !== "folder") {
        if (doneDot.dataset.opHarnessDot !== harness) {
          doneDot.dataset.opHarnessDot = harness;
        }
      } else if (doneDot.dataset.opHarnessDot !== undefined) {
        delete doneDot.dataset.opHarnessDot;
      }
    }
  }

  function isRelevantSidebarMutation(
    records: readonly MinimalDomMutationRecord[],
  ): boolean {
    // Streaming markdown produces many records sharing a few targets; classify each target once
    // per batch instead of running two ancestor `closest()` walks per record.
    let hotTargets: Set<MinimalDomElement> | null = null;
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (!rec) continue;
      const t = rec.target;
      if (rec.type === "attributes") {
        const tid = t?.getAttribute?.("data-testid") ?? "";
        if (
          tid.startsWith("workspace-status-indicator-") ||
          tid.startsWith(ICON_TESTID_PREFIX) ||
          tid.startsWith(WORKSPACE_ROW_PREFIX)
        ) {
          return true;
        }
        continue;
      }
      if (rec.addedNodes.length === 0) continue;
      if (t && hotTargets?.has(t)) continue;
      if (t?.closest?.(NON_SIDEBAR_HOT_SELECTOR)) {
        if (!hotTargets) hotTargets = new Set();
        hotTargets.add(t);
        continue;
      }
      if (t?.closest?.(SIDEBAR_LIST_SELECTOR)) return true;

      for (let j = 0; j < rec.addedNodes.length; j++) {
        const added = rec.addedNodes[j];
        if (!added || added.tagName?.toUpperCase() !== "DIV") continue;
        const tid = added.getAttribute?.("data-testid") ?? "";
        if (
          tid.startsWith(ICON_TESTID_PREFIX) ||
          tid.startsWith(WORKSPACE_ROW_PREFIX) ||
          tid === "sidebar-status-list-scroll" ||
          tid === "sidebar-project-workspace-list-scroll" ||
          tid === "sidebar-pinned-list" ||
          tid === "sidebar-project-list" ||
          tid === "workspace-status-indicator-done"
        ) {
          return true;
        }
        if (
          added.querySelector?.(
            `[data-testid^="${ICON_TESTID_PREFIX}"], [data-testid^="${WORKSPACE_ROW_PREFIX}"]`,
          )
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function scheduleDomSync(): void {
    if (!enabled || disposed || scheduledFrame !== null) return;
    if (typeof requestAnimationFrame === "function") {
      scheduledFrame = requestAnimationFrame(() => {
        scheduledFrame = null;
        syncDom();
      });
    } else {
      syncDom();
    }
  }

  function clearAllDomMarkers(): void {
    if (typeof document === "undefined") return;
    const nodes = document.querySelectorAll("[data-op-harness], [data-op-harness-dot]");
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!el) continue;
      if (el.dataset.opHarness !== undefined) delete el.dataset.opHarness;
      if (el.dataset.opHarnessDot !== undefined) delete el.dataset.opHarnessDot;
    }
  }

  function start(): void {
    if (disposed || typeof document === "undefined") return;
    if (!unsubSidebarView && client?.sidebarView?.subscribe) {
      unsubSidebarView = client.sidebarView.subscribe(() => {
        if (enabled && !disposed && !isAlmaViewActive()) {
          scheduleDomSync();
        }
      });
    }
    syncDom();

    if (!observer && typeof MutationObserver === "function" && document.body) {
      observer = new MutationObserver((records) => {
        if (isAlmaViewActive()) return;
        if (!isRelevantSidebarMutation(records)) return;
        // Run synchronously in the mutation microtask (pre-paint) to avoid 1-frame flicker
        // when switching grouping mode (Project <-> Status) or expanding sections.
        syncDom();
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-testid"],
      });
    }
  }

  function stop(): void {
    if (scheduledFrame !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(scheduledFrame);
      scheduledFrame = null;
    }
    unsubSidebarView?.();
    unsubSidebarView = null;
    observer?.disconnect();
    observer = null;
    for (const tracker of hostTrackers.values()) {
      tracker.cleanup();
    }
    hostTrackers.clear();
    workspaceHarness.clear();
    clearAllDomMarkers();
  }

  return {
    setEnabled(next: boolean) {
      if (disposed || enabled === next) return;
      enabled = next;
      if (next) start();
      else stop();
    },
    dispose() {
      disposed = true;
      enabled = false;
      stop();
    },
  };
}
