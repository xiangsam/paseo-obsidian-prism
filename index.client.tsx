import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  ALMA_SIDEBAR_VIEW_ID,
  AlmaSidebarView,
  setAlmaSidebarViewController,
} from "./client/alma-sidebar-view";
import { RemoteBotHandoffFooter, RemoteBotHandoffPill } from "./client/bot-handoff-pill";
import { ObsidianPrismSettingsScreen } from "./client/settings-screen";
import {
  PRISM_THINKING_KIND,
  PrismThinking,
  isCompactThinkingEnabled,
  prismThinkingSchema,
  setCompactThinkingEnabled,
} from "./client/thinking";
import { messages } from "./client/translations";
import { createTuiHandoffController } from "./client/tui-controller";
import {
  setTuiHandoffEnabled,
  subscribeTuiHandoffEnabled,
} from "./client/tui-handoff-state";
import {
  createSidebarHarnessIconController,
  setSidebarHarnessIconsEnabled,
  subscribeSidebarHarnessIconsEnabled,
} from "./client/sidebar-harness-icons";
import { installPrismWebEffects, updatePrismWebEffects } from "./client/web";
import {
  DEFAULT_EFFECTS_SETTINGS,
  ObsidianPrismEffectsSchema,
  obsidianPrismEffectsSettings,
} from "./shared/effects-settings";
import { OBSIDIAN_PRISM_PRESETS, type ObsidianPrismThemeId } from "./shared/themes";

const THEME_MESSAGE_KEYS: Record<
  ObsidianPrismThemeId,
  | "themeObsidianPrism"
  | "themeObsidianMidnight"
  | "themeObsidianWarm"
  | "themeObsidianCrystal"
  | "themeObsidianAlabaster"
> = {
  "obsidian-prism": "themeObsidianPrism",
  "obsidian-midnight": "themeObsidianMidnight",
  "obsidian-warm": "themeObsidianWarm",
  "obsidian-crystal": "themeObsidianCrystal",
  "obsidian-alabaster": "themeObsidianAlabaster",
};

