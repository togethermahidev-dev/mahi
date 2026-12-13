import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Animated,
  AppState,
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  Linking,
  useWindowDimensions,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { supabase } from '@/lib/supabase';
import { sendOTP, verifyOTP, clearOTP, getOTPState, OTP_LENGTH } from '@/lib/otp';
import { sanitiseOtp, reusableCode, codeTimes } from '@/lib/otpCode';
import { completeSignup } from '@/api/auth';
import OtpCodeInput from '@/components/OtpCodeInput';
import KeyboardInset, { useKeyboardOpen } from '@/components/KeyboardInset';
import { useFeedStore, useInviteStore, useSignUpStore, useTagStore, useUserStore } from '@/store';
import { getProfile } from '@/api';
import { invitePreviewLine, typedInvite } from '@/lib/inviteLink';
import { appleName } from '@/lib/appleSignIn';
import { useAuthStore } from '@/store/authStore';
import {
  getPasswordStrength,
  MIN_PASSWORD_LENGTH,
  PASSWORD_HINT,
  PASSWORD_RULES,
  type Strength,
} from '@/lib/password';
import {
  authErrorText,
  dateOfBirthIso,
  dateOfBirthProblem,
  displayNameProblem,
  MIN_AGE,
  usernameProblem,
  WEAK_PASSWORD_MESSAGE,
} from '@/lib/account';
import {
  dobDigits,
  dobFromDigits,
  dobShown,
  isFullDob,
  signUpSteps,
  stepAfter,
  stepBefore,
  typedDob,
  ukLocal,
  ukNumber,
  type SignUpStep,
} from '@/lib/signUpSteps';
import { endOnboarding, trackOnboarding } from '@/lib/onboardingTracker';
import { clearSignUp, loadSignUp, resumeAt, saveSignUp } from '@/lib/signUpResume';
import { sitePageUrl } from '@/lib/mahiLinks';
import { reportAuthError } from '@/lib/authReport';
import { Sentry, reportError } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';
import { env } from '@/lib/env';
import { FIELD_TEXT, GLYPH, LETTERING, STEP_FIELD_TEXT, TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BORDER_WIDTH,
  OFFSET,
  RADIUS,
  SIGN_UP_STICKER,
  SIZE,
  SPACE,
  SPRING,
  withAlpha,
} from '@/constants/tokens';
import { themeColors, useAppTheme } from '@/hooks/useAppTheme';
import { useHoldUpdateWhile } from '@/lib/updateHold';
import { ChoiceChip } from '@/components/NativeChoice';

const SUPABASE_URL = env.supabaseUrl;

const DOMAINS = ['gmail.com', 'hotmail.com', 'icloud.com', 'outlook.com', 'yahoo.com'];
const GOALS = [
  'Lose weight',
  'Build muscle',
  'Improve endurance',
  'Flexibility',
  'General fitness',
  'Sports performance',
];
const HIT_SLOP = { top: OFFSET.o8, bottom: OFFSET.o8, left: OFFSET.o8, right: OFFSET.o8 };

/** A small text button under a screen's answer. */
function TextButton({
  label,
  colour,
  onPress,
}: {
  label: string;
  colour: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
      accessibilityRole="button"
      hitSlop={HIT_SLOP}
    >
      <Text style={[styles.textButtonLabel, { color: colour }]}>{label}</Text>
    </Pressable>
  );
}

// ─── Props ───────────────────────────────────────────────────────────────────
interface Props {
  visible: boolean;
  onDismiss: () => void;
  onAuthComplete: () => void;
  /**
   * Set for a new Apple or Google account (already signed in, no profile yet): sign-up starts at
   * the name screen, skips email, password and code, and saves the profile for this account.
   * Closing it signs out (the caller does that in onDismiss).
   */
  socialUserId?: string;
  /** Which one made that account, for the sign-up count. */
  socialProvider?: 'apple' | 'google' | null;
}

// ─── Component ───────────────────────────────────────────────────────────────
/**
 * Sign-up, one question per full screen, like Bump's (owner, 2026-12-13: "full screen step views
 * where the field is not boxes and also auto selected for them to type"). A small question, the
 * answer huge and centred with no box, selected as the screen opens so the keyboard is up. The
 * keyboard's return key moves on; the code and the date of birth move on by themselves once
 * complete; only the number, goals and last screens have a button. A MAHI sticker drifts between
 * screens. The order is src/lib/signUpSteps.ts; the lock-screen tracker follows each screen
 * (onboardingTracker.ts).
 */
