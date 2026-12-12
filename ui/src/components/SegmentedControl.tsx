import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { TYPOGRAPHY } from '@/constants/typography';
import { BORDER_WIDTH, COLORS, LAYOUT, SEGMENTED, SPACE } from '@/constants/tokens';
import { hasNativeControls, loadCompose, loadSwiftUI } from '@/lib/expoUiModule';
import { materialTextStyle, segmentedDraw, shownChoice } from '@/lib/settingsControls';
import { themeColors } from '@/lib/themeColors';

export type SegmentOption<T> = {
  value: T;
  label: string;
  disabled?: boolean;
  /** What choosing it means, read by VoiceOver after the one-word label. */
  hint?: string;
};

type SegmentedControlProps<T> = {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  dark: boolean;
  /** What the whole control chooses, read by VoiceOver ("Account"). */
  label: string;
  /** The whole control waits (a save is on its way). */
  disabled?: boolean;
};

/**
 * A row of two or three one-word choices, one chosen (Settings → Security and privacy → Privacy
 * controls). The phone's own where this build has it (src/lib/settingsControls.ts): Apple's
 * segmented picker on iPhone, Material's segmented buttons on Android. Otherwise ours: VoiceOver
 * reads it as a radio group; an option that can't be chosen is dimmed and says so. Each option
 * stays on one line: words too long for their share shrink, then are cut.
 */
export default function SegmentedControl<T extends string | boolean>(
  props: SegmentedControlProps<T>
): React.JSX.Element {
  const draw = segmentedDraw({
    platform: Platform.OS,
    nativeControls: hasNativeControls(),
    optionOff: props.options.some((o) => o.disabled === true),
  });
  if (draw === 'ios') {
    const swift = loadSwiftUI();
    if (swift) return <AppleSegmentedControl {...props} swift={swift} />;
  }
  if (draw === 'android') {
    const compose = loadCompose();
    if (compose) return <MaterialSegmentedControl {...props} compose={compose} />;
  }
  return <OurSegmentedControl {...props} />;
}

/**
 * The option just picked, for one frame, then nothing: the phone's control then shows the saved
 * value again (a cancelled ask or a refused save puts it back where it was).
 */
function usePick<V>(): [V | null, (v: V) => void] {
  const [picked, setPicked] = useState<V | null>(null);
  useEffect(() => {
    if (picked !== null) setPicked(null);
  }, [picked]);
  return [picked, setPicked];
}

/** Apple's segmented picker. Each option is tagged by its place in the row. */
function AppleSegmentedControl<T extends string | boolean>({
  options,
  value,
  onChange,
  dark,
  label,
  disabled = false,
  swift,
}: SegmentedControlProps<T> & {
  swift: NonNullable<ReturnType<typeof loadSwiftUI>>;
}): React.JSX.Element {
  const [picked, pick] = usePick<number>();
  const { Host, Picker, Text: SText } = swift.ui;
  const { pickerStyle, tag, disabled: off, accessibilityHint, tint } = swift.modifiers;
  const saved = options.findIndex((o) => o.value === value);
  return (
    <Host
      matchContents={{ vertical: true }}
      ignoreSafeArea="all"
      colorScheme={dark ? 'dark' : 'light'}
      style={styles.native}
    >
      <Picker
        label={label}
        selection={shownChoice(picked, saved)}
        onSelectionChange={(i: number) => {
          pick(i);
          const option = options[i];
          if (option && option.value !== value) onChange(option.value);
        }}
        modifiers={[pickerStyle('segmented'), tint(COLORS.accent), off(disabled)]}
      >
        {options.map((option, i) => (
          <SText
            key={String(option.value)}
            modifiers={[tag(i), ...(option.hint ? [accessibilityHint(option.hint)] : [])]}
          >
            {option.label}
          </SText>
        ))}
      </Picker>
    </Host>
  );
}

