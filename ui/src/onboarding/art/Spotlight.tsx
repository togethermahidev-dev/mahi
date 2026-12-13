/**
 * What sits under the phone's permission box while it asks (owner, 2026-12-13, like Bump's): the
 * screen dims, a soft Mahi-blue glow appears under where the box will be, and three arrows point
 * up at its Allow button. The arrows are the phone's own (SF Symbols that draw themselves on, on
 * iOS 26; Material Symbols on Android, rising in); the glow has no native piece, so it is drawn.
 *
 * Over the whole screen, decoration only: no touches, nothing for screen readers (the phone's box
 * speaks). Each new `round` draws the arrows again. Reduce Motion: everything fades, nothing moves.
 */
import React, { useEffect } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { drawOnAvailable, SETUP_SYMBOLS } from '@/lib/setupSymbols';
import { ALPHA, COLORS, MOTION, SETUP_PERMISSIONS as S, withAlpha } from '@/constants/tokens';
import PhoneSymbol from '../PhoneSymbol';

export default function Spotlight({
  visible,
  round,
}: {
  visible: boolean;
  /** A new number draws the arrows again (0: none yet). */
  round: number;
}): React.JSX.Element {
  const { width, height } = useWindowDimensions();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: S.dimMs });
  }, [visible, shown]);
  const fading = useAnimatedStyle(() => ({ opacity: shown.value }));

  const below = Platform.OS === 'android' ? S.arrowsBelowCentre.android : S.arrowsBelowCentre.ios;
  const arrowsTop = height / 2 + below;

  return (
    <Reanimated.View
      style={[StyleSheet.absoluteFill, fading]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(COLORS.black, S.dim) }]}
      />
      <Svg
        width={S.glowWidth}
        height={S.glowHeight}
        style={[
          styles.glow,
          { top: arrowsTop - S.glowHeight / 2, left: (width - S.glowWidth) / 2 },
        ]}
      >
        <Defs>
          <RadialGradient id="setupGlow" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={COLORS.white} stopOpacity={S.glowAlpha} />
            <Stop offset="0.45" stopColor={COLORS.accent} stopOpacity={ALPHA.a30} />
            <Stop offset="1" stopColor={COLORS.accent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse
          cx={S.glowWidth / 2}
          cy={S.glowHeight / 2}
          rx={S.glowWidth / 2}
          ry={S.glowHeight / 2}
          fill="url(#setupGlow)"
        />
      </Svg>
      {round > 0 ? <Arrows key={round} top={arrowsTop} /> : null}
    </Reanimated.View>
  );
}

/** The middle arrow up, and one each side leaning in towards it. */
function Arrows({ top }: { top: number }) {
  const still = useReducedMotion();
  // Apple draws them on (iOS 26); elsewhere they rise in and fade in here instead.
  const drawn = drawOnAvailable(Platform.OS, Platform.Version) || still;
  const rise = useSharedValue(drawn ? 0 : S.arrowRise);
  const fade = useSharedValue(drawn ? 1 : 0);
  useEffect(() => {
    if (drawn) return;
    rise.value = withSpring(0, MOTION.onboarding.pop);
    fade.value = withTiming(1, { duration: S.dimMs });
  }, [drawn, rise, fade]);
  const moving = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: rise.value }],
  }));

  return (
    <Reanimated.View style={[styles.arrows, { top }, moving]}>
      <View style={styles.side}>
        <PhoneSymbol
          symbol={SETUP_SYMBOLS.arrowInFromLeft}
          size={S.sideArrowSize}
          color={COLORS.white}
          drawOn
        />
      </View>
      <PhoneSymbol symbol={SETUP_SYMBOLS.arrowUp} size={S.arrowSize} color={COLORS.white} drawOn />
      <View style={styles.side}>
        <PhoneSymbol
          symbol={SETUP_SYMBOLS.arrowInFromRight}
          size={S.sideArrowSize}
          color={COLORS.white}
          drawOn
        />
      </View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute' },
  arrows: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: S.sideArrowGap,
  },
  side: { marginTop: S.sideArrowDrop },
});
