/**
 * One-off choices drawn by the phone (owner, 2026-12-12): Apple's on an iPhone, Material 3 on
 * Android, each only on a build that has the native controls. `src/lib/nativeChoices.ts` says who
 * draws each one; every component here takes the app-drawn control as `fallback` and shows it
 * unchanged wherever the phone doesn't draw it (OTA updates reach builds without the module).
 * - `ChoiceMark`: the mark in a radio or checkbox row. The row stays ours (its press, its
 *   VoiceOver / TalkBack role, label and state); the mark only shows the state, so it takes no
 *   touches and is hidden from screen readers.
 * - `ChoiceChip`: a chip you switch on and off (fitness goals), on Android. The phone's own control
 *   does it all; an iPhone keeps our pill (a chosen goal is a solid black or white fill).
 * - `CameraSegments`, `CameraChip`: Photo / Video, the lens and location over the camera (Android;
 *   on an iPhone the glass pills stay).
 * Apple's hosts ignore the safe areas (they sit among our views); Material's hosts (`MaterialHost`)
 * have no safe areas but move for the keyboard unless told not to, so each one is told not to.
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, View, type Insets } from 'react-native';
import { hasNativeControls, loadCompose, loadSwiftUI } from '@/lib/expoUiModule';
import { choiceDraw, segmentSpoken, type ChoiceDraw, type ChoicePlace } from '@/lib/nativeChoices';
import { TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, COLORS, NATIVE_CHOICE, composeText, withAlpha } from '@/constants/tokens';

/** Who draws a choice in this place on this phone and build. */
export function choiceDrawHere(place: ChoicePlace): ChoiceDraw {
  return choiceDraw({ place, platform: Platform.OS, hasNative: hasNativeControls() });
}

/** Shows only: no touches (the row has them), nothing for screen readers (the row says it). */
function MarkOnly({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={styles.markBox}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </View>
  );
}

/**
 * The mark in a radio or checkbox row. iPhone: Apple's checkmark on the chosen option, and a
 * switch for a line you tick (iPhones have no checkbox). Android: Material's radio button and
 * checkbox.
 */
export function ChoiceMark({
  kind,
  on,
  disabled = false,
  dark,
  tint,
  muted,
  fallback,
}: {
  kind: 'radio' | 'check';
  on: boolean;
  disabled?: boolean;
  dark: boolean;
  /** The chosen colour (the theme's accent). */
  tint: string;
  /** The empty mark's edge (Android). */
  muted: string;
  fallback: React.ReactNode;
}): React.JSX.Element {
  const draw = choiceDrawHere('list');
  const scheme = dark ? 'dark' : 'light';
  if (draw === 'apple') {
    const swift = loadSwiftUI();
    if (swift) {
      const { Host, Image, Toggle } = swift.ui;
      const { disabled: off, labelsHidden, tint: tintMod } = swift.modifiers;
      if (kind === 'radio') {
        return (
          <MarkOnly>
            {on ? (
              <Host matchContents colorScheme={scheme} ignoreSafeArea="all">
                <Image systemName="checkmark" size={NATIVE_CHOICE.checkmarkSize} color={tint} />
              </Host>
            ) : null}
          </MarkOnly>
        );
      }
      return (
        <MarkOnly>
          <Host matchContents colorScheme={scheme} ignoreSafeArea="all">
            <Toggle isOn={on} modifiers={[labelsHidden(), tintMod(tint), off(disabled)]} />
          </Host>
        </MarkOnly>
      );
    }
  } else if (draw === 'material') {
    const compose = loadCompose();
    if (compose) {
      const { Host: MaterialHost, RadioButton, Checkbox } = compose.ui;
      return (
        <MarkOnly>
          <MaterialHost matchContents colorScheme={scheme} ignoreSafeAreaKeyboardInsets>
            {kind === 'radio' ? (
              <RadioButton
                selected={on}
                enabled={!disabled}
                colors={{ selectedColor: tint, unselectedColor: muted }}
              />
            ) : (
              <Checkbox
                value={on}
                enabled={!disabled}
                colors={{
                  checkedColor: tint,
                  uncheckedColor: muted,
                  checkmarkColor: COLORS.offBlack,
                }}
              />
            )}
          </MaterialHost>
        </MarkOnly>
      );
    }
  }
  return <>{fallback}</>;
}

/**
 * A chip you switch on and off. Android: Material's filter chip; on, it fills with `fg` and its
 * words turn `bg`, like ours. An iPhone keeps our pill: Apple's toggle button only tints pale.
 */
export function ChoiceChip({
  label,
  selected,
  onChange,
  dark,
  fg,
  bg,
  fallback,
}: {
  label: string;
  selected: boolean;
  onChange: () => void;
  dark: boolean;
  fg: string;
  bg: string;
  fallback: React.ReactNode;
}): React.JSX.Element {
  // An iPhone keeps our pill (src/lib/nativeChoices.ts): a chosen goal is a solid fill.
  const draw = choiceDrawHere('chip');
  const scheme = dark ? 'dark' : 'light';
  const type = TYPOGRAPHY.filterLabel;
  if (draw === 'material') {
    const compose = loadCompose();
    if (compose) {
      const { Host: MaterialHost, FilterChip, Text } = compose.ui;
      return (
        <MaterialHost matchContents colorScheme={scheme} ignoreSafeAreaKeyboardInsets>
          <FilterChip
            selected={selected}
            onClick={onChange}
            colors={{
              containerColor: bg,
              labelColor: fg,
              selectedContainerColor: fg,
              selectedLabelColor: bg,
            }}
            border={{ width: NATIVE_CHOICE.chipBorder, color: fg }}
          >
            <FilterChip.Label>
              <Text style={composeText(type)}>{label}</Text>
            </FilterChip.Label>
          </FilterChip>
        </MaterialHost>
      );
    }
  }
  return <>{fallback}</>;
}

