/**
 * The card screen, "You need lots of mates on Mahi" (owner, 2026-12-13, Bump's flow): your Mahi
 * card (src/components/MahiCard.tsx) with your invite link as a QR code, your first name and
 * @username. The question rises in (OnboardingFlow), the card grows in, Share and Copy link fade
 * in, then Continue. On Continue the card flies up and away before the next screen.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, {
  Easing,
  FadeIn,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import MahiCard, { MahiCardActions } from '@/components/MahiCard';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useCardInvite } from '@/hooks/useCardInvite';
import { haptic } from '@/lib/haptics';
import { useUserStore } from '@/store/userStore';
import { MOTION, SETUP_CARD, SPACE } from '@/constants/tokens';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

const M = MOTION.onboarding;
// Plain numbers for the worklets below: a worklet captures numbers, never a token object.
const CARD_FROM_SCALE = M.cardFromScale;
const actionsEntering = FadeIn.delay(SETUP_CARD.actionsDelayMs).reduceMotion(ReduceMotion.System);
const continueEntering = FadeIn.delay(SETUP_CARD.continueDelayMs).reduceMotion(ReduceMotion.System);

export default function CardStep({ onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const profile = useUserStore((s) => s.profile);
  const invite = useCardInvite();
  const [leaving, setLeaving] = useState(false);

  // The card grows in from a little smaller while it fades in, with a tap you can feel.
  const grow = useSharedValue(0);
  const fly = useSharedValue(0);
  useEffect(() => {
    grow.set(
      withDelay(
        SETUP_CARD.cardDelayMs,
        withSpring(1, { ...M.step, reduceMotion: ReduceMotion.System }),
        ReduceMotion.System
      )
    );
    const feel = setTimeout(() => haptic('tick'), SETUP_CARD.cardDelayMs);
    return () => clearTimeout(feel);
  }, [grow]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: interpolate(grow.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: fly.value },
      { scale: interpolate(grow.value, [0, 1], [CARD_FROM_SCALE, 1]) },
    ],
  }));

  const next = () => {
    if (leaving) return;
    setLeaving(true);
    haptic('selection');
    if (reduceMotion) {
      onDone();
      return;
    }
    fly.set(
      withTiming(
        M.cardFlyY,
        { duration: SETUP_CARD.flyMs, easing: Easing.in(Easing.cubic) },
        (done) => {
          if (done) scheduleOnRN(onDone);
        }
      )
    );
  };

  return (
    <StepScreen
      question="You need lots of mates on Mahi"
      footer={
        <Reanimated.View entering={continueEntering}>
          <StepButton label="Continue" onPress={next} />
        </Reanimated.View>
      }
    >
      <View style={styles.middle}>
        <Reanimated.View style={cardStyle}>
          <MahiCard
            url={invite.url}
            firstName={profile?.first_name ?? null}
            username={profile?.username ?? null}
            failed={invite.failed}
            onRetry={invite.retry}
          />
        </Reanimated.View>
        <Reanimated.View entering={actionsEntering}>
          <MahiCardActions link={invite.link} dark={dark} />
        </Reanimated.View>
      </View>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', gap: SPACE.s24, paddingHorizontal: SPACE.s20 },
});
