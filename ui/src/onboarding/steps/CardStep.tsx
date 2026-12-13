/**
 * The mates card: your profile card with your invite QR, share and copy link (Bump: "You need lots of friends").
 * Placeholder until its screen is built: the question and Continue.
 */
import React from 'react';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function CardStep({ onDone }: SetupStepProps): React.JSX.Element {
  return (
    <StepScreen question="You need lots of mates on Mahi" footer={<StepButton label="Continue" onPress={onDone} />} />
  );
}
