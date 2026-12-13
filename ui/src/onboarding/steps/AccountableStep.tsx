/**
 * The last screen: doing your Mahi holds you accountable ("Have you done your Mahi today?").
 * Placeholder until its screen is built: the question and Continue.
 */
import React from 'react';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function AccountableStep({ onDone }: SetupStepProps): React.JSX.Element {
  return (
    <StepScreen question="Have you done your Mahi today?" footer={<StepButton label="Continue" onPress={onDone} />} />
  );
}