/** Material's single-choice segmented buttons; an option that can't be chosen is dimmed by it. */
function MaterialSegmentedControl<T extends string | boolean>({
  options,
  value,
  onChange,
  dark,
  disabled = false,
  compose,
}: SegmentedControlProps<T> & {
  compose: NonNullable<ReturnType<typeof loadCompose>>;
}): React.JSX.Element {
  const [picked, pick] = usePick<number>();
  // Material's host: it has no safe areas to ignore (the rule for Apple's hosts doesn't apply).
  const {
    Host: ComposeHost,
    SingleChoiceSegmentedButtonRow,
    SegmentedButton,
    Text: CText,
  } = compose.ui;
  const { fillMaxWidth, semantics } = compose.modifiers;
  const shown = shownChoice(
    picked,
    options.findIndex((o) => o.value === value)
  );
  return (
    <ComposeHost
      matchContents={{ vertical: true }}
      colorScheme={dark ? 'dark' : 'light'}
      seedColor={COLORS.accent}
      style={styles.native}
    >
      <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
        {options.map((option, i) => (
          <SegmentedButton
            key={String(option.value)}
            selected={i === shown}
            enabled={!disabled && option.disabled !== true}
            onClick={() => {
              pick(i);
              if (option.value !== value) onChange(option.value);
            }}
            modifiers={
              option.hint
                ? [semantics({ contentDescription: `${option.label}. ${option.hint}` })]
                : []
            }
          >
            <SegmentedButton.Label>
              {/* Material colours the words, dimmed for an option that can't be chosen. */}
              <CText
                maxLines={SEGMENTED.labelLines}
                style={materialTextStyle(TYPOGRAPHY.captionMedium)}
              >
                {option.label}
              </CText>
            </SegmentedButton.Label>
          </SegmentedButton>
        ))}
      </SingleChoiceSegmentedButtonRow>
    </ComposeHost>
  );
}

/** Ours: builds without the phone's controls, and iPhone while one option can't be chosen. */
function OurSegmentedControl<T extends string | boolean>({
  options,
  value,
  onChange,
  dark,
  label,
  disabled = false,
}: SegmentedControlProps<T>): React.JSX.Element {
  const { text, muted, border } = themeColors(dark);
  const track = dark ? COLORS.surfaceDark2 : COLORS.surfaceLight2;
  const thumb = dark ? COLORS.surfaceDark : COLORS.white;
  return (
    <View
      style={[styles.track, { backgroundColor: track }]}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        const off = disabled || option.disabled === true;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => {
              if (!chosen) onChange(option.value);
            }}
            disabled={off}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityHint={option.hint}
            accessibilityState={{ checked: chosen, disabled: off }}
            style={[
              styles.segment,
              chosen && [styles.chosen, { backgroundColor: thumb, borderColor: border }],
              option.disabled && styles.unavailable,
            ]}
          >
            <Text
              style={[styles.label, { color: chosen ? text : muted }]}
              numberOfLines={SEGMENTED.labelLines}
              adjustsFontSizeToFit
              minimumFontScale={SEGMENTED.labelMinScale}
              maxFontSizeMultiplier={LAYOUT.largeTextScale}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // The phone's control: the full width of the card, as tall as it draws itself.
  native: {
    alignSelf: 'stretch',
  },
  track: {
    flexDirection: 'row',
    minHeight: SEGMENTED.minHeight,
    borderRadius: SEGMENTED.radius,
    padding: SEGMENTED.inset,
    gap: SEGMENTED.inset,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SEGMENTED.thumbRadius,
    borderWidth: BORDER_WIDTH.w1,
    borderColor: 'transparent',
    paddingHorizontal: SPACE.s6,
    paddingVertical: SPACE.s6,
  },
  chosen: {
    borderWidth: BORDER_WIDTH.w1,
  },
  unavailable: {
    opacity: SEGMENTED.disabledOpacity,
  },
  // The full width of its share, so shrink-to-fit has a width to fit.
  label: {
    ...TYPOGRAPHY.captionMedium,
    alignSelf: 'stretch',
    textAlign: 'center',
  },
});
