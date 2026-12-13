/**
 * What sign-up (CreateAccountSheet) and log-in (LoginSheet) share, like Bump's (owner, 2026-12-13):
 * - the look of a question screen: the question small and centred, the answer huge and centred
 *   with no box (`stepText`), a short line under it, a small text button;
 * - `HoldTight`: "Hold tight, we're just checking it's you…" while the code is emailed. A Mahi-blue
 *   tile with the phone's own thumbs up comes in from the side, turned; pops; holds; and leaves the
 *   other way (MOTION.onboarding hero…);
 * - the code screen's question, with the address underlined, and its countdown to a new code;
 * - `TickTile`: on the right code, a big tick tile pops, holds and leaves upward.
 * The symbol is Apple's on iPhone (SF Symbol with Apple's own bounce effect, through @expo/ui),
 * Material's on Android, and our drawing on a build without either. Reduce Motion: the tiles only
 * fade in and out.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ThumbsUpIcon, TickIcon } from '@/components/ScreenIcons';
import { loadSwiftUI } from '@/lib/expoUiModule';
import { SF_SYMBOLS } from '@/lib/sfSymbols';
import { codeTimes, resendLine } from '@/lib/otpCode';
import { haptic } from '@/lib/haptics';
import { STEP_FIELD_TEXT, TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, COLORS, MOTION, OFFSET, SIGN_UP_TILES, SPACE } from '@/constants/tokens';

const M = MOTION.onboarding;
const T = SIGN_UP_TILES;
const HIT_SLOP = { top: OFFSET.o8, bottom: OFFSET.o8, left: OFFSET.o8, right: OFFSET.o8 };

/** A small text button under a screen's answer ("Send a new code", "Got an invite code?"). */
export function TextButton({
  label,
  colour,
  onPress,
}: {
  label: string;
  colour: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [stepText.textButton, pressed && stepText.pressed]}
      accessibilityRole="button"
      hitSlop={HIT_SLOP}
    >
      <Text style={[stepText.textButtonLabel, { color: colour }]}>{label}</Text>
    </Pressable>
  );
}

// ─── The tile with the phone's own symbol ─────────────────────────────────────

type TileIcon = 'thumbsUp' | 'tick';

/** The symbol inside the tile, in the ink that reads on Mahi blue. Decoration: screen readers skip it. */
function TileSymbol({ icon }: { icon: TileIcon }): React.JSX.Element {
  const size = T.heroSymbol;
  const color = COLORS.offBlack;
  const swift = Platform.OS === 'ios' ? loadSwiftUI() : null;
  const name = SF_SYMBOLS[icon];
  if (swift && name) {
    const { Host, Image } = swift.ui;
    const { symbolEffect } = swift.modifiers;
    return (
      <Host matchContents ignoreSafeArea="all">
        <Image
          systemName={name}
          size={size}
          color={color}
          modifiers={[symbolEffect({ effect: 'bounce', direction: 'up', scope: 'wholeSymbol' })]}
        />
      </Host>
    );
  }
  return icon === 'tick' ? (
    <TickIcon size={size} color={color} />
  ) : (
    <ThumbsUpIcon size={size} color={color} />
  );
}

function Tile({ icon }: { icon: TileIcon }): React.JSX.Element {
  return (
    <View
      style={styles.tile}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <TileSymbol icon={icon} />
    </View>
  );
}

/** A stable callback for the end of an animation, read on the JS side (the worklet gets only it). */
function useWhenGone(onGone: () => void): () => void {
  const latest = useRef(onGone);
  useEffect(() => {
    latest.current = onGone;
  }, [onGone]);
  return useCallback(() => latest.current(), []);
}

// ─── "Hold tight…" ────────────────────────────────────────────────────────────

/**
 * The picture while the code is emailed: in from the left, turned; a pop; a hold; out to the right
 * turned the other way. `onGone` once it has left (the code screen follows when the email has gone).
 */
export function HoldTight({ onGone }: { onGone: () => void }): React.JSX.Element {
  const reduce = useReducedMotion();
  const gone = useWhenGone(onGone);
  const fromX = M.heroFromX;
  const x = useSharedValue(reduce ? 0 : -fromX);
  const turn = useSharedValue(reduce ? 0 : M.heroTurnDeg);
  const scale = useSharedValue(1);
  const shown = useSharedValue(reduce ? 0 : 1);

  useEffect(() => {
    const leave = { duration: T.leaveMs };
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(gone);
    };
    haptic('tick');
    if (reduce) {
      shown.value = withSequence(
        withTiming(1, leave),
        withDelay(M.heroHoldMs, withTiming(0, leave, done))
      );
      return;
    }
    x.value = withSequence(
      withSpring(0, M.pop),
      withDelay(M.heroHoldMs, withTiming(fromX, leave, done))
    );
    turn.value = withSequence(
      withSpring(0, M.pop),
      withDelay(M.heroHoldMs, withTiming(-M.heroTurnDeg, leave))
    );
    scale.value = withSequence(withSpring(M.heroPopScale, M.pop), withSpring(1, M.pop));
  }, [reduce, gone, fromX, x, turn, scale, shown]);

  const style = useAnimatedStyle(() => {
    // Fades as it leaves to the right.
    const leaving = x.value > 0 ? x.value / fromX : 0;
    return {
      opacity: shown.value * (1 - leaving),
      transform: [{ translateX: x.value }, { rotate: `${turn.value}deg` }, { scale: scale.value }],
    };
  });

  return (
    <Reanimated.View style={[styles.moment, style]}>
      <Tile icon="thumbsUp" />
    </Reanimated.View>
  );
}

