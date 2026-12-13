/**
 * The handwritten thank-you above a permission switch that was just allowed (owner, 2026-12-13,
 * like Bump's, in Mahi's own word): "cheers", in lowercase joined-up writing, draws itself on over
 * MOTION.onboarding.scribbleMs, stays a moment (SETUP_PERMISSIONS.scribbleHoldMs), fades, then
 * `onDone`. There is no native piece for handwriting, so this one is drawn (react-native-svg).
 * Decoration only. Reduce Motion: the word appears whole, then fades.
 *
 * Centred above its parent (the switch's box): give it a parent that lets it spill out.
 */
import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Path } from 'react-native-svg';
import { MOTION, SETUP_PERMISSIONS as S } from '@/constants/tokens';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);

/** "cheers" as one pen stroke, drawn in a 72 × 34 box (drawing units), and the stroke's length. */
const CHEERS =
  'M14 17 C10 13 3 16 4 23 C5 29 12 29 15 25 C18 20 21 10 21 5 C21 1 17 2 17 8 L17 29 ' +
  'C18 22 22 19 25 21 C27 23 26 28 28 28 C31 28 34 25 36 22 C38 19 35 17 33 19 ' +
  'C30 22 31 29 37 28 C40 27 43 24 45 22 C47 19 44 17 42 19 C39 22 40 29 46 28 ' +
  'C49 27 51 23 52 20 C53 23 55 22 57 20 C56 24 57 28 60 28 C62 28 64 25 66 21 ' +
  'C67 24 70 26 68 28.5 C66 30.5 62 29.5 62 27.5';
const CHEERS_BOX = '0 0 72 34';
const CHEERS_LENGTH = 216;

export default function Scribble({
  color,
  onDone,
}: {
  color: string;
  onDone: () => void;
}): React.JSX.Element {
  const still = useReducedMotion();
  const drawn = useSharedValue(still ? 1 : 0);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (!still) {
      drawn.value = withTiming(1, {
        duration: MOTION.onboarding.scribbleMs,
        easing: Easing.out(Easing.quad),
      });
    }
    fade.value = withDelay(
      MOTION.onboarding.scribbleMs + S.scribbleHoldMs,
      withTiming(0, { duration: S.dimMs }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(onDone);
      })
    );
    // Once, as it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pen = useAnimatedProps(() => ({ strokeDashoffset: CHEERS_LENGTH * (1 - drawn.value) }));
  const fading = useAnimatedStyle(() => ({ opacity: fade.value }));

  return (
    <Reanimated.View
      style={[styles.box, fading]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={S.scribbleWidth} height={S.scribbleHeight} viewBox={CHEERS_BOX}>
        <AnimatedPath
          d={CHEERS}
          stroke={color}
          strokeWidth={S.scribbleStroke}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          strokeDasharray={CHEERS_LENGTH}
          animatedProps={pen}
        />
      </Svg>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    bottom: S.scribbleLift,
    alignSelf: 'center',
  },
});