export default function contribute(client: PluginClientContext) {
  const removers: Array<() => void> = [];

  for (const preset of OBSIDIAN_PRISM_PRESETS) {
    removers.push(
      client.addTheme({
        id: preset.id,
        name: messages.message(THEME_MESSAGE_KEYS[preset.id]),
        appearance: preset.appearance,
        colors: preset.colors,
      }),
    );
  }

  const reasoningCache = new WeakMap<
    object,
    {
      text: string;
      phase: "streaming" | "complete";
      result: {
        items: [
          {
            type: "plugin";
            kind: typeof PRISM_THINKING_KIND;
            version: 1;
            data: { text: string; phase: "streaming" | "complete" };
          },
        ];
      };
    }
  >();

  removers.push(
    client.addTimelineTransformer({
      id: PRISM_THINKING_KIND,
      query: { itemType: "reasoning" },
      transform({ item, phase }) {
        if (!isCompactThinkingEnabled()) return undefined;
        // When `paseo-translate` is active, keep Obsidian Prism's iconic single-line
        // flapping butterfly during live streaming, and yield completed thinking blocks
        // so `paseo-translate` renders its format-preserving Translate button seamlessly.
        const translateClaimsCompleted =
          phase === "complete" &&
          Number(
            (globalThis as Record<string, unknown>)
              .__paseoTranslateCompletedReasoningRefCount ?? 0,
          ) > 0;
        if (translateClaimsCompleted) return undefined;
        const cached = reasoningCache.get(item);
        if (cached && cached.phase === phase && cached.text === item.text) {
          return cached.result;
        }
        const result: {
          items: [
            {
              type: "plugin";
              kind: typeof PRISM_THINKING_KIND;
              version: 1;
              data: { text: string; phase: "streaming" | "complete" };
            },
          ];
        } = {
          items: [
            {
              type: "plugin",
              kind: PRISM_THINKING_KIND,
              version: 1,
              data: { text: item.text, phase },
            },
          ],
        };
        reasoningCache.set(item, { text: item.text, phase, result });
        return result;
      },
    }),
  );

  removers.push(
    client.addTimelineRenderer({
      kind: PRISM_THINKING_KIND,
      version: 1,
      schema: prismThinkingSchema,
      Component: PrismThinking,
    }),
  );

  removers.push(
    client.addSidebarView({
      id: ALMA_SIDEBAR_VIEW_ID,
      title: messages.message("sidebarViewTitle"),
      description: messages.message("sidebarViewDescription"),
      Component: AlmaSidebarView,
    }),
  );

  setAlmaSidebarViewController(client.sidebarView ?? null);

  if (typeof client.addComposerPillItem === "function") {
    removers.push(
      client.addComposerPillItem({
        id: "remote-personal-bot-handoff",
        title: messages.message("botHandoff_title"),
        Component: RemoteBotHandoffPill,
      }),
    );
  }

  if (typeof client.addChatFooterItem === "function") {
    removers.push(
      client.addChatFooterItem({
        id: "remote-personal-bot-handoff-footer",
        Component: RemoteBotHandoffFooter,
      }),
    );
  }

  removers.push(
    client.addSettingsScreen({
      id: "effects",
      title: messages.message("settingsTitle"),
      icon: "Sparkles",
      Component: ObsidianPrismSettingsScreen,
    }),
  );

  removers.push(
    client.addCommandCenterItem({
      id: "open-effects-settings",
      title: messages.message("commandOpenSettings"),
      icon: "Sparkles",
      context: "global",
      keywords: ["obsidian", "prism", "theme", "glass", "effects", "thinking"],
      onSelect({ openSettings }) {
        openSettings("effects");
      },
    }),
  );

  if (client.sidebarView?.toggle) {
    removers.push(
      client.addCommandCenterItem({
        id: "toggle-alma-sidebar",
        title: messages.message("commandToggleAlmaSidebar"),
        icon: "PanelLeft",
        context: "global",
        keywords: ["alma", "sidebar", "compact", "sessions", "prism"],
        onSelect() {
          void client.sidebarView.toggle(ALMA_SIDEBAR_VIEW_ID);
        },
      }),
    );
  }

  let disposed = false;
  setCompactThinkingEnabled(DEFAULT_EFFECTS_SETTINGS.compactThinking);
  setTuiHandoffEnabled(DEFAULT_EFFECTS_SETTINGS.tuiHandoff);
  const disposeWebEffects = installPrismWebEffects(DEFAULT_EFFECTS_SETTINGS);
  const tuiController = createTuiHandoffController(client);
  tuiController.setEnabled(DEFAULT_EFFECTS_SETTINGS.tuiHandoff);
  const unsubTuiToggle = subscribeTuiHandoffEnabled((enabled) => {
    tuiController.setEnabled(enabled);
  });
  const harnessIconController = createSidebarHarnessIconController(client);
  const defaultHarnessEnabled =
    DEFAULT_EFFECTS_SETTINGS.effectsEnabled && DEFAULT_EFFECTS_SETTINGS.sidebarHarnessIcons;
  setSidebarHarnessIconsEnabled(defaultHarnessEnabled);
  harnessIconController.setEnabled(defaultHarnessEnabled);
  const unsubHarnessToggle = subscribeSidebarHarnessIconsEnabled((enabled) => {
    harnessIconController.setEnabled(enabled);
  });

  void client
    .rpc(settingsRpc(obsidianPrismEffectsSettings.id).read, {})
    .then((result) => {
      if (disposed || result.status !== "ready") return;
      const parsed = ObsidianPrismEffectsSchema.safeParse(result.values);
      if (parsed.success) {
        setCompactThinkingEnabled(parsed.data.compactThinking);
        setTuiHandoffEnabled(parsed.data.tuiHandoff);
        tuiController.setEnabled(parsed.data.tuiHandoff);
        const harnessOn = parsed.data.effectsEnabled && parsed.data.sidebarHarnessIcons;
        setSidebarHarnessIconsEnabled(harnessOn);
        harnessIconController.setEnabled(harnessOn);
        updatePrismWebEffects(parsed.data);
      }
    })
    .catch(() => {
      // Keep default effects if host settings are momentarily unavailable.
    });

  return () => {
    disposed = true;
    setAlmaSidebarViewController(null);
    unsubTuiToggle();
    unsubHarnessToggle();
    tuiController.dispose();
    harnessIconController.dispose();
    disposeWebEffects();
    for (const remove of removers) {
      remove();
    }
  };
}
