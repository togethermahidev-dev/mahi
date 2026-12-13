import { create } from 'zustand';

/**
 * The sign-up answers, screen by screen (src/lib/signUpSteps.ts). No password: there is none. The
 * display name, number and goals are asked after sign-up (the 'about' setup step).
 */
interface SignUpFormState {
  firstName: string;
  lastName: string;
  username: string;
  /** Whole years, as typed (two digits at most). */
  age: string;
  email: string;
  /**
   * This app run is finishing its own email sign-up (the account is made and signing in): App
   * keeps the profile screens away meanwhile (appleSignIn.profileStep). Left alone by reset().
   */
  saving: boolean;
  setSaving: (saving: boolean) => void;
  // Actions
  setField: <
    K extends keyof Omit<SignUpFormState, 'setField' | 'reset' | 'saving' | 'setSaving'>,
  >(
    key: K,
    val: SignUpFormState[K]
  ) => void;
  reset: () => void;
}

const initialState = {
  firstName: '',
  lastName: '',
  username: '',
  age: '',
  email: '',
};

export const useSignUpStore = create<SignUpFormState>((set) => ({
  ...initialState,
  saving: false,
  setSaving: (saving) => set({ saving }),
  setField: (key, val) => set({ [key]: val } as Partial<SignUpFormState>),
  reset: () => set(initialState),
}));
