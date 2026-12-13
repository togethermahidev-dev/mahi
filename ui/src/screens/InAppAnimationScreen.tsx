import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { TYPOGRAPHY } from '@/constants/typography';
import { COLORS, OFFSET, LAUNCH_AURA as L } from '@/constants/tokens';
import { VERSION_LINE } from '@/lib/appBuild';
import { haptic, type HapticMoment } from '@/lib/haptics';
import { auraFrame, auraTimeline, glowGrowth, glowPose, splashCover } from '@/lib/launchAura';

/**
 * The phone's own splash picture (the app icon's gradient with its MAHI letters), and those letters
 * cut out of it, white on clear: laid exactly over the picture's own, they keep MAHI in front of
 * the glow.
 */
const SPLASH = require('../../assets/splash.png');
const WORDMARK = require('../../assets/splash-wordmark.png');
const TIMELINE = auraTimeline();

/** A soft round light in one colour, fading to nothing at its edge. Drawn once, small. */
function Light({ id, color }: { id: string; color: string }) {
  const half = L.drawSize / 2;
  return (
    <Svg width={L.drawSize} height={L.drawSize}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          {L.falloff.map((stop) => (
            <Stop
              key={stop.offset}
              offset={stop.offset}
              stopColor={color}
              stopOpacity={stop.alpha}
            />
          ))}
        </RadialGradient>
      </Defs>
      <Circle cx={half} cy={half} r={half} fill={`url(#${id})`} />
    </Svg>
  );
}

interface Place {
  clock: SharedValue<number>;
  pageWidth: number;
  /** The middle of the MAHI letters on screen. */
  centreX: number;
  centreY: number;
}

