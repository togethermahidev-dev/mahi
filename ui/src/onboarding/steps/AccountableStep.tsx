/**
 * The last setup screen, "Have you done your Mahi today?" (owner, 2026-12-13): the sign-up
 * screens' accountable page (CreateAccountSheet) moved after the account is made. Doing your Mahi
 * holds you accountable, then the rules, each rising in a beat after the one above. Its button
 * only finishes the setup: the account already exists.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useAppTheme } from '@/hooks/useAppTheme';
import { themeColors } from '@/lib/themeColors';
import { TYPOGRAPHY } from '@/constants/typography';
import { SETUP_CARD, SPACE } from '@/constants/tokens';
import StepScreen, { StepButton, useStepColours } from '../StepScreen';
import type { SetupStepProps } from '../types';

/** The same rules as the welcome cards (60 hours; a miss sends the points back to 0). */
const RULES = [
  'Post a workout and tag a friend.',
  'When a friend tags you, you have 60 hours to post yours.',
  'Post in time and earn a point. Miss it and your points go back to 0.',
] as const;

const rising = (index: number) =>
  FadeInDown.delay(SETUP_CARD.ruleStaggerMs * index).reduceMotion(ReduceMotion.System);

export default function AccountableStep({ onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const { text } = useStepColours();
  const { muted } = themeColors(dark);
  return (
    <StepScreen
      question="Have you done your Mahi today?"
      footer={<StepButton label="Get started" onPress={onDone} />}
    >
      <View style={styles.middle}>
        <Reanimated.Text entering={rising(0)} style={[styles.statement, { color: text }]}>
          Doing your Mahi holds you accountable.
        </Reanimated.Text>
        <View style={styles.rules}>
          {RULES.map((line, index) => (
            <Reanimated.View key={line} entering={rising(index + 1)}>
              <Text style={[styles.rule, { color: muted }]}>{line}</Text>
            </Reanimated.View>
          ))}
        </View>
      </View>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  middle: { paddingHorizontal: SPACE.s24, gap: SPACE.s12 },
  statement: { ...TYPOGRAPHY.display, textAlign: 'center' },
  rules: { gap: SPACE.s12, marginTop: SPACE.s8 },
  rule: { ...TYPOGRAPHY.bodyLarge, textAlign: 'center' },
});
