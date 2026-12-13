/** What every setup screen gets from OnboardingFlow (src/lib/setupSteps.ts has the order). */
export interface SetupStepProps {
  /** The account just made. */
  userId: string;
  /** The screen is finished: OnboardingFlow moves on to the next one. */
  onDone: () => void;
}
