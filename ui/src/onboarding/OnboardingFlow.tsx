/**
 * The setup screens after the account is made, like Bump's (owner, 2026-12-13): a bit about you, the mates card,
 * permissions, the share link, "You might know them", then the accountable screen. The order and
 * where someone is live in src/lib/setupSteps.ts; each screen is its own file in ./steps.
 *
 * Shown only to an account just made on this phone. Until the saved step is read nothing is drawn
 * but the page colour, so no screen flashes and swaps. Each new screen rises in as the old one
 * leaves upward (./motion.ts).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { finishSetup, loadSetupStep, saveSetupStep, setupStepAfter, type SetupStep } from '@/lib/setupSteps';
import { reportError } from '@/lib/sentry';
import { useStepColours } from './StepScreen';
import { stepEntering, stepExiting } from './motion';
import type { SetupStepProps } from './types';
import AboutStep from './steps/AboutStep';
import CardStep from './steps/CardStep';
import PermissionsStep from './steps/PermissionsStep';
import ShareStep from './steps/ShareStep';
import MatesStep from './steps/MatesStep';
import AccountableStep from './steps/AccountableStep';

const SCREENS: Record<SetupStep, React.ComponentType<SetupStepProps>> = {
  about: AboutStep,
  card: CardStep,
  permissions: PermissionsStep,
  share: ShareStep,
  mates: MatesStep,
  accountable: AccountableStep,
};

interface Props {
  userId: string;
  /**
   * Called once: straight away when this account owes no setup (`shown` false), else after the
   * last screen (`shown` true).
   */
  onFinished: (shown: boolean) => void;
  /** Each screen as it opens (the lock-screen tracker follows it). */
  onStep?: (step: SetupStep) => void;
}

export default function OnboardingFlow({ userId, onFinished, onStep }: Props): React.JSX.Element {
  const { bg } = useStepColours();
  const [step, setStep] = useState<SetupStep | null>(null);

  useEffect(() => {
    let live = true;
    loadSetupStep(userId)
      .then((saved) => {
        if (!live) return;
        if (saved) setStep(saved);
        else onFinished(false);
      })
      .catch((err) => {
        reportError(err, { flow: 'setup', action: 'load' });
        if (live) onFinished(false);
      });
    return () => {
      live = false;
    };
    // Read once per account; onFinished may change identity between renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (step) onStep?.(step);
  }, [step, onStep]);

  const next = useCallback(() => {
    if (!step) return;
    const after = setupStepAfter(step);
    if (after) {
      setStep(after);
      saveSetupStep(userId, after).catch((err) => reportError(err, { flow: 'setup', action: 'save' }));
      return;
    }
    finishSetup(userId)
      .catch((err) => reportError(err, { flow: 'setup', action: 'finish' }))
      .finally(() => onFinished(true));
  }, [step, userId, onFinished]);

  if (!step) return <View style={[styles.root, { backgroundColor: bg }]} />;
  const Screen = SCREENS[step];
  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      <Reanimated.View key={step} entering={stepEntering} exiting={stepExiting} style={styles.root}>
        <Screen userId={userId} onDone={next} />
      </Reanimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
