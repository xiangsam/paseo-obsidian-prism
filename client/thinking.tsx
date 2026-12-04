import { type PluginTimelineItemProps, useTranslation } from "@getpaseo/plugin/client";
import { Icon, StreamedText } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/**
 * Smoothly paces bursty reasoning chunks (for example summarized paragraphs emitted all at once
 * by upstream reasoning models) into a fluid stream while never replaying historical messages.
 * The interval only depends on `behind` so rapid upstream chunks (<32ms) never reset the timer.
 */
function useSmoothStreamText(target: string, active: boolean): string {
  const [shownLen, setShownLen] = useState(() => target.length);
  const targetLenRef = useRef(target.length);
  targetLenRef.current = target.length;

  useEffect(() => {
    if (!active || target.length < shownLen) {
      setShownLen(target.length);
    }
  }, [active, target.length, shownLen]);

  const behind = active && shownLen < target.length;

  useEffect(() => {
    if (!behind) return;

    const timer = setInterval(() => {
      setShownLen((prev) => {
        const goal = targetLenRef.current;
        if (prev >= goal) return prev;
        const remaining = goal - prev;
        const step = Math.max(2, Math.min(18, Math.ceil(remaining / 7)));
        return Math.min(goal, prev + step);
      });
    }, 32);

    return () => clearInterval(timer);
  }, [behind]);

  return behind ? target.slice(0, shownLen) : target;
}

function cleanSingleLine(raw: string): string {
  return raw
    .replace(/```+/g, " ")
    .replace(/[*_`#>~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+|(?<=[。！？；;])/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function trimToLatestWindow(text: string, maxChars = 104): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(text.length - maxChars);
  // Avoid cutting mid-word on Latin text while keeping CJK smooth.
  const firstSpace = slice.indexOf(" ");
  if (firstSpace > 0 && firstSpace < 16) {
    return `… ${slice.slice(firstSpace + 1).trimStart()}`;
  }
  return `… ${slice.trimStart()}`;
}

function findFirstNonEmptyLine(text: string, maxLineChars = 280): string {
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? len : nl;
    if (end > start) {
      const cleaned = cleanSingleLine(text.slice(start, Math.min(end, start + maxLineChars)));
      if (cleaned.length > 0) return cleaned;
    }
    if (nl === -1) break;
    start = nl + 1;
  }
  return "";
}

/**
 * O(1)-bounded single-line preview extractor:
 * - While streaming, inspects only the last ~720 chars to track the latest active sentence/tail.
 * - Once complete, scans forward with indexOf("\n") for the first non-empty line only.
 */
function pickSingleLinePreview(text: string, streaming: boolean): string {
  if (!text) return "";

  if (!streaming) {
    return findFirstNonEmptyLine(text);
  }

  const tail = text.length > 720 ? text.slice(text.length - 720) : text;
  let end = tail.length;
  let latestParagraph = "";
  while (end > 0) {
    const nl = tail.lastIndexOf("\n", end - 1);
    const line = cleanSingleLine(tail.slice(nl + 1, end));
    if (line.length > 0) {
      latestParagraph = line;
      break;
    }
    if (nl === -1) break;
    end = nl;
  }
  if (!latestParagraph) return "";

  const sentences = splitSentences(latestParagraph);
  if (sentences.length === 0) return "";

  let active = sentences[sentences.length - 1] ?? "";
  if (active.length < 28 && sentences.length >= 2) {
    const prev = sentences[sentences.length - 2] ?? "";
    active = `${prev} ${active}`.trim();
  }

  return trimToLatestWindow(active);
}

function PrismThinkingInner({
  item,
  theme,
  layout,
}: PluginTimelineItemProps<PrismThinkingData>) {
  const { t } = useTranslation(messages);
  const [expanded, setExpanded] = useState(false);

  const isStreaming = item.data.phase === "streaming";
  // Only pace text while collapsed & streaming; expanded body streams raw text directly.
  const pacedPreviewText = useSmoothStreamText(item.data.text, isStreaming && !expanded);
  const preview = useMemo(
    () => (expanded ? "" : pickSingleLinePreview(pacedPreviewText, isStreaming)),
    [expanded, pacedPreviewText, isStreaming],
  );

  const toggleExpanded = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  const accessibilityState = useMemo(() => ({ expanded }), [expanded]);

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
        color: isStreaming ? theme.colors.foreground : theme.colors.foregroundMuted,
        fontSize: 13,
        fontWeight: "500" as const,
        opacity: isStreaming ? 0.92 : 0.82,
        flexShrink: 0,
      },
      line: {
        flex: 1,
        minWidth: 0,
        fontSize: 13,
        color: theme.colors.foregroundMuted,
      },
      labelInline: {
        color: isStreaming ? theme.colors.foreground : theme.colors.foregroundMuted,
        fontSize: 13,
        fontWeight: "500" as const,
        opacity: isStreaming ? 0.92 : 0.82,
      },
      previewInline: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        fontWeight: "400" as const,
        opacity: isStreaming ? 0.84 : 0.56,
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

  const headerStyle = useCallback(
    ({ pressed }: { pressed: boolean }) => [
      styles.header,
      pressed ? styles.headerPressed : null,
    ],
    [styles.header, styles.headerPressed],
  );

  return (
    <View
      testID={isStreaming ? "op-thinking-streaming" : "op-thinking-done"}
      style={styles.shell}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("thinkingExpandA11y")}
        accessibilityState={accessibilityState}
        onPress={toggleExpanded}
        style={headerStyle}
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
        {expanded ? (
          <Text testID="op-thinking-label" style={styles.label}>
            {isStreaming ? t("thinkingStreaming") : t("thinkingDone")}
          </Text>
        ) : (
          <Text
            testID="op-thinking-line"
            numberOfLines={1}
            ellipsizeMode="tail"
            style={styles.line}
          >
            <Text style={styles.labelInline}>
              {isStreaming ? t("thinkingStreaming") : t("thinkingDone")}
            </Text>
            {preview.length > 0 ? (
              <Text style={styles.previewInline}>{`  ${preview}`}</Text>
            ) : null}
          </Text>
        )}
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

const PrismThinkingMemo = memo(
  PrismThinkingInner,
  (prev, next) =>
    prev.item.data.text === next.item.data.text &&
    prev.item.data.phase === next.item.data.phase &&
    prev.theme === next.theme &&
    prev.layout.compact === next.layout.compact,
);

// Export a plain function component so Paseo's typeof Component === "function"
// renderer validation accepts it while preserving React.memo bailout inside.
export function PrismThinking(props: PluginTimelineItemProps<PrismThinkingData>) {
  return <PrismThinkingMemo {...props} />;
}
