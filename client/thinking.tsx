import { type PluginTimelineItemProps, useTranslation } from "@getpaseo/plugin/client";
import { Icon, StreamedText } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import { DEFAULT_EFFECTS_SETTINGS } from "../shared/effects-settings";
import { messages } from "./translations";

export const PRISM_THINKING_KIND = "prism-thinking";

export const prismThinkingSchema = z.object({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]),
});

export type PrismThinkingData = z.output<typeof prismThinkingSchema>;

let compactThinkingEnabled = DEFAULT_EFFECTS_SETTINGS.compactThinking;

export function isCompactThinkingEnabled(): boolean {
  return compactThinkingEnabled;
}

export function setCompactThinkingEnabled(enabled: boolean): void {
  compactThinkingEnabled = enabled;
}

function cleanSingleLine(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * While streaming, track the latest active non-empty line so the single-line row glides with
 * live thought progression. Once complete, show the opening summary line cleanly.
 */
function pickSingleLinePreview(text: string, streaming: boolean): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => cleanSingleLine(line))
    .filter((line) => line.length > 0);
  if (lines.length === 0) return "";
  return streaming ? (lines[lines.length - 1] ?? "") : (lines[0] ?? "");
}

export function PrismThinking({
  item,
  theme,
  layout,
}: PluginTimelineItemProps<PrismThinkingData>) {
  const { t } = useTranslation(messages);
  const [expanded, setExpanded] = useState(false);

  const isStreaming = item.data.phase === "streaming";
  const preview = useMemo(
    () => pickSingleLinePreview(item.data.text, isStreaming),
    [item.data.text, isStreaming],
  );

  const styles = useMemo(
    () => ({
      shell: expanded
        ? {
            marginVertical: 4,
            marginHorizontal: layout.compact ? 0 : -12,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            overflow: "hidden" as const,
          }
        : {
            marginVertical: 2,
          },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingVertical: expanded ? 8 : 3,
        paddingHorizontal: expanded ? 12 : 0,
        borderBottomWidth: expanded ? 1 : 0,
        borderBottomColor: theme.colors.border,
      },
      headerPressed: {
        opacity: 0.78,
      },
      label: {
        color: isStreaming ? theme.colors.accent : theme.colors.foregroundMuted,
        fontSize: 13,
        fontWeight: "500" as const,
        opacity: isStreaming ? 0.94 : 0.82,
        flexShrink: 0,
      },
      preview: {
        flex: 1,
        minWidth: 0,
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        opacity: isStreaming ? 0.76 : 0.56,
      },
      bodyWrap: {
        paddingVertical: layout.compact ? 10 : 12,
        paddingHorizontal: 12,
        backgroundColor: theme.colors.surface0,
      },
      body: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        lineHeight: 20,
        opacity: 0.76,
      },
    }),
    [theme, expanded, isStreaming, layout.compact],
  );

  return (
    <View style={styles.shell}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("thinkingExpandA11y")}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((prev) => !prev)}
        style={({ pressed }) => [styles.header, pressed ? styles.headerPressed : null]}
      >
        {expanded ? (
          <Icon name="ChevronDown" size={14} color={theme.colors.foregroundMuted} />
        ) : (
          <Icon
            name="Sparkles"
            size={14}
            color={isStreaming ? theme.colors.accent : theme.colors.foregroundMuted}
          />
        )}
        <Text style={styles.label}>
          {isStreaming ? t("thinkingStreaming") : t("thinkingDone")}
        </Text>
        {preview.length > 0 && !expanded ? (
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.preview}>
            {preview}
          </Text>
        ) : null}
      </Pressable>

      {expanded ? (
        <View style={styles.bodyWrap}>
          <StreamedText
            text={item.data.text}
            phase={item.data.phase}
            selectable
            style={styles.body}
          />
        </View>
      ) : null}
    </View>
  );
}
