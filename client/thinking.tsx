import { type PluginTimelineItemProps, useTranslation } from "@getpaseo/plugin/client";
import { Icon, StreamedText } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import { z } from "zod";
import { DEFAULT_EFFECTS_SETTINGS } from "../shared/effects-settings";
import { messages } from "./translations";

export const PRISM_THINKING_KIND = "prism-thinking";

const PASEO_BUTTERFLY_ICON = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 700" fill="none"><path fill="currentColor" d="M291.495 91.399C333.897 104.892 379.155 135.075 416.229 173.191C453.389 211.394 484.429 259.725 495.708 311.251C497.555 319.693 498.865 328.216 499.586 336.776C509.755 326.554 519.867 317.815 529.89 311.547C540.647 304.821 553.808 299.297 568.641 299.785C584.29 300.299 597.395 307.326 607.747 317.632C632.173 341.947 629.612 372.898 619.872 397.936C610.185 422.833 591.557 447.826 572.732 469.124C553.591 490.78 532.713 510.308 516.779 524.318C508.775 531.355 501.936 537.073 497.07 541.052C494.635 543.043 492.689 544.603 491.334 545.679C490.657 546.217 490.126 546.635 489.756 546.926C489.571 547.071 489.425 547.184 489.321 547.265C489.269 547.305 489.227 547.338 489.196 547.362C489.181 547.374 489.168 547.385 489.157 547.393C489.153 547.397 489.147 547.401 489.144 547.403C489.134 547.4 488.837 547.06 473.001 528.499L489.135 547.411C478.157 555.911 462.033 554.334 453.122 543.89C444.213 533.448 445.887 518.094 456.861 509.592C456.863 509.591 456.865 509.588 456.869 509.586C456.88 509.577 456.902 509.561 456.933 509.536C456.997 509.487 457.101 509.404 457.245 509.292C457.533 509.066 457.979 508.715 458.569 508.247C459.749 507.31 461.506 505.901 463.742 504.073C468.216 500.414 474.589 495.088 482.073 488.508C497.114 475.284 516.315 457.282 533.578 437.75C551.157 417.862 565.26 398.01 571.859 381.048C578.403 364.227 575.681 356.302 570.724 351.367C568.928 349.579 567.744 348.902 567.267 348.676C566.888 348.496 566.811 348.52 566.804 348.52C566.605 348.513 563.971 348.537 557.953 352.3C545.161 360.299 528.815 377.492 506.807 403.867C494.927 418.106 481.871 434.435 467.547 451.957C463.709 457.28 459.503 462.538 454.91 467.717L454.702 467.549C420.808 508.347 380.37 553.856 332.335 593.848C301.853 619.226 262.656 622.597 228.642 614.743C194.834 606.936 162.658 587.448 142.217 561.686C108.054 518.631 100.57 469.801 108.223 427.836C115.56 387.606 137.391 351.005 166.502 331.557C161.248 315.813 156.813 299.49 153.519 283.013C142.593 228.368 143.239 167.031 174.28 119.619C186.922 100.31 205.846 89.1535 227.387 85.2773C248.1 81.5504 270.278 84.648 291.495 91.399ZM378.642 206.356C345.773 172.563 307.463 147.917 275.208 137.654C259.096 132.527 246.171 131.514 236.828 133.195C228.314 134.727 222.227 138.497 217.721 145.38C196.712 177.468 193.858 224.004 203.82 273.827C206.532 287.394 210.127 300.834 214.345 313.817C236.45 310.276 260.156 311.463 281.22 317.11C319.621 327.403 357.501 355.419 357.501 405.654C357.501 435.255 339.111 465.136 307.278 473.815C273.211 483.103 238.854 464.822 213.105 427.541C203.716 413.947 194.443 397.766 185.947 379.89C174.028 392.223 163.08 411.953 158.673 436.118C153.128 466.518 158.514 501.286 183.085 532.253C195.993 548.522 217.742 562.031 240.771 567.349C263.594 572.619 284.147 569.24 298.664 557.154C349.383 514.927 390.709 466.547 426.366 422.952C448.879 390.86 453.195 356.06 445.578 321.265C436.703 280.718 411.425 240.06 378.642 206.356ZM306.296 405.722C306.296 384.769 292.223 370.736 267.284 364.051C256.012 361.03 244.156 360.087 233.095 360.771C240.361 375.935 248.168 389.513 255.897 400.704C275.647 429.298 289.989 427.822 293.247 426.934C298.737 425.437 306.296 418.161 306.296 405.722Z"/></svg>`,
} as const;

const PaseoButterflyIcon = memo(function PaseoButterflyIcon({
  size,
  color,
  flapping,
}: {
  size: number;
  color: string;
  flapping: boolean;
}) {
  const flapAnim = useRef(new Animated.Value(0)).current;

  // On Desktop Web, GPU-composited CSS @keyframes op-butterfly-flutter drives true 3D rotateY flapping.
  // On Native iOS/Android, useNativeDriver Animated.loop drives an organic double-beat wing flutter.
  useEffect(() => {
    if (Platform.OS === "web" || !flapping) {
      flapAnim.stopAnimation();
      flapAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flapAnim, {
          toValue: 1,
          duration: 280,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(flapAnim, {
          toValue: 0.15,
          duration: 240,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(flapAnim, {
          toValue: 1,
          duration: 300,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(flapAnim, {
          toValue: 0,
          duration: 460,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      flapAnim.setValue(0);
    };
  }, [flapAnim, flapping]);

  if (Platform.OS === "web") {
    return (
      <View
        testID={flapping ? "op-butterfly-flap" : "op-butterfly-rest"}
        style={{
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <Icon icon={PASEO_BUTTERFLY_ICON} size={size} color={color} />
      </View>
    );
  }

  return (
    <Animated.View
      testID={flapping ? "op-butterfly-flap" : "op-butterfly-rest"}
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        transform: [
          {
            scaleX: flapAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0.72],
            }),
          },
          {
            scaleY: flapAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 1.07],
            }),
          },
          {
            rotate: flapAnim.interpolate({
              inputRange: [0, 1],
              outputRange: ["0deg", "-7deg"],
            }),
          },
          {
            translateY: flapAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, -1.2],
            }),
          },
        ],
      }}
    >
      <Icon icon={PASEO_BUTTERFLY_ICON} size={size} color={color} />
    </Animated.View>
  );
});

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
          <PaseoButterflyIcon
            size={15}
            flapping={isStreaming}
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
