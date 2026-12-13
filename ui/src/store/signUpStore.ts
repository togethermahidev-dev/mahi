import { create } from 'zustand';

/** The sign-up answers, screen by screen (src/lib/signUpSteps.ts). No password: there is none. */
interface SignUpFormState {
  firstName: string;
  lastName: string;
  username: string;
  displayName: string;
  /** Whole years, as typed (two digits at most). */
  age: string;
  contactNumber: string;
  fitnessGoals: string[];
  email: string;
  /**
   * This app run is finishing its own email sign-up (the account is made and signing in): App
   * keeps the profile screens away meanwhile (appleSignIn.profileStep). Left alone by reset().
   */
  saving: boolean;
  setSaving: (saving: boolean) => void;
  // Actions
  setField: <
    K extends keyof Omit<SignUpFormState, 'setField' | 'toggleGoal' | 'reset' | 'saving' | 'setSaving'>,
  >(
    key: K,
    val: SignUpFormState[K]
  ) => void;
  toggleGoal: (goal: string) => void;
  reset: () => void;
}

const initialState = {
  firstName: '',
  lastName: '',
  username: '',
  displayName: '',
  age: '',
  contactNumber: '',
  fitnessGoals: [] as string[],
  email: '',
};

export const useSignUpStore = create<SignUpFormState>((set) => ({
  ...initialState,
  saving: false,
  setSaving: (saving) => set({ saving }),
  setField: (key, val) => set({ [key]: val } as Partial<SignUpFormState>),
  toggleGoal: (goal) =>
    set((state) => ({
      fitnessGoals: state.fitnessGoals.includes(goal)
        ? state.fitnessGoals.filter((g) => g !== goal)
        : [...state.fitnessGoals, goal],
    })),
  reset: () => set(initialState),
}));
