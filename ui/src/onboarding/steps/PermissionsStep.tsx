/**
 * Notifications, contacts, camera and microphone, one row at a time, with the spotlight, the refused-switch doodles and the thank-you scribble.
 * Placeholder until its screen is built: the question and Continue.
 */
import React from 'react';
import StepScreen, { StepButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function PermissionsStep({ onDone }: SetupStepProps): React.JSX.Element {
  return (
    <StepScreen question="Mahi needs a few permissions" footer={<StepButton label="Continue" onPress={onDone} />} />
  );
}