/** Over the camera: our glass pill's dark wash, hairline and words, the accent when chosen. */
const CAMERA_COLORS = {
  wash: withAlpha(COLORS.black, ALPHA.a35),
  edge: withAlpha(COLORS.white, ALPHA.a18),
  words: withAlpha(COLORS.white, ALPHA.a75),
  chosen: COLORS.accent,
  chosenWords: COLORS.offBlack,
} as const;

export type CameraSegment<K extends string> = {
  key: K;
  label: string;
  /** What TalkBack reads, where the words alone don't say it ("Normal lens, 1×"). */
  spoken?: string;
  /** What choosing it does, read after the label, as our own pill's hint. */
  hint?: string;
};

/** One of a few, over the camera (Photo / Video, the lens). Android: Material's segmented row. */
export function CameraSegments<K extends string>({
  groupLabel,
  segments,
  value,
  onChange,
  disabled,
  fallback,
}: {
  /** The group's name for screen readers ("Lens", "Photo or video"), as our own pills'. */
  groupLabel: string;
  segments: readonly CameraSegment<K>[];
  value: K;
  onChange: (key: K) => void;
  disabled: boolean;
  fallback: React.ReactNode;
}): React.JSX.Element {
  const compose = choiceDrawHere('camera') === 'material' ? loadCompose() : null;
  if (!compose) return <>{fallback}</>;
  const { Host: MaterialHost, SegmentedButton, SingleChoiceSegmentedButtonRow, Text } = compose.ui;
  const { height, semantics } = compose.modifiers;
  const type = TYPOGRAPHY.captionMedium;
  const c = CAMERA_COLORS;
  return (
    <View accessible={false} accessibilityRole="radiogroup" accessibilityLabel={groupLabel}>
      <MaterialHost matchContents colorScheme="dark" ignoreSafeAreaKeyboardInsets>
        <SingleChoiceSegmentedButtonRow modifiers={[height(NATIVE_CHOICE.cameraHeight)]}>
          {segments.map((s) => (
            <SegmentedButton
              key={s.key}
              selected={value === s.key}
              onClick={() => onChange(s.key)}
              enabled={!disabled}
              colors={{
                activeContainerColor: c.chosen,
                activeContentColor: c.chosenWords,
                activeBorderColor: c.edge,
                inactiveContainerColor: c.wash,
                inactiveContentColor: c.words,
                inactiveBorderColor: c.edge,
                disabledActiveContainerColor: c.chosen,
                disabledActiveContentColor: c.chosenWords,
                disabledActiveBorderColor: c.edge,
                disabledInactiveContainerColor: c.wash,
                disabledInactiveContentColor: c.words,
                disabledInactiveBorderColor: c.edge,
              }}
              modifiers={[semantics({ contentDescription: segmentSpoken(s) })]}
            >
              <SegmentedButton.Label>
                <Text style={composeText(type)}>{s.label}</Text>
              </SegmentedButton.Label>
            </SegmentedButton>
          ))}
        </SingleChoiceSegmentedButtonRow>
      </MaterialHost>
    </View>
  );
}

/** A switch over the camera as a full-width chip (Add location). Android: Material's filter chip. */
export function CameraChip({
  label,
  spoken,
  selected,
  onChange,
  disabled,
  hitSlop,
  fallback,
}: {
  label: string;
  /** What TalkBack reads, the same whether it is on or off ("Add location"). */
  spoken: string;
  selected: boolean;
  onChange: () => void;
  disabled: boolean;
  /** The extra touch room our pill had. */
  hitSlop?: Insets;
  fallback: React.ReactNode;
}): React.JSX.Element {
  const compose = choiceDrawHere('camera') === 'material' ? loadCompose() : null;
  if (!compose) return <>{fallback}</>;
  const { Host: MaterialHost, FilterChip, Text } = compose.ui;
  const { fillMaxWidth, height } = compose.modifiers;
  const type = TYPOGRAPHY.chipLabel;
  const c = CAMERA_COLORS;
  // The press, its extra touch room and what screen readers hear are ours, as on our pill; the
  // phone's chip only draws (no touches of its own, so a tap never toggles twice).
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={spoken}
      accessibilityState={{ checked: selected, disabled }}
      hitSlop={hitSlop}
      disabled={disabled}
      onPress={onChange}
      style={({ pressed }) => [styles.grow, pressed && styles.pressed]}
    >
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <MaterialHost
          matchContents={{ vertical: true }}
          colorScheme="dark"
          ignoreSafeAreaKeyboardInsets
        >
          <FilterChip
            selected={selected}
            // Only its look: our Pressable already blocks taps. Material dims a disabled chip.
            enabled={!disabled}
            colors={{
              containerColor: c.wash,
              labelColor: c.words,
              selectedContainerColor: c.chosen,
              selectedLabelColor: c.chosenWords,
            }}
            border={{ color: selected && !disabled ? c.chosen : c.edge }}
            modifiers={[fillMaxWidth(), height(NATIVE_CHOICE.cameraHeight)]}
          >
            <FilterChip.Label>
              <Text
                style={{ ...composeText(type), textAlign: 'center' }}
                maxLines={1}
                overflow="ellipsis"
                modifiers={[fillMaxWidth()]}
              >
                {label}
              </Text>
            </FilterChip.Label>
          </FilterChip>
        </MaterialHost>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  markBox: {
    minWidth: NATIVE_CHOICE.markBox,
    minHeight: NATIVE_CHOICE.markBox,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: {
    flex: 1,
  },
  pressed: {
    opacity: ALPHA.a80,
  },
});
