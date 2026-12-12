/**
 * ThemeToggle
 *
 * The phone's own dark mode switch where this build has it (Apple's toggle on iPhone, Material's
 * switch on Android; src/lib/settingsControls.ts), on while dark. It stands alone, about the width
 * of our round button, so the "Settings" title beside it keeps its room. Otherwise ours, below.
 *
 * Ours toggles between Light ↔ Dark on each press. Shows the mode you're in as a line sun or moon,
 * like the app's other icons (Apple's own sun and moon where SF Symbols are on).
 *
 * A spring pulse animation plays on every tap (not with Reduce Motion on).
 * It taps as 48 across whatever size it is drawn (Google's 48, more than Apple's 44).
 * Sits on the camera feed so default color is white.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  Animated,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useThemeStore } from '@/store';
import { COLORS, ICON_SIZE, SCALE, SPRING } from '@/constants/tokens';
import { ThemeIcon } from '@/components/ScreenIcons';
import { hasNativeControls, loadCompose, loadSwiftUI } from '@/lib/expoUiModule';
import { haptic } from '@/lib/haptics';
import { settingsControlDraw, shownChoice } from '@/lib/settingsControls';
import { TAP_AREA, tapSlop } from '@/lib/tapArea';

// ─── ThemeToggle ──────────────────────────────────────────────────────────────

interface ThemeToggleProps {
  /** Icon color — defaults to white for use on the dark camera feed */
  color?: string;
  size?: number;
  /** The frame around our button (Settings' round header button); the phone's switch has none. */
  frame?: StyleProp<ViewStyle>;
}

export default function ThemeToggle(props: ThemeToggleProps): React.JSX.Element {
  const draw = settingsControlDraw({ platform: Platform.OS, nativeControls: hasNativeControls() });
  const swift = draw === 'ios' ? loadSwiftUI() : null;
  const compose = draw === 'android' ? loadCompose() : null;
  if (swift || compose) return <PhoneThemeSwitch {...props} swift={swift} compose={compose} />;
  return <OurThemeToggle {...props} />;
}

/** The phone's switch, on while dark: it carries the label and its state for VoiceOver and TalkBack. */
function PhoneThemeSwitch({
  swift,
  compose,
}: ThemeToggleProps & {
  swift: ReturnType<typeof loadSwiftUI>;
  compose: ReturnType<typeof loadCompose>;
}): React.JSX.Element | null {
  const mode = useThemeStore((s) => s.mode);
  const cycleMode = useThemeStore((s) => s.cycleMode);
  const dark = mode === 'dark';
  // Apple's toggle keeps its own copy: the flip shows for one frame, then the saved mode.
  const [picked, setPicked] = useState<boolean | null>(null);
  useEffect(() => {
    if (picked !== null) setPicked(null);
  }, [picked]);
  const shown = shownChoice(picked, dark);
  const flip = (on: boolean) => {
    setPicked(on);
    if (on === dark) return;
    // A switch is felt as one (the same as every other pick in the app).
    haptic('selection');
    cycleMode();
  };
  const scheme = dark ? 'dark' : 'light';

  if (swift) {
    const { Host, Toggle } = swift.ui;
    const { labelsHidden, tint } = swift.modifiers;
    return (
      <Host matchContents ignoreSafeArea="all" colorScheme={scheme}>
        <Toggle
          isOn={shown}
          label="Dark mode"
          onIsOnChange={flip}
          modifiers={[labelsHidden(), tint(COLORS.accent)]}
        />
      </Host>
    );
  }
  if (compose) {
    // Material's host: it has no safe areas to ignore (the rule for Apple's hosts doesn't apply).
    const { Host: ComposeHost, Switch } = compose.ui;
    const { semantics } = compose.modifiers;
    return (
      <ComposeHost matchContents colorScheme={scheme} seedColor={COLORS.accent}>
        <Switch
          value={shown}
          onCheckedChange={flip}
          modifiers={[semantics({ contentDescription: 'Dark mode' })]}
        />
      </ComposeHost>
    );
  }
  return null;
}

/** Ours: a sun or moon you tap, on builds without the phone's controls. */
function OurThemeToggle({
  color = COLORS.white,
  size = ICON_SIZE.i22,
  frame,
}: ThemeToggleProps): React.JSX.Element {
  const mode = useThemeStore((s) => s.mode);
  const cycleMode = useThemeStore((s) => s.cycleMode);
  const scale = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReducedMotion();

  const handlePress = () => {
    // A switch is felt as one (the same as every other pick in the app).
    haptic('selection');
    // Compress then spring back — confirms the tap and switches the icon
    if (!reduceMotion) {
      Animated.sequence([
        Animated.spring(scale, {
          toValue: SCALE.s0_68,
          ...SPRING.press,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          ...SPRING.bounce,
          useNativeDriver: true,
        }),
      ]).start();
    }

    cycleMode();
  };

  const button = (
    <Pressable
      onPress={handlePress}
      accessibilityRole="switch"
      accessibilityLabel="Dark mode"
      accessibilityState={{ checked: mode === 'dark' }}
      hitSlop={tapSlop(size, TAP_AREA.android)}
      style={styles.button}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <ThemeIcon dark={mode === 'dark'} color={color} size={size} />
      </Animated.View>
    </Pressable>
  );
  return frame ? <View style={frame}>{button}</View> : button;
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
