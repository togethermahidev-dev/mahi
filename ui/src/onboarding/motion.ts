/**
 * The motion every Bump-style screen shares (owner, 2026-12-13: "the motion swipe on the features
 * of the onboarding screens"), as Reanimated layout animations built from MOTION.onboarding.
 * Put them on a keyed Reanimated view: a new key plays the old one's exit and the new one's entry.
 * Reduce Motion (system setting): Reanimated swaps each for a plain fade-free jump.
 */
import {
  FadeIn,
  FadeInDown,
  FadeOutUp,
  ReduceMotion,
  SlideInRight,
} from 'react-native-reanimated';
import { MOTION } from '@/constants/tokens';

const M = MOTION.onboarding;

/** A screen's question and answer rising in. */
export const stepEntering = FadeInDown.springify()
  .damping(M.step.damping)
  .stiffness(M.step.stiffness)
  .mass(M.step.mass)
  .withInitialValues({ opacity: 0, transform: [{ translateY: M.stepEnterY }] })
  .reduceMotion(ReduceMotion.System);

/** …and leaving upward as the next screen comes. */
export const stepExiting = FadeOutUp.springify()
  .damping(M.step.damping)
  .stiffness(M.step.stiffness)
  .mass(M.step.mass)
  .reduceMotion(ReduceMotion.System);

/** A permission row sliding in once the one above is answered. */
export const rowEntering = SlideInRight.springify()
  .damping(M.step.damping)
  .stiffness(M.step.stiffness)
  .withInitialValues({ originX: M.rowFromX })
  .reduceMotion(ReduceMotion.System);

/** Continue rising in a beat after the screen. */
export const buttonEntering = FadeIn.delay(M.buttonDelayMs).reduceMotion(ReduceMotion.System);