/** One glow drifting round the letters, turning, breathing; moved on the UI thread only. */
function Glow({ index, clock, pageWidth, centreX, centreY }: Place & { index: number }) {
  const glow = L.glows[index];
  // Only numbers cross to the UI thread.
  const { stretch, orbitTurns, spinTurns, phase, breaths, alpha } = glow;
  const orbit = glow.orbit * pageWidth;
  const size = (glow.size * pageWidth) / L.drawSize;
  const { breathe, flicker, bloomScale, liftScale } = L;
  const { glowIn, bloom } = TIMELINE;
  const motion = useAnimatedStyle(() => {
    const t = clock.value;
    const f = auraFrame(t, glowIn, bloom);
    const pose = glowPose(t, orbit, orbitTurns, spinTurns, phase, breaths, breathe, flicker);
    const scale = size * pose.breath * glowGrowth(f.rise, f.lift, bloomScale, liftScale);
    return {
      opacity: alpha * f.aura * pose.light,
      transform: [
        { translateX: pose.x },
        { translateY: pose.y },
        { rotate: `${pose.turn}rad` },
        { scaleX: scale },
        { scaleY: scale * stretch },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        styles.glow,
        { left: centreX - L.drawSize / 2, top: centreY - L.drawSize / 2 },
        motion,
      ]}
    >
      <Light id={`launch-glow-${index}`} color={glow.color} />
    </Animated.View>
  );
}

/** The white light in the middle of the letters that swells into the bloom. */
function Core({ clock, pageWidth, centreX, centreY }: Place) {
  const { alpha } = L.core;
  const size = (L.core.size * pageWidth) / L.drawSize;
  const { bloomScale, liftScale } = L;
  const { glowIn, bloom } = TIMELINE;
  const motion = useAnimatedStyle(() => {
    const f = auraFrame(clock.value, glowIn, bloom);
    return {
      opacity: alpha * f.rise,
      transform: [{ scale: size * glowGrowth(f.rise, f.lift, bloomScale, liftScale) }],
    };
  });
  return (
    <Animated.View
      style={[
        styles.glow,
        { left: centreX - L.drawSize / 2, top: centreY - L.drawSize / 2 },
        motion,
      ]}
    >
      <Light id="launch-core" color={L.core.color} />
    </Animated.View>
  );
}

interface Props {
  /** Mount the destination while this screen still covers it whole. */
  onReveal: () => void;
  onComplete: () => void;
}

export default function InAppAnimationScreen({ onReveal, onComplete }: Props): React.JSX.Element {
  const initial = useWindowDimensions();
  const [page, setPage] = useState(() => ({ width: initial.width, height: initial.height }));
  const reduced = useReducedMotion();
  const clock = useSharedValue(0);
  const callbacks = useRef({ onReveal, onComplete });
  useEffect(() => {
    callbacks.current = { onReveal, onComplete };
  }, [onReveal, onComplete]);

  useEffect(() => {
    let alive = true;
    let revealed = false;
    let completed = false;
    const feel = (moment: HapticMoment) => {
      if (alive && !reduced && AppState.currentState === 'active') haptic(moment);
    };
    const reveal = () => {
      if (!alive || revealed) return;
      revealed = true;
      callbacks.current.onReveal();
    };
    const complete = () => {
      if (!alive || completed) return;
      completed = true;
      reveal();
      callbacks.current.onComplete();
    };
    clock.value = 0;
    if (reduced) {
      reveal();
      clock.value = withTiming(1, { duration: L.reducedMs }, (done) => {
        if (done) scheduleOnRN(complete);
      });
    } else {
      // One clock, run evenly; each leg ends on a beat.
      const [toReveal, toGlowIn, toBloom, toEnd] = TIMELINE.legs;
      clock.value = withSequence(
        withTiming(TIMELINE.reveal, { duration: toReveal, easing: Easing.linear }, (done) => {
          if (done) scheduleOnRN(reveal);
        }),
        withTiming(TIMELINE.glowIn, { duration: toGlowIn, easing: Easing.linear }),
        withTiming(TIMELINE.bloom, { duration: toBloom, easing: Easing.linear }, (done) => {
          if (done) scheduleOnRN(feel, 'glow');
        }),
        withTiming(1, { duration: toEnd, easing: Easing.linear }, (done) => {
          if (done) scheduleOnRN(complete);
        })
      );
    }
    // Never replay the intro or strand the launch screen after an interruption.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        cancelAnimation(clock);
        complete();
      }
    });
    return () => {
      alive = false;
      subscription.remove();
      cancelAnimation(clock);
    };
  }, [clock, reduced]);

  // With Reduce Motion the clock is only the fade: nothing glows, nothing moves.
  const plain = reduced ? 1 : 0;
  const rise = reduced ? 0 : L.liftDistance;
  const { glowIn, bloom } = TIMELINE;
  const rootMotion = useAnimatedStyle(() => {
    const gone = plain ? clock.value : auraFrame(clock.value, glowIn, bloom).lift;
    return { opacity: 1 - gone, transform: [{ translateY: -rise * gone }] };
  });
  // The splash's version line, there at the hand-over, fades as the glow comes in.
  const versionMotion = useAnimatedStyle(() => ({
    opacity: plain ? 1 : 1 - auraFrame(clock.value, glowIn, bloom).aura,
  }));

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setPage((was) => (was.width === width && was.height === height ? was : { width, height }));
  };
  const cover = splashCover(page);
  const place = {
    clock,
    pageWidth: page.width,
    centreX: cover.centre.x,
    centreY: cover.centre.y,
  };

  return (
    <Animated.View
      style={[styles.root, rootMotion]}
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image source={SPLASH} resizeMode="cover" style={styles.picture} />
      {!reduced && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {L.glows.map((glow, index) => (
            <Glow key={`${glow.color}-${glow.phase}`} index={index} {...place} />
          ))}
          <Core {...place} />
        </View>
      )}
      <Image source={WORDMARK} style={[styles.wordmark, cover.wordmark]} />
      <Animated.Text style={[styles.version, versionMotion]}>{VERSION_LINE}</Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  // As the splash shows it: filling the screen, cropped to fit, its middle colour behind it.
  picture: { ...StyleSheet.absoluteFill, backgroundColor: COLORS.splash },
  glow: { position: 'absolute', width: L.drawSize, height: L.drawSize },
  wordmark: { position: 'absolute' },
  // Where the splash puts its version line (src/screens/SplashScreen.tsx).
  version: {
    ...TYPOGRAPHY.caption,
    color: COLORS.white,
    position: 'absolute',
    bottom: OFFSET.o40,
    left: 0,
    right: 0,
    textAlign: 'center',
  },
});
