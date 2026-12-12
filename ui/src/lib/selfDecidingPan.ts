import { Gesture } from 'react-native-gesture-handler';
import { SWIPE } from '@/constants/tokens';

/**
 * A pan that decides for itself when to take a touch: its own touch callbacks call
 * `manager.activate()` or `manager.fail()` (the page swipe, the camera's pull, the feed's swipes).
 *
 * Manual activation alone is not enough. The gesture library holds such a pan back with a guard,
 * and every redraw of the screen around it re-sends the pan's settings, which swaps that guard
 * for a new one that doesn't know the finger already on the screen. Mid-touch the phone then
 * starts the pan by itself at its own ~10pt, and it takes the touch from the page swipe (owner,
 * 2026-12-12: "we can't swipe between messages, camera and profile"). A start distance no finger
 * can reach keeps the phone from ever starting it; only `manager.activate()` does
 * (neverStartsByItself, swipeRules.ts).
 */
export function selfDecidingPan() {
  return Gesture.Pan().manualActivation(true).minDistance(SWIPE.holdUntilDecided);
}