export default function CreateAccountSheet({
  visible,
  onDismiss,
  onAuthComplete,
  socialUserId,
  socialProvider,
}: Props): React.JSX.Element {
  // No update screen while signing in (lib/updateHold.ts).
  useHoldUpdateWhile(visible, 'signin');
  const social = socialUserId != null;
  const steps = useMemo(() => signUpSteps(social), [social]);
  const firstStep = steps[0]!;
  const { dark } = useAppTheme();
  const bg = dark ? COLORS.bgDark : COLORS.white;
  const text = dark ? COLORS.white : COLORS.inkDeep;
  const inputBg = dark ? COLORS.surfaceDark : COLORS.surfaceLight;
  const { muted, border } = themeColors(dark);
  const iconSurface = dark
    ? withAlpha(COLORS.offWhite, ALPHA.a08)
    : withAlpha(COLORS.offBlack, ALPHA.a05);
  const green = dark ? COLORS.success : COLORS.successDeep;
  const red = dark ? COLORS.dangerSoft : COLORS.dangerDeep;
  const amber = dark ? COLORS.amber : COLORS.amberText;
  // The keyboard covers the home-indicator strip: the button keeps that inset only while it's closed.
  const keyboardOpen = useKeyboardOpen();

  // ── UI state (local) ───────────────────────────────────────────────────────
  const [step, setStep] = useState<SignUpStep>(firstStep);
  // The screen for typing an invite code, opened from the email screen (not one of the steps).
  const [typingInvite, setTypingInvite] = useState(false);
  const atStart = step === firstStep && !typingInvite;
  // An invite the app was opened with, or one typed in. Claimed after sign-up.
  const invitePreview = useInviteStore((s) => s.preview);
  const pendingInvite = useInviteStore((s) => s.pendingToken);
  const inviteChecked = useInviteStore((s) => s.previewChecked);
  // The invite the card on the first screen has said (email, or name for Apple and Google): who
  // sent it and that you'll follow each other. Creating the account with it shown is the yes to
  // it, so it's claimed once the profile is saved. Any other invite is asked about after sign-up
  // (InviteConfirmSheet).
  const inviteOnCard = invitePreview?.open && atStart ? pendingInvite : null;
  const shownInvite = useRef<string | null>(null);
  useEffect(() => {
    if (inviteOnCard) shownInvite.current = inviteOnCard;
  }, [inviteOnCard]);
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // The code, in one field; the digits are drawn from it
  const [otp, setOtp] = useState('');
  // Code verified on the code screen — complete-signup checks it again before creating the account.
  const [enteredCode, setEnteredCode] = useState('');
  const [codeAt, setCodeAt] = useState<number | null>(null);
  // A sign-up left half-way reopens where it was (signUpResume.ts). Nothing shows until it's been
  // looked for, so the first screen never swaps for the saved one.
  const [ready, setReady] = useState(false);
  const lookedFor = useRef(false);
  // The saved screen, when its code had run out: gone back to once a new code is checked.
  const resumeThen = useRef<SignUpStep | null>(null);
  // The account is made: nothing more is saved.
  const finished = useRef(false);
  // The field of the screen on show (the first one on the name screen).
  const fieldRef = useRef<TextInputInstance>(null);
  const lastNameRef = useRef<TextInputInstance>(null);

  // Code screen — countdown timer & resend cooldown
  const [secondsLeft, setSecondsLeft] = useState(600);
  const [resendReady, setResendReady] = useState(false);
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);

  // Username screen — availability
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'unknown' | 'invalid'
  >('idle');
  const usernameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Return was pressed while the name was still being checked: move on once it's free.
  const nextWhenChecked = useRef(false);

  // Email screen — email-exists hint (debounced, non-blocking)
  const [emailExists, setEmailExists] = useState(false);
  const emailTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Zustand form state ─────────────────────────────────────────────────────
  const {
    email,
    password,
    firstName,
    lastName,
    dobDD,
    dobMM,
    dobYYYY,
    contactNumber,
    username,
    displayName,
    fitnessGoals,
    setField,
    toggleGoal,
    reset: resetForm,
  } = useSignUpStore();

  // Apple or Google account: pre-fill the name it gave (kept in the form at sign-in, and on the
  // account in case the app was closed since). Never overwrites what was typed.
  const socialMeta = useAuthStore((st) => (social ? st.user?.user_metadata : undefined));
  useEffect(() => {
    if (!social || !visible) return;
    const name = appleName(socialMeta);
    const form = useSignUpStore.getState();
    if (!form.firstName && name.firstName) form.setField('firstName', name.firstName);
    if (!form.lastName && name.lastName) form.setField('lastName', name.lastName);
    if (!form.displayName && name.displayName) form.setField('displayName', name.displayName);
  }, [social, visible, socialMeta]);

  // ── A sign-up left half-way reopens at its screen ──────────────────────────
  // (owner, 2026-12-13: the lock-screen card and the Dynamic Island open Mahi "at the onboarding
  // step they were in"; so does opening Mahi again). The code screen reopens only while its code
  // still works; past the code, a code that's run out reopens the password screen first, with the
  // field empty (the typed password is kept only while a code still counts).
  useEffect(() => {
    if (!visible || lookedFor.current) return;
    lookedFor.current = true;
    let live = true;
    void (async () => {
      try {
        const saved = await loadSignUp();
        const sent = saved && !social ? await getOTPState() : null;
        if (!live) return;
        const now = Date.now();
        const sentAt =
          saved && sent && reusableCode(sent, saved.form.email, now) ? sent.sentAt : null;
        const at = saved ? resumeAt(saved, socialUserId ?? null, now, sentAt) : null;
        if (saved && at) {
          // The password goes back only while its code still counts; otherwise the field is
          // empty and the stored copy is replaced at the save below.
          useSignUpStore.setState({
            ...saved.form,
            password: at.keepPassword ? saved.password : '',
          });
          if (at.keepCode) {
            setEnteredCode(saved.code);
            setCodeAt(saved.codeAt);
          }
          if (at.step === 'code') setCodeSentAt(sentAt);
          resumeThen.current = at.then;
          setStep(at.step);
        } else if (saved) {
          void clearSignUp();
        }
      } catch (e) {
        // Never stuck on a blank screen: anything that goes wrong starts the sign-up from the top.
        reportError(e, { flow: 'signup', action: 'resume', level: 'warning' });
      } finally {
        if (live) setReady(true);
      }
    })();
    return () => {
      live = false;
      lookedFor.current = false;
    };
  }, [visible, social, socialUserId]);

  // ── Saved at each screen, and as Mahi goes to the background ──────────────
  useEffect(() => {
    if (!visible || !ready) return;
    const save = () => {
      if (finished.current) return;
      const f = useSignUpStore.getState();
      void saveSignUp({
        step,
        social,
        userId: socialUserId ?? null,
        savedAt: Date.now(),
        form: {
          email: f.email,
          firstName: f.firstName,
          lastName: f.lastName,
          dobDD: f.dobDD,
          dobMM: f.dobMM,
          dobYYYY: f.dobYYYY,
          contactNumber: f.contactNumber,
          username: f.username,
          displayName: f.displayName,
          fitnessGoals: f.fitnessGoals,
        },
        password: social ? '' : f.password,
        code: enteredCode,
        codeAt,
      });
    };
    save();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') save();
    });
    return () => sub.remove();
  }, [visible, ready, step, social, socialUserId, enteredCode, codeAt]);

  // ── Each screen opens with its field selected, so the keyboard is ready ────
  // (autoFocus on each field does the same as it appears; this also covers coming back to a
  // screen). The goals screen has no field: the keyboard goes away there.
  useEffect(() => {
    if (!visible || !ready) return;
    if ((step === 'goals' || step === 'accountable') && !typingInvite) Keyboard.dismiss();
    else fieldRef.current?.focus();
  }, [visible, ready, step, typingInvite]);

  // ── The lock-screen tracker follows each screen ───────────────────────────
  useEffect(() => {
    if (visible && ready) trackOnboarding(step, social);
  }, [visible, ready, step, social]);

  // ── Countdown timer (runs from when the current code was sent) ────────────
  useEffect(() => {
    if (step !== 'code' || codeSentAt === null) return;
    const { secondsLeft: left, resendInMs } = codeTimes(codeSentAt, Date.now());
    setSecondsLeft(left);
    setResendReady(resendInMs === 0);
    const countdown = setInterval(() => {
      setSecondsLeft(codeTimes(codeSentAt, Date.now()).secondsLeft);
    }, 1000);
    const resendTimer = setTimeout(() => setResendReady(true), resendInMs);
    return () => {
      clearInterval(countdown);
      clearTimeout(resendTimer);
    };
  }, [step, codeSentAt]);

  // ── Username availability (real query against profiles table) ─────────────
  useEffect(() => {
    if (!username) {
      setUsernameStatus('idle');
      return;
    }
    if (usernameTimer.current) clearTimeout(usernameTimer.current);
    // The server keeps the same rule; a name that breaks it isn't worth asking about.
    if (usernameProblem(username)) {
      setUsernameStatus('invalid');
      return;
    }
    setUsernameStatus('checking');
    usernameTimer.current = setTimeout(async () => {
      // Signed out, profiles can't be read; the server answers free or taken only.
      const { data, error } = await supabase.rpc('username_available', {
        p_username: username,
      });
      const status = error ? 'unknown' : data ? 'available' : 'taken';
      if (error) reportError(error, { flow: 'signup', action: 'checkUsername', level: 'warning' });
      setUsernameStatus(status);
      // Return was pressed while checking: a free name (or one that couldn't be checked; the
      // server checks again at the end) moves on to the next screen.
      if (nextWhenChecked.current) {
        nextWhenChecked.current = false;
        if (status !== 'taken') {
          setStep((s) => (s === 'username' ? (stepAfter(signUpSteps(false), s) ?? s) : s));
        }
      }
    }, 500);
  }, [username]);

  // ── Email-exists check (debounced, non-blocking UX hint) ──────────────────
  useEffect(() => {
    if (!email || !email.includes('@')) {
      setEmailExists(false);
      return;
    }
    if (emailTimer.current) clearTimeout(emailTimer.current);
    emailTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/check-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.toLowerCase() }),
        });
        const json = await res.json();
        setEmailExists(json.exists === true);
      } catch (e) {
        reportError(e, { flow: 'signup', action: 'checkEmail', level: 'warning' });
        setEmailExists(false); // never block sign-up on error
      }
    }, 700);
  }, [email]);

  // ── OTP input handler ──────────────────────────────────────────────────────
  // Typed, pasted or autofilled: once the whole code is in, check it (pass the
  // code directly to avoid stale state).
  const handleOtpChange = (raw: string) => {
    const code = sanitiseOtp(raw, OTP_LENGTH);
    setOtp(code);
    if (code.length === OTP_LENGTH) checkCode(code);
  };

  // ── Reset everything on close ──────────────────────────────────────────────
  const handleDismiss = useCallback(() => {
    setStep(firstStep);
    setTypingInvite(false);
    setError('');
    setLoading(false);
    setShowPassword(false);
    setOtp('');
    setEnteredCode('');
    setCodeAt(null);
    setUsernameStatus('idle');
    nextWhenChecked.current = false;
    resumeThen.current = null;
    setEmailExists(false);
    // Closed: nothing is kept to reopen, and the lock-screen tracker ends. (An Apple or Google
    // sign-up stays on its first screen while the sign-out finishes, never a blank one.)
    if (!social) setReady(false);
    void clearSignUp();
    endOnboarding();
    // The sent-code record is kept, so reopening with the same email goes back to that code.
    resetForm();
    onDismiss();
  }, [onDismiss, resetForm, firstStep, social]);

  // ── Moving between screens ─────────────────────────────────────────────────
  const forward = () => {
    const next = stepAfter(steps, step);
    if (!next) return;
    setError('');
    setStep(next);
  };

  // Back one screen; on the first, close (an Apple or Google account signs out there).
  const handleBack = () => {
    if (loading) return;
    setError('');
    if (typingInvite) {
      setTypingInvite(false);
      return;
    }
    const before = stepBefore(steps, step);
    if (before) setStep(before);
    else handleDismiss();
  };

  // ── Step handlers ──────────────────────────────────────────────────────────

  // Password → code: send the code
  const sendCode = async () => {
    if (!email.trim()) {
      setError('Email is required.');
      return;
    }
    if (!password.trim()) {
      setError('Password is required.');
      return;
    }
    // One rule, said the same way as the hint under the field.
    if (password.length < MIN_PASSWORD_LENGTH || getPasswordStrength(password) === 'low') {
      setError(WEAK_PASSWORD_MESSAGE);
      return;
    }
    setError('');
    setLoading(true);
    try {
      // Back then Next (or closing and reopening) with the same email: the code already sent
      // still works, so go back to it. Asking again inside a minute is refused by the server
      // and would leave the user stuck here; after that it would cancel the code they have.
      const sent = await getOTPState();
      if (sent && reusableCode(sent, email, Date.now())) {
        posthog.capture('signup_otp_reused');
        setCodeSentAt(sent.sentAt);
        setStep('code');
        return;
      }
      await sendOTP(email.trim());
      Sentry.addBreadcrumb({ category: 'signup', message: 'OTP sent', level: 'info' });
      posthog.capture('signup_otp_sent');
      setCodeSentAt(Date.now());
      setStep('code');
    } catch (e: any) {
      reportAuthError(e, 'signup', 'send_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // Code → name: the server checks the code now (verify-otp); complete-signup checks it again on
  // the last screen before creating the account. codeOverride used by auto-advance (avoids stale
  // otp state after setOtp).
  const checkCode = async (codeOverride?: string) => {
    const code = codeOverride ?? otp;
    if (code.length < OTP_LENGTH) {
      setError(`Enter the ${OTP_LENGTH}-digit code.`);
      return;
    }
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      await verifyOTP(email, code);
      await clearOTP(); // spent on the server: going back to the email must send a fresh one
      setEnteredCode(code);
      setCodeAt(Date.now());
      Sentry.addBreadcrumb({ category: 'signup', message: 'OTP verified', level: 'info' });
      posthog.capture('signup_otp_verified');
      // Reopened after the saved code ran out: back to the screen it was left on.
      setStep(resumeThen.current ?? 'name');
      resumeThen.current = null;
    } catch (e: any) {
      posthog.capture('signup_otp_rejected');
      reportAuthError(e, 'signup', 'verify_otp');
      setError(authErrorText(e?.message, 'check-code'));
      setOtp('');
      fieldRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  // Resend OTP
  const handleResend = async () => {
    if (!resendReady) return;
    setError('');
    setLoading(true);
    try {
      await sendOTP(email.trim());
      setOtp('');
      setEnteredCode('');
      setCodeSentAt(Date.now());
    } catch (e: any) {
      reportAuthError(e, 'signup', 'resend_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // What's wrong with the username, or null (checked on its screen and again at the end).
  const usernameStepProblem = (): string | null => {
    if (!username.trim()) return 'Username is required.';
    const problem = usernameProblem(username);
    if (problem) return problem;
    return usernameStatus === 'taken' ? 'That username is already taken.' : null;
  };

  // The button under every screen: check this screen's answer, then move on.
  const handleNext = () => {
    if (loading) return;
    if (typingInvite) {
      setTypingInvite(false);
      return;
    }
    setError('');
    switch (step) {
      case 'email':
        if (!email.trim()) return setError('Email is required.');
        return forward();
      case 'password':
        return void sendCode();
      case 'code':
        return void checkCode();
      case 'name':
        if (!firstName.trim() || !lastName.trim()) {
          return setError('First and last name are required.');
        }
        return forward();
      case 'birthday': {
        // 13 or older; complete-signup checks it again.
        const problem = dateOfBirthProblem({ dd: dobDD, mm: dobMM, yyyy: dobYYYY });
        if (problem) return setError(problem);
        return forward();
      }
      case 'username': {
        const problem = usernameStepProblem();
        if (problem) return setError(problem);
        // Still checking: the note under the field says so; move on once it answers.
        if (usernameStatus === 'checking') {
          nextWhenChecked.current = true;
          return;
        }
        return forward();
      }
      case 'displayName': {
        const problem = displayNameProblem(displayName);
        if (problem) return setError(problem);
        return forward();
      }
      case 'goals':
        if (fitnessGoals.length === 0) return setError('Select at least one fitness goal.');
        return forward();
      case 'accountable':
        return void handleCreateAccount();
      default:
        // The number is optional.
        return forward();
    }
  };

  // The Terms and Privacy policy open on the website (Linking: the phone's browser).
  const openSitePage = (page: 'terms' | 'privacy') => {
    Linking.openURL(sitePageUrl(page)).catch((e) =>
      reportError(e, { flow: 'signup', action: `open_${page}`, level: 'warning' })
    );
  };

  // Last screen: create the account
  const handleCreateAccount = async () => {
    const nameProblem = usernameStepProblem() ?? displayNameProblem(displayName);
    if (nameProblem) {
      setError(nameProblem);
      return;
    }
    // Still checking: the username screen's note says so; wait for it.
    if (usernameStatus === 'checking') return;
    if (fitnessGoals.length === 0) {
      setError('Select at least one fitness goal.');
      return;
    }
    if (!social && enteredCode.length < OTP_LENGTH) {
      setError('Go back and enter the code from your email again.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const dob = dateOfBirthIso({ dd: dobDD, mm: dobMM, yyyy: dobYYYY });
      let userId: string;
      if (socialUserId) {
        // Signed in with Apple or Google already: only the profile is left to save.
        userId = socialUserId;
      } else {
        // 1. Create the confirmed auth user server-side. complete-signup only
        //    does so for a code verify-otp accepted in the last 30 minutes; an
        //    expired one surfaces here as the thrown error message.
        await completeSignup(email.trim().toLowerCase(), password, enteredCode, dob);
        // The account exists: the saved password and code have done their job.
        finished.current = true;
        await clearSignUp();

        // 2. Sign in to obtain a session
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (signInError || !signInData.session) {
          throw new Error(signInError?.message ?? 'Sign in failed.');
        }
        userId = signInData.session.user.id;
      }

      // The invite the card showed is said yes to before the profile exists, so the claim (which
      // waits for the profile) goes ahead as soon as it's saved.
      if (shownInvite.current) useInviteStore.getState().confirm(shownInvite.current);

      // 3. Insert profile row (auth.uid() is now set via RLS). The date of birth and number are
      //    moved into profile_private by the database; the number may be empty.
      const { error: profileError } = await supabase.from('profiles').insert({
        id: userId,
        username: username.trim().toLowerCase(),
        display_name: displayName.trim() || null,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        date_of_birth: dob,
        contact_number: ukNumber(contactNumber),
        fitness_goals: fitnessGoals.length > 0 ? fitnessGoals : null,
      });
      if (profileError)
        throw new Error('Profile save failed: ' + profileError.message, { cause: profileError });

      // Signing in (step 2) already started loading the profile, before it existed. Load it again
      // now it's saved, so the camera and the invite claim (which waits for it) can go ahead.
      const { data: savedProfile, error: reloadError } = await getProfile(userId);
      if (reloadError) {
        reportError(reloadError, { flow: 'signup', action: 'reloadProfile' });
      } else if (savedProfile) {
        useUserStore.getState().setProfile(savedProfile);
        useFeedStore.getState().sync(true);
        useTagStore.getState().syncOpenTags();
      }

      // 4. Track completed sign-up — fitness_goals is used in PostHog dashboards. `joined_via`
      //    splits the two paths (Maximus, 2026-10-07): an invite from a mate, or downloaded alone.
      const joinedVia = useInviteStore.getState().pendingToken ? 'invite' : 'self';
      posthog.capture('signup_completed', {
        fitness_goals: fitnessGoals,
        joined_via: joinedVia,
        method: social ? (socialProvider ?? 'apple') : 'email',
        $set_once: { joined_via: joinedVia },
      });
      Sentry.addBreadcrumb({ category: 'signup', message: 'Account created', level: 'info' });
      // Email: the code is spent. Apple or Google: the form held this account's details, so it's
      // cleared. Nothing is kept to reopen.
      finished.current = true;
      await clearSignUp();
      if (social) resetForm();
      else await clearOTP();

      // 5. onAuthStateChange in App.tsx fires from signInWithPassword above,
      //    switching to CameraScreen. onAuthComplete triggers the exit animation.
      onAuthComplete();
    } catch (e: any) {
      reportAuthError(e, 'signup', 'create_account');
      setError(authErrorText(e?.message, 'create'));
    } finally {
      setLoading(false);
    }
  };

  // ── Derived values ────────────────────────────────────────────────────────
  const strength = getPasswordStrength(password);
  const strengthColour = strength === 'high' ? green : strength === 'medium' ? amber : red;
  const strengthLabel = strength === 'high' ? 'High' : strength === 'medium' ? 'Medium' : 'Low';

  const atIndex = email.indexOf('@');
  const showPills = atIndex !== -1 && email.slice(atIndex + 1).length <= 1;
  const localPart = atIndex !== -1 ? email.slice(0, atIndex + 1) : email + '@';

  // The date of birth is typed on the number pad and shown as DD / MM / YYYY; a whole valid date
  // moves on by itself (the number pad has no return key).
  const dob = dobDigits({ dd: dobDD, mm: dobMM, yyyy: dobYYYY });
  const setDob = (typed: string) => {
    const digits = typedDob(typed);
    const parts = dobFromDigits(digits);
    setField('dobDD', parts.dd);
    setField('dobMM', parts.mm);
    setField('dobYYYY', parts.yyyy);
    setError('');
    if (!isFullDob(digits)) return;
    const problem = dateOfBirthProblem(parts);
    if (problem) setError(problem);
    else forward();
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  // Only these screens have a button: the number pad has no return key, and goals and the last
  // screen have no field. Everywhere else the keyboard's return key moves on.
  // The date of birth gets one too once it's whole (come back to, or reopened): typing moves on
  // only as the last digit goes in.
  const hasButton =
    !typingInvite &&
    (step === 'number' ||
      step === 'goals' ||
      step === 'accountable' ||
      (step === 'birthday' && isFullDob(dob)));
  const buttonLabel =
    step === 'accountable'
      ? 'Create account'
      : step === 'number' && !contactNumber.trim()
        ? 'Skip'
        : 'Next';
  // An invite from a link is still loading: no "Got an invite code?" until it has.
  const inviteLoading = !!pendingInvite && !codeInput && !inviteChecked;

  // ── The drifting MAHI sticker (like Bump's) ────────────────────────────────
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const spotIndex = reduceMotion || typingInvite ? 0 : steps.indexOf(step);
  const spot = SIGN_UP_STICKER.spots[spotIndex % SIGN_UP_STICKER.spots.length]!;
  const spotX = spot.x * width;
  const spotY = spot.y * SIGN_UP_STICKER.areaHeight;
  const [stickerAt] = useState(() => new Animated.ValueXY({ x: spotX, y: spotY }));
  useEffect(() => {
    if (reduceMotion) {
      stickerAt.setValue({ x: spotX, y: spotY });
      return;
    }
    Animated.spring(stickerAt, {
      toValue: { x: spotX, y: spotY },
      ...SPRING.page,
      useNativeDriver: true,
    }).start();
  }, [spotX, spotY, reduceMotion, stickerAt]);

  // ── Pieces every screen uses ───────────────────────────────────────────────
  // The question: small and centred, read out as the screen's heading.
  const question = (title: string) => (
    <Text style={[styles.question, { color: text }]} accessibilityRole="header">
      {title}
    </Text>
  );
  // A short line under the answer.
  const note = (line: string, colour: string = muted) => (
    <Text style={[styles.note, { color: colour }]}>{line}</Text>
  );

  // A screen's field: huge centred text on the page, no box, selected as the screen opens.
  const field = {
    style: [styles.field, { color: text }],
    placeholderTextColor: muted,
    selectionColor: COLORS.accent,
    keyboardAppearance: dark ? ('dark' as const) : ('light' as const),
    autoFocus: true,
    // Return moves on without closing the keyboard, so it stays up for the next screen.
    submitBehavior: 'submit' as const,
    onSubmitEditing: handleNext,
  };

  const inviteCard = invitePreview ? (
    <View style={[styles.inviteCard, { backgroundColor: inputBg }]}>
      <Text style={[styles.inviteWho, { color: text }]}>@{invitePreview.username} invited you</Text>
      <Text style={[styles.inviteWhat, { color: muted }]}>
        {invitePreviewLine({
          ...invitePreview,
          inviter: invitePreview.username,
          followRequest: invitePreview.follow_request,
        })}
      </Text>
    </View>
  ) : null;

  // ── The screens ────────────────────────────────────────────────────────────
  const inviteScreen = (
    <>
      {question('Got an invite?')}
      <TextInput
        ref={fieldRef}
        {...field}
        value={codeInput}
        onChangeText={(v) => {
          // A code, or a whole invite link pasted in.
          setCodeInput(v);
          useInviteStore.getState().setPending(typedInvite(v));
        }}
        placeholder="Link or code"
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="done"
        accessibilityLabel="Invite link or code"
      />
      {codeInput.trim().length >= 6 && (!pendingInvite || inviteChecked)
        ? note(
            pendingInvite
              ? "That invite code isn't right. Check it and try again."
              : 'An invite code is 6 letters and numbers.'
          )
        : note('Paste the link or code a friend sent you.')}
      {inviteCard}
    </>
  );

  const screens: Record<SignUpStep, React.ReactNode> = {
    email: (
      <>
        {inviteCard}
        {question('What’s your email?')}
        <TextInput
          ref={fieldRef}
          {...field}
          value={email}
          onChangeText={(v) => {
            setField('email', v);
            setError('');
          }}
          placeholder="you@email.com"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="Email"
        />
        {/* Email domain suggestion pills */}
        {showPills && (
          <View style={styles.pillRow}>
            {DOMAINS.map((domain) => (
              <Pressable
                key={domain}
                style={({ pressed }) => [
                  styles.pill,
                  { borderColor: text },
                  pressed && styles.pressed,
                ]}
                onPress={() => setField('email', localPart + domain)}
                accessibilityRole="button"
                accessibilityLabel={`Use @${domain}`}
              >
                <Text style={[styles.pillText, { color: text }]}>@{domain}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {/* Email-exists hint (non-blocking) */}
        {emailExists && note('Looks like you have an account — try logging in.', amber)}
        {/* An invite typed in: its own screen, back here with return or the arrow */}
        {!invitePreview && !inviteLoading ? (
          <TextButton
            label={codeInput ? 'Change the invite code' : 'Got an invite code?'}
            colour={text}
            onPress={() => {
              setError('');
              setTypingInvite(true);
            }}
          />
        ) : null}
      </>
    ),
    password: (
      <>
        {question('Make a password')}
        {/* The email again, out of sight, so the phone saves the password with it (the email is
            on the screen before). */}
        <TextInput
          value={email}
          editable={false}
          textContentType="username"
          autoComplete="email"
          style={styles.hiddenField}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <TextInput
          ref={fieldRef}
          {...field}
          value={password}
          onChangeText={(v) => {
            setField('password', v);
            setError('');
          }}
          placeholder="Password"
          secureTextEntry={!showPassword}
          textContentType="newPassword"
          autoComplete="new-password"
          passwordRules={PASSWORD_RULES}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="Password"
        />
        {/* The rule, from the start, so the hint and the check agree */}
        {note(PASSWORD_HINT)}
        {password.length > 0 && (
          <View style={styles.strengthRow}>
            {(['low', 'medium', 'high'] as Strength[]).map((lvl) => {
              const levels: Record<Strength, number> = { low: 1, medium: 2, high: 3 };
              const active = levels[strength!] >= levels[lvl];
              return (
                <View
                  key={lvl}
                  style={[
                    styles.strengthSegment,
                    { backgroundColor: active ? strengthColour : inputBg },
                  ]}
                />
              );
            })}
            <Text style={[styles.strengthLabel, { color: strengthColour }]}>{strengthLabel}</Text>
          </View>
        )}
        <TextButton
          label={showPassword ? 'Hide password' : 'Show password'}
          colour={text}
          onPress={() => setShowPassword((p) => !p)}
        />
      </>
    ),
    code: (
      <>
        {question('Enter the code')}
        <OtpCodeInput
          ref={fieldRef}
          value={otp}
          onChange={handleOtpChange}
          length={OTP_LENGTH}
          textColor={text}
          boxColor={muted}
          autoFocus
          bare
        />
        {note(`Sent to ${email}`)}
        {note(
          secondsLeft > 0 ? `Expires in ${mins}:${secs}` : 'Code expired — please resend',
          secondsLeft < 60 ? red : muted
        )}
        {resendReady ? (
          <TextButton label="Resend code" colour={text} onPress={handleResend} />
        ) : (
          note('Resend available in 1 min')
        )}
      </>
    ),
    name: (
      <>
        {/* Apple and Google accounts skip the email screen, so the invite is said here instead. */}
        {social ? inviteCard : null}
        {question('What’s your name?')}
        <TextInput
          ref={fieldRef}
          {...field}
          value={firstName}
          onChangeText={(v) => setField('firstName', v)}
          onSubmitEditing={() => lastNameRef.current?.focus()}
          placeholder="First name"
          textContentType="givenName"
          autoComplete="given-name"
          autoCapitalize="words"
          returnKeyType="next"
          accessibilityLabel="First name"
        />
        <TextInput
          ref={lastNameRef}
          {...field}
          autoFocus={false}
          value={lastName}
          onChangeText={(v) => setField('lastName', v)}
          placeholder="Last name"
          textContentType="familyName"
          autoComplete="family-name"
          autoCapitalize="words"
          returnKeyType="next"
          accessibilityLabel="Last name"
        />
      </>
    ),
    birthday: (
      <>
        {question('When’s your birthday?')}
        <TextInput
          ref={fieldRef}
          {...field}
          value={dobShown(dob)}
          onChangeText={setDob}
          placeholder="DD / MM / YYYY"
          keyboardType="number-pad"
          accessibilityLabel="Date of birth: day, month, year"
        />
        {/* Why it's asked: 13 or older (store review for 1.0.0). Nothing in the app shows it. */}
        {note(
          `You need to be ${MIN_AGE} or older. We use it to keep Mahi safe and never show it on your profile.`
        )}
      </>
    ),
    number: (
      <>
        {question('What’s your phone number?')}
        {/* "+44" stays in front, like Bump's; only the rest is kept (Mahi is UK only, #275). */}
        <TextInput
          ref={fieldRef}
          {...field}
          value={contactNumber ? `+44 ${contactNumber}` : ''}
          onChangeText={(v) => setField('contactNumber', ukLocal(v))}
          placeholder="+44 7400 123456"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          accessibilityLabel="Phone number, optional"
        />
        {note('Optional. We use it to keep Mahi safe and never show it on your profile.')}
      </>
    ),
    username: (
      <>
        {question('Pick a username')}
        {/* The @ stays in front while there's a name. */}
        <TextInput
          ref={fieldRef}
          {...field}
          value={username ? `@${username}` : ''}
          onChangeText={(v) => {
            setField('username', v.replace(/@/g, ''));
            setUsernameStatus('idle');
          }}
          placeholder="@janesmith"
          // The @handle is not the login, so keep iOS from offering saved passwords here.
          textContentType="none"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="Username"
        />
        {usernameStatus === 'checking' && note('Checking…')}
        {usernameStatus === 'available' && note('Available', green)}
        {usernameStatus === 'taken' && note('Already taken', red)}
        {usernameStatus === 'invalid' && note(usernameProblem(username) ?? '', red)}
        {usernameStatus === 'unknown' && note('Couldn’t check this name right now.')}
        {usernameStatus === 'idle' && note('Friends find you and tag you by it.')}
      </>
    ),
    displayName: (
      <>
        {question('Add a display name')}
        <TextInput
          ref={fieldRef}
          {...field}
          value={displayName}
          onChangeText={(v) => setField('displayName', v)}
          placeholder="Jane Smith"
          autoCapitalize="words"
          returnKeyType="next"
          accessibilityLabel="Display name, optional"
        />
        {note('Optional. It’s the name on your profile; leave it and your first name shows.')}
        {displayName.trim() ? null : <TextButton label="Skip" colour={text} onPress={handleNext} />}
      </>
    ),
    goals: (
      <>
        {question('What are your fitness goals?')}
        {note('Select all that apply.')}
        <View style={styles.goalsGrid}>
          {GOALS.map((g) => {
            const selected = fitnessGoals.includes(g);
            return (
              <ChoiceChip
                key={g}
                label={g}
                selected={selected}
                onChange={() => toggleGoal(g)}
                dark={dark}
                fg={text}
                bg={bg}
                fallback={
                  <Pressable
                    style={({ pressed }) => [
                      styles.goalPill,
                      selected
                        ? { backgroundColor: text }
                        : {
                            backgroundColor: 'transparent',
                            borderWidth: BORDER_WIDTH.w1_5,
                            borderColor: text,
                          },
                      pressed && styles.pressed,
                    ]}
                    onPress={() => toggleGoal(g)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                  >
                    <Text style={[styles.goalText, { color: selected ? bg : text }]}>{g}</Text>
                  </Pressable>
                }
              />
            );
          })}
        </View>
      </>
    ),
    // Owner, 2026-12-13: no rest days asked; explain that doing your Mahi holds you accountable.
    // The same rules as the welcome cards (60 hours; a miss sends the points back to 0).
    accountable: (
      <>
        {question('Have you done your Mahi today?')}
        <Text style={[styles.statement, { color: text }]}>
          Doing your Mahi holds you accountable.
        </Text>
        <View style={styles.rules}>
          {[
            'Post a workout and tag a friend.',
            'When a friend tags you, you have 60 hours to post yours.',
            'Post in time and earn a point. Miss it and your points go back to 0.',
          ].map((line) => (
            <Text key={line} style={[styles.rule, { color: muted }]}>
              {line}
            </Text>
          ))}
        </View>
      </>
    ),
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      // Android's back button goes back a screen, like the arrow.
      onRequestClose={handleBack}
    >
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: bg }]}>
        {/* Back (on the first screen: close, or Cancel for Apple and Google) */}
        <View style={styles.topBar}>
          <Pressable
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: iconSurface, borderColor: border },
              pressed && styles.pressed,
            ]}
            onPress={handleBack}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={atStart ? (social ? 'Cancel' : 'Close') : 'Back'}
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.backArrow, { color: text }]}>‹</Text>
          </Pressable>
        </View>

        <View style={styles.body}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            // The keyboard stays up: every screen but goals and the last is typed.
            keyboardDismissMode="none"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            {!ready ? null : typingInvite ? inviteScreen : screens[step]}
            {error !== '' && (
              <Text style={[styles.note, { color: red }]} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            {/* Sending or checking after the return key: there's no button to show it on. */}
            {loading && !hasButton ? <ActivityIndicator color={text} /> : null}
          </ScrollView>

          {/* Decoration only: taps go through it and screen readers skip it. */}
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.sticker,
              { backgroundColor: text, transform: stickerAt.getTranslateTransform() },
            ]}
          >
            <Text style={[styles.stickerText, { color: bg }]}>MAHI</Text>
          </Animated.View>
        </View>

        {/* Just above the keyboard: the agreement on the first screen, and the button where there is one */}
        {ready && (atStart || hasButton) ? (
          <SafeAreaView edges={keyboardOpen ? [] : ['bottom']} style={styles.footer}>
            {/* The agreement, on the first screen of every way in (email, Apple, Google). */}
            {atStart ? (
              <Text style={[styles.termsNote, { color: muted }]}>
                By continuing you agree to the{' '}
                <Text
                  style={[styles.termsLink, { color: text }]}
                  onPress={() => openSitePage('terms')}
                  accessibilityRole="link"
                >
                  Terms
                </Text>{' '}
                and{' '}
                <Text
                  style={[styles.termsLink, { color: text }]}
                  onPress={() => openSitePage('privacy')}
                  accessibilityRole="link"
                >
                  Privacy policy
                </Text>
                .
              </Text>
            ) : null}
            {hasButton ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navBtn,
                  { backgroundColor: text, opacity: loading ? ALPHA.a60 : 1 },
                  pressed && styles.pressedStrong,
                ]}
                onPress={handleNext}
                disabled={loading}
                accessibilityRole="button"
                accessibilityState={{ disabled: loading, busy: loading }}
              >
                {loading ? (
                  <ActivityIndicator color={bg} />
                ) : (
                  <Text style={[styles.navBtnText, { color: bg }]}>{buttonLabel}</Text>
                )}
              </Pressable>
            ) : null}
          </SafeAreaView>
        ) : null}
        <KeyboardInset />
      </SafeAreaView>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { paddingHorizontal: SPACE.s20, paddingTop: SPACE.s8 },
  iconButton: {
    width: SIZE.z44,
    height: SIZE.z44,
    borderRadius: RADIUS.r22,
    borderWidth: BORDER_WIDTH.w1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backArrow: { ...GLYPH.icon },

  body: { flex: 1 },
  content: {
    paddingHorizontal: SPACE.s24,
    paddingTop: SPACE.s40,
    paddingBottom: SPACE.s24,
    gap: SPACE.s16,
  },
  // Like Bump's: the question small and centred, the answer huge and centred.
  question: { ...TYPOGRAPHY.h3, textAlign: 'center' },
  field: { ...STEP_FIELD_TEXT, textAlign: 'center', paddingVertical: SPACE.s4 },
  note: { ...TYPOGRAPHY.small, textAlign: 'center' },
  textButton: { alignSelf: 'center' },
  textButtonLabel: { ...TYPOGRAPHY.bodyStrong, textAlign: 'center' },
  hiddenField: {
    ...FIELD_TEXT,
    position: 'absolute',
    width: SIZE.z1,
    height: SIZE.z1,
    opacity: ALPHA.a01,
  },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.s8 },
  pill: {
    borderWidth: BORDER_WIDTH.w1_5,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s14,
    paddingVertical: SPACE.s8,
  },
  pillText: { ...TYPOGRAPHY.labelStrong },

  strengthRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.s6 },
  strengthSegment: { flex: 1, height: SIZE.z4, borderRadius: RADIUS.r2 },
  strengthLabel: { ...TYPOGRAPHY.captionMedium, marginLeft: SPACE.s4 },

  inviteCard: {
    borderRadius: RADIUS.r14,
    paddingHorizontal: SPACE.s16,
    paddingVertical: SPACE.s14,
    gap: SPACE.s4,
  },
  inviteWho: { ...TYPOGRAPHY.bodyStrong },
  inviteWhat: { ...TYPOGRAPHY.small },

  goalsGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.s10 },
  goalPill: { borderRadius: RADIUS.r50, paddingHorizontal: SPACE.s18, paddingVertical: SPACE.s12 },
  goalText: { ...TYPOGRAPHY.filterLabel },

  statement: { ...TYPOGRAPHY.display, textAlign: 'center' },
  rules: { gap: SPACE.s12, marginTop: SPACE.s8 },
  rule: { ...TYPOGRAPHY.bodyLarge, textAlign: 'center' },

  // The MAHI sticker: drifts between spots near the question (SIGN_UP_STICKER).
  sticker: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: RADIUS.r8,
    paddingHorizontal: SPACE.s10,
    paddingVertical: SPACE.s4,
  },
  stickerText: { ...LETTERING.wordmarkSticker },

  footer: {
    paddingHorizontal: SPACE.s24,
    paddingTop: SPACE.s8,
    paddingBottom: SPACE.s16,
    gap: SPACE.s12,
  },
  termsNote: { ...TYPOGRAPHY.caption, textAlign: 'center' },
  termsLink: { ...TYPOGRAPHY.captionStrong },
  navBtn: {
    minHeight: SIZE.z56,
    borderRadius: RADIUS.r50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnText: { ...TYPOGRAPHY.authButton },

  // Pressed feedback, matching the old TouchableOpacity activeOpacity values.
  pressed: { opacity: ALPHA.a70 },
  pressedStrong: { opacity: ALPHA.a80 },
});
