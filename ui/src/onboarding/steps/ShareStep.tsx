/**
 * The share link: the envelope turns into the link card, the share sheet opens by itself, the link stays to share or copy.
 * Placeholder until its screen is built: the question and Continue.
 */
import React from 'react';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function ShareStep({ onDone }: SetupStepProps): React.JSX.Element {
  return (
    <StepScreen question="Bring your mates, hold them accountable" footer={<StepButton label="Continue" onPress={onDone} />} />
  );
}
