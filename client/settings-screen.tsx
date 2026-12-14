import {
  type PluginSurfaceProps,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo } from "react";
import { Text, View } from "react-native";
import {
  type AmbientIntensity,
  type FontPreset,
  type ObsidianPrismEffectsSettings,
  type PaseoPlacement,
  type TuiTarget,
  obsidianPrismEffectsSettings,
} from "../shared/effects-settings";
import { OBSIDIAN_PRISM_PRESETS, type ObsidianPrismThemeId } from "../shared/themes";
import { useAlmaSidebarViewControl } from "./alma-sidebar-view";
import { setCompactThinkingEnabled } from "./thinking";
import { setSidebarHarnessIconsEnabled } from "./sidebar-harness-icons";
import { setTuiHandoffEnabled } from "./tui-handoff-state";
import { messages } from "./translations";
import { syncPrismWebTheme, updatePrismWebEffects } from "./web";

const THEME_NAME_KEYS: Record<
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

export function ObsidianPrismSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(obsidianPrismEffectsSettings);
  const almaSidebar = useAlmaSidebarViewControl();

  useEffect(() => {
    syncPrismWebTheme();
  }, [theme.colors.surface0, theme.colors.accent, theme.colors.border]);

  useEffect(() => {
    if (settings.status === "ready") {
      updatePrismWebEffects(settings.values);
      setCompactThinkingEnabled(settings.values.compactThinking);
      setTuiHandoffEnabled(settings.values.tuiHandoff);
      setSidebarHarnessIconsEnabled(
        settings.values.effectsEnabled && settings.values.sidebarHarnessIcons,
      );
    }
  }, [settings.status, settings.status === "ready" ? settings.revision : ""]);

  const ambientOptions = useMemo(
    () => [
      { label: t("ambientOff"), value: "off" as const },
      { label: t("ambientSubtle"), value: "subtle" as const },
      { label: t("ambientBalanced"), value: "balanced" as const },
      { label: t("ambientVivid"), value: "vivid" as const },
    ],
    [t],
  );

  const fontOptions = useMemo(
    () => [
      { label: t("fontObsidian"), value: "obsidian" as const },
      { label: t("fontEditorial"), value: "editorial" as const },
      { label: t("fontMono"), value: "mono" as const },
      { label: t("fontOff"), value: "off" as const },
    ],
    [t],
  );

  const tuiTargetOptions = useMemo(
    () => [
      { label: t("tui_targetPaseo"), value: "paseo" as const },
      { label: t("tui_targetRex"), value: "rex" as const },
      { label: t("tui_targetHerdr"), value: "herdr" as const },
    ],
    [t],
  );

  const tuiPlacementOptions = useMemo(
    () => [
      { label: t("tui_placementFocused"), value: "focused" as const },
      { label: t("tui_placementBeside"), value: "beside" as const },
    ],
    [t],
  );

  const isWeb = layout.platform === "web";

  const commit = async (patch: Partial<ObsidianPrismEffectsSettings>) => {
    if (settings.status !== "ready") return;
    const next: ObsidianPrismEffectsSettings = { ...settings.values, ...patch };
    updatePrismWebEffects(next);
    setCompactThinkingEnabled(next.compactThinking);
    setTuiHandoffEnabled(next.tuiHandoff);
    setSidebarHarnessIconsEnabled(next.effectsEnabled && next.sidebarHarnessIcons);
    await settings.save(next, settings.revision);
  };

  return (
    <View style={{ gap: layout.compact ? 16 : 20 }}>
      <SettingsSection title={t("sectionThemes")}>
        <SettingsCard>
          <SettingsRow label={t("themesHint")}>
            <View style={{ gap: 10, marginTop: 8 }}>
              {OBSIDIAN_PRISM_PRESETS.map((preset) => {
                const swatches = [
                  preset.colors.sidebar ?? preset.colors.background,
                  preset.colors.background,
                  preset.colors.raised,
                  preset.colors.control,
                  preset.colors.accent ?? preset.colors.foreground,
                ];
                return (
                  <View
                    key={preset.id}
                    style={{
                      flexDirection: layout.compact ? "column" : "row",
                      alignItems: layout.compact ? "flex-start" : "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingVertical: 6,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: 13,
                          fontWeight: "500",
                        }}
                      >
                        {t(THEME_NAME_KEYS[preset.id])}
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: theme.colors.surface2,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                        }}
                      >
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: 11,
                          }}
                        >
                          {preset.appearance === "dark" ? t("badgeDark") : t("badgeLight")}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      {swatches.map((hex, index) => (
                        <View
                          key={`${preset.id}-${index}`}
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            backgroundColor: hex,
                            borderWidth: 1,
                            borderColor: theme.colors.border,
                          }}
                        />
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("sectionWebEffects")}>
        <SettingsCard>
          {!isWeb ? <SettingsRow label={t("webEffectsMobileNote")} /> : null}

          {settings.status === "loading" ? (
            <SettingsRow label={t("loadingSettings")} />
          ) : settings.status === "error" || settings.status === "invalid" ? (
            <SettingsAction
              label={t("errorSettings")}
              hint={settings.error}
              actionLabel={t("reloadAction")}
              onPress={() => {
                void settings.reload();
              }}
            />
          ) : (
            <>
              <SettingsSwitch
                label={t("effectsEnabledLabel")}
                hint={t("effectsEnabledHint")}
                value={settings.values.effectsEnabled}
                disabled={settings.saving}
                error={settings.saveError}
                onValueChange={(effectsEnabled) => {
                  void commit({ effectsEnabled });
                }}
              />
              <SettingsSwitch
                label={t("topRibbonLabel")}
                hint={t("topRibbonHint")}
                value={settings.values.topRibbon}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(topRibbon) => {
                  void commit({ topRibbon });
                }}
              />
              <SettingsSelect<AmbientIntensity>
                label={t("ambientLabel")}
                hint={t("ambientHint")}
                value={settings.values.ambientIntensity}
                options={ambientOptions}
                disabled={
                  settings.saving || !settings.values.effectsEnabled || !settings.values.topRibbon
                }
                onValueChange={(ambientIntensity) => {
                  void commit({ ambientIntensity });
                }}
              />
              <SettingsSwitch
                label={t("animatedPrismLabel")}
                hint={t("animatedPrismHint")}
                value={settings.values.animatedPrism}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(animatedPrism) => {
                  void commit({ animatedPrism });
                }}
              />
              <SettingsSwitch
                label={t("softDividersLabel")}
                hint={t("softDividersHint")}
                value={settings.values.softDividers}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(softDividers) => {
                  void commit({ softDividers });
                }}
              />
              <SettingsSwitch
                label={t("compactThinkingLabel")}
                hint={t("compactThinkingHint")}
                value={settings.values.compactThinking}
                disabled={settings.saving}
                onValueChange={(compactThinking) => {
                  void commit({ compactThinking });
                }}
              />
              <SettingsSwitch
                label={t("sidebarPolishLabel")}
                hint={t("sidebarPolishHint")}
                value={settings.values.sidebarPolish}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(sidebarPolish) => {
                  void commit({ sidebarPolish });
                }}
              />
              {almaSidebar.supported ? (
                <SettingsSwitch
                  label={t("almaSidebarToggleLabel")}
                  hint={t("almaSidebarToggleHint")}
                  value={almaSidebar.active}
                  onValueChange={(next) => {
                    void almaSidebar.setActive(next);
                  }}
                />
              ) : null}
              <SettingsSwitch
                label={t("compactSidebarLabel")}
                hint={t("compactSidebarHint")}
                value={settings.values.compactSidebar}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(compactSidebar) => {
                  void commit({ compactSidebar });
                }}
              />
              <SettingsSwitch
                label={t("sidebarHarnessIconsLabel")}
                hint={t("sidebarHarnessIconsHint")}
                value={settings.values.sidebarHarnessIcons}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(sidebarHarnessIcons) => {
                  void commit({ sidebarHarnessIcons });
                }}
              />
              <SettingsSwitch
                label={t("composerPolishLabel")}
                hint={t("composerPolishHint")}
                value={settings.values.composerPolish}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(composerPolish) => {
                  void commit({ composerPolish });
                }}
              />
              <SettingsSwitch
                label={t("glassLabel")}
                hint={t("glassHint")}
                value={settings.values.glassBlur}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(glassBlur) => {
                  void commit({ glassBlur });
                }}
              />
              <SettingsSwitch
                label={t("focusLabel")}
                hint={t("focusHint")}
                value={settings.values.prismFocus}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(prismFocus) => {
                  void commit({ prismFocus });
                }}
              />
              <SettingsSwitch
                label={t("motionLabel")}
                hint={t("motionHint")}
                value={settings.values.smoothTransitions}
                disabled={settings.saving || !settings.values.effectsEnabled}
                onValueChange={(smoothTransitions) => {
                  void commit({ smoothTransitions });
                }}
              />
            </>
          )}
        </SettingsCard>
      </SettingsSection>

      {settings.status === "ready" ? (
        <SettingsSection title={t("tui_sectionTitle")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("tui_enabledLabel")}
              hint={t("tui_enabledHint")}
              value={settings.values.tuiHandoff}
              disabled={settings.saving}
              onValueChange={(tuiHandoff) => {
                void commit({ tuiHandoff });
              }}
            />
            {settings.values.tuiHandoff ? (
              <>
                <SettingsSelect<TuiTarget>
                  label={t("tui_defaultTargetLabel")}
                  hint={t("tui_defaultTargetHint")}
                  value={settings.values.tuiDefaultTarget}
                  options={tuiTargetOptions}
                  disabled={settings.saving}
                  onValueChange={(tuiDefaultTarget) => {
                    void commit({ tuiDefaultTarget });
                  }}
                />
                <SettingsSelect<PaseoPlacement>
                  label={t("tui_placementLabel")}
                  hint={t("tui_placementHint")}
                  value={settings.values.tuiPaseoPlacement}
                  options={tuiPlacementOptions}
                  disabled={settings.saving}
                  onValueChange={(tuiPaseoPlacement) => {
                    void commit({ tuiPaseoPlacement });
                  }}
                />
                <SettingsSwitch
                  label={t("tui_detachLabel")}
                  hint={t("tui_detachHint")}
                  value={settings.values.tuiCancelRunningBeforeHandoff}
                  disabled={settings.saving}
                  onValueChange={(tuiCancelRunningBeforeHandoff) => {
                    void commit({ tuiCancelRunningBeforeHandoff });
                  }}
                />
              </>
            ) : null}
          </SettingsCard>
        </SettingsSection>
      ) : null}

      {settings.status === "ready" ? (
        <SettingsSection title={t("sectionTypography")}>
          <SettingsCard>
            <SettingsSelect<FontPreset>
              label={t("fontPresetLabel")}
              hint={t("fontPresetHint")}
              value={settings.values.fontPreset}
              options={fontOptions}
              disabled={settings.saving || !settings.values.effectsEnabled}
              onValueChange={(fontPreset) => {
                void commit({ fontPreset });
              }}
            />
            <SettingsSwitch
              label={t("codeLigaturesLabel")}
              hint={t("codeLigaturesHint")}
              value={settings.values.codeLigatures}
              disabled={settings.saving || !settings.values.effectsEnabled}
              onValueChange={(codeLigatures) => {
                void commit({ codeLigatures });
              }}
            />
            <SettingsAction
              label={t("resetLabel")}
              hint={t("resetHint")}
              actionLabel={t("resetAction")}
              disabled={settings.saving}
              onPress={() => {
                void settings.reset();
              }}
            />
          </SettingsCard>
        </SettingsSection>
      ) : null}
    </View>
  );
}