// ─── The tick ─────────────────────────────────────────────────────────────────

/** On the right code: the big tick tile pops in, holds, and leaves upward. `onGone` once it has. */
export function TickTile({ onGone }: { onGone: () => void }): React.JSX.Element {
  const reduce = useReducedMotion();
  const gone = useWhenGone(onGone);
  const scale = useSharedValue(reduce ? 1 : 0);
  const y = useSharedValue(0);
  const shown = useSharedValue(reduce ? 0 : 1);

  useEffect(() => {
    const leave = { duration: T.leaveMs };
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(gone);
    };
    haptic('tick');
    if (reduce) {
      shown.value = withSequence(
        withTiming(1, leave),
        withDelay(T.tickHoldMs, withTiming(0, leave, done))
      );
      return;
    }
    scale.value = withSequence(withSpring(M.heroPopScale, M.pop), withSpring(1, M.pop));
    y.value = withDelay(T.tickHoldMs, withTiming(T.tickLeaveY, leave, done));
    shown.value = withDelay(T.tickHoldMs, withTiming(0, leave));
  }, [reduce, gone, scale, y, shown]);

  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <Reanimated.View style={[styles.moment, style]}>
      <Tile icon="tick" />
    </Reanimated.View>
  );
}

// ─── The code screen ──────────────────────────────────────────────────────────

/** "Enter the code we just emailed to <address>.", the address underlined, like Bump's. */
export function CodeQuestion({ email, colour }: { email: string; colour: string }) {
  return (
    <Text style={[stepText.question, { color: colour }]} accessibilityRole="header">
      Enter the code we just emailed to <Text style={stepText.address}>{email}</Text>.
    </Text>
  );
}

/**
 * How long until a new code can be asked for, and how long the code has left, from when it was
 * sent; counts down while the screen is open.
 */
export function useCodeClock(sentAt: number | null): { resendInMs: number; secondsLeft: number } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (sentAt == null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const clock = setInterval(tick, T.clockMs);
    return () => {
      clearTimeout(first);
      clearInterval(clock);
    };
  }, [sentAt]);
  // A code sent after the last tick counts as just sent, never as sent in the future.
  return sentAt == null
    ? { resendInMs: 0, secondsLeft: 0 }
    : codeTimes(sentAt, Math.max(now, sentAt));
}

/** Under the boxes: the countdown to a new code, then the link to send one. */
export function ResendLink({
  resendInMs,
  expired,
  colour,
  muted,
  onPress,
}: {
  resendInMs: number;
  /** The code has run out: say so, with the link. */
  expired: boolean;
  colour: string;
  muted: string;
  onPress: () => void;
}): React.JSX.Element {
  const wait = resendLine(resendInMs);
  if (wait) return <Text style={[stepText.note, { color: muted }]}>{wait}</Text>;
  return (
    <>
      {expired ? (
        <Text style={[stepText.note, { color: muted }]}>That code has run out.</Text>
      ) : null}
      <TextButton label="Send a new code" colour={colour} onPress={onPress} />
    </>
  );
}

// ─── The look ─────────────────────────────────────────────────────────────────

/** The question screens' text, shared by sign-up and log-in. */
export const stepText = StyleSheet.create({
  // Like Bump's: the question small and centred, the answer huge and centred, no box.
  question: { ...TYPOGRAPHY.h3, textAlign: 'center' },
  address: { ...TYPOGRAPHY.h3, textDecorationLine: 'underline' },
  field: { ...STEP_FIELD_TEXT, textAlign: 'center', paddingVertical: SPACE.s4 },
  note: { ...TYPOGRAPHY.small, textAlign: 'center' },
  textButton: { alignSelf: 'center' },
  textButtonLabel: { ...TYPOGRAPHY.bodyStrong, textAlign: 'center' },
  pressed: { opacity: ALPHA.a70 },
});

const styles = StyleSheet.create({
  moment: { alignSelf: 'center', marginVertical: SPACE.s24 },
  tile: {
    width: T.heroTile,
    height: T.heroTile,
    borderRadius: T.heroRadius,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
