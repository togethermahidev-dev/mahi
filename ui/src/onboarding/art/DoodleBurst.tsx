/**
 * The burst round a refused permission switch (owner, 2026-12-13, like Bump's, with Mahi's own
 * doodles): a zigzag, crosses, a dumbbell and a mark, as the phone's own symbols (each bouncing
 * with Apple's effect on iPhone), pop out round the switch, shake (MOTION.onboarding.shakeDeg) and
 * fade over MOTION.onboarding.doodleMs, then `onDone`. Red, the only red on the screen besides
 * Tap to fix. Decoration only. Reduce Motion: the doodles appear in place and fade.
 *
 * Centred on its parent (the switch's box): give it a parent that lets it spill out.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { DOODLES, type SetupSymbol } from '@/lib/setupSymbols';
import { MOTION, SETUP_PERMISSIONS as S } from '@/constants/tokens';
import PhoneSymbol from '../PhoneSymbol';

const M = MOTION.onboarding;

export default function DoodleBurst({
  color,
  onDone,
}: {
  color: string;
  onDone: () => void;
}): React.JSX.Element {
  const still = useReducedMotion();
  const out = useSharedValue(still ? 1 : 0);
  const turn = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (!still) {
      const step = { duration: S.shakeStepMs };
      out.value = withSpring(1, M.pop);
      turn.value = withSequence(
        withTiming(M.shakeDeg, step),
        withTiming(-M.shakeDeg, step),
        withTiming(M.shakeDeg, step),
        withTiming(-M.shakeDeg, step),
        withTiming(0, step)
      );
    }
    fade.value = withDelay(
      S.doodleHoldMs,
      withTiming(0, { duration: M.doodleMs - S.doodleHoldMs }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(onDone);
      })
    );
    // Once, as it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View
      style={styles.burst}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {S.doodleSpots.map((spot, i) => (
        <Doodle
          key={i}
          symbol={DOODLES[i % DOODLES.length]!}
          x={spot.x * S.doodleSpread}
          y={spot.y * S.doodleSpread}
          turnDeg={spot.turnDeg}
          out={out}
          turn={turn}
          fade={fade}
          color={color}
        />
      ))}
    </View>
  );
}

function Doodle({
  symbol,
  x,
  y,
  turnDeg,
  out,
  turn,
  fade,
  color,
}: {
  symbol: SetupSymbol;
  x: number;
  y: number;
  turnDeg: number;
  out: SharedValue<number>;
  turn: SharedValue<number>;
  fade: SharedValue<number>;
  color: string;
}) {
  const from = S.doodleFromScale;
  const moving = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [
      { translateX: x * out.value },
      { translateY: y * out.value },
      { scale: from + (1 - from) * out.value },
      { rotate: `${turnDeg + turn.value}deg` },
    ],
  }));
  return (
    <Reanimated.View style={[styles.doodle, moving]}>
      <PhoneSymbol symbol={symbol} size={S.doodleSize} color={color} effect="bounce" trigger={1} />
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  burst: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doodle: { position: 'absolute' },
});
