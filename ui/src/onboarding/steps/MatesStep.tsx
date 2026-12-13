/**
 * "You might know them": contacts on Mahi, each with Follow. Loads fresh each time, never kept on the phone (owner, 2026-12-13).
 * Placeholder until its screen is built: the question and Continue.
 */
import React from 'react';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function MatesStep({ onDone }: SetupStepProps): React.JSX.Element {
  return (
    <StepScreen question="You might know them" footer={<StepButton label="Continue" onPress={onDone} />} />
  );
}
