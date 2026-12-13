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
  type KeyboardTypeOptions,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated, { useReducedMotion } from 'react-native-reanimated';
import { supabase } from '@/lib/supabase';
import { verifyOTP, clearOTP, reusableSentAt, OTP_LENGTH } from '@/lib/otp';
import { sanitiseOtp } from '@/lib/otpCode';
import { signInWithToken } from '@/api/auth';
import { completeSignup, logInWithCode, refusalOf, sendCode as sendCodeFor } from '@/lib/signUpAuth';
import OtpCodeInput from '@/components/OtpCodeInput';
import KeyboardInset, { useKeyboardOpen } from '@/components/KeyboardInset';
import {
  CodeQuestion,
  HoldTight,
  ResendLink,
  TextButton,
  TickTile,
  stepText,
  useCodeClock,
} from '@/components/SignInPieces';
import { useFeedStore, useInviteStore, useSignUpStore, useTagStore, useUserStore } from '@/store';
import { getProfile } from '@/api';
import { invitePreviewLine, typedInvite } from '@/lib/inviteLink';
import { appleName } from '@/lib/appleSignIn';
import { useAuthStore } from '@/store/authStore';
import { authErrorText, displayNameProblem, MIN_AGE, usernameProblem } from '@/lib/account';
import {
  ageProblem,
  isFullAge,
  signUpSteps,
  stepAfter,
  stepBefore,
  stepKeyboard,
  typedAge,
  ukLocal,
  ukNumber,
  type SignUpStep,
} from '@/lib/signUpSteps';
import { endOnboarding, trackOnboarding } from '@/lib/onboardingTracker';
import { clearSignUp, loadSignUp, resumeAt, saveSignUp } from '@/lib/signUpResume';
import { markSetupOwed, signInOwingSetup } from '@/lib/setupSteps';
import { stepEntering, stepExiting } from '@/onboarding/motion';
import { sitePageUrl } from '@/lib/mahiLinks';
import { reportAuthError } from '@/lib/authReport';
import { Sentry, reportError } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';
import { GLYPH, LETTERING, TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BORDER_WIDTH,
  OFFSET,
  RADIUS,
  SIGN_UP_STICKER,
  SIGN_UP_TILES,
  SIZE,
  SPACE,
  SPRING,
  withAlpha,
} from '@/constants/tokens';
import { themeColors, useAppTheme } from '@/hooks/useAppTheme';
import { useHoldUpdateWhile } from '@/lib/updateHold';
import { ChoiceChip } from '@/components/NativeChoice';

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

/** The phone's keyboard for each typing screen (signUpSteps.stepKeyboard). */
const KEYBOARD_TYPE: Record<'letters' | 'number' | 'phone' | 'email', KeyboardTypeOptions> = {
  letters: 'default',
  number: 'number-pad',
  phone: 'phone-pad',
  email: 'email-address',
};

// ─── Props ───────────────────────────────────────────────────────────────────
interface Props {
  visible: boolean;
  onDismiss: () => void;
  onAuthComplete: () => void;
  /**
   * Set for a signed-in account with no profile (a new Apple or Google account, or an email
   * account whose sign-up was cut off): sign-up skips the email and the code, and its last screen
   * saves the profile for this account. Closing it signs out (the caller does that in onDismiss).
   */
  socialUserId?: string;
  /** Apple or Google when one made that account (null for email), for the sign-up count. */
  socialProvider?: 'apple' | 'google' | null;
  /** The email already has an account: close sign-up and open log-in. */
  onLogInInstead?: () => void;
}

/** "Hold tight…" is on screen: whether the code has gone, and whether the picture has left. */
type Holding = { sent: boolean; heroGone: boolean };

// ─── Component ───────────────────────────────────────────────────────────────
/**
 * Sign-up, one question per full screen, like Bump's (owner, 2026-12-13): a small question, the
 * answer huge and centred with no box, its field selected as the screen opens so the keyboard is
 * up, the keyboard's type changing with the screen. Each question leaves upward as the next rises
 * in (onboarding/motion.ts). The order is src/lib/signUpSteps.ts: name, username, display name,
 * age, phone number, goals, email, then the emailed code. No password (owner, 2026-12-13).
 *
 * The return key moves on; the age moves on by itself after two digits; only the number and goals
 * screens have a button. After the email: "Hold tight…" while the code is emailed, then the code
 * screen, whose typed or filled-in digits drop in as Mahi-blue tiles. The right code makes the
 * account (complete-signup, then its one-time token for the session), a tick pops, the profile is
 * saved and the setup screens are owed (setupSteps.ts). A MAHI sticker drifts between screens.
 * The lock-screen tracker follows each screen (onboardingTracker.ts).
 */
export default function CreateAccountSheet({
  visible,
  onDismiss,
  onAuthComplete,
  socialUserId,
  socialProvider,
  onLogInInstead,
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
  // The keyboard covers the home-indicator strip: the button keeps that inset only while it's closed.
  const keyboardOpen = useKeyboardOpen();

  // ── UI state (local) ───────────────────────────────────────────────────────
  const [step, setStep] = useState<SignUpStep>(firstStep);
  // The screen for typing an invite code, opened from the first screen (not one of the steps).
  const [typingInvite, setTypingInvite] = useState(false);
  const atStart = step === firstStep && !typingInvite;
  // An invite the app was opened with, or one typed in. Claimed after sign-up.
  const invitePreview = useInviteStore((s) => s.preview);
  const pendingInvite = useInviteStore((s) => s.pendingToken);
  const inviteChecked = useInviteStore((s) => s.previewChecked);
  // The invite the card on the first screen has said: who sent it and that you'll follow each
  // other. Creating the account with it shown is the yes to it, so it's claimed once the profile is
  // saved. Any other invite is asked about after sign-up (InviteConfirmSheet).
  const inviteOnCard = invitePreview?.open && atStart ? pendingInvite : null;
  const shownInvite = useRef<string | null>(null);
  useEffect(() => {
    if (inviteOnCard) shownInvite.current = inviteOnCard;
  }, [inviteOnCard]);
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // The code, in one field; the tiles are drawn from it
  const [otp, setOtp] = useState('');
  // The code verify-otp passed, and when: complete-signup checks it again as it makes the account.
  const [enteredCode, setEnteredCode] = useState('');
  const [codeAt, setCodeAt] = useState<number | null>(null);
  // "Hold tight…" while the code is emailed, and the tick on the right code.
  const [holding, setHolding] = useState<Holding | null>(null);
  const [ticking, setTicking] = useState(false);
  // The account was made but couldn't be signed in (complete-signup's "log_in_needed", or the
  // token refused): the code screen now takes a log-in code, then the profile is saved.
  const [logInNeeded, setLogInNeeded] = useState(false);
  // complete-signup said the email already has an account: offer log-in instead.
  const [emailTaken, setEmailTaken] = useState(false);
  // The request the code on the code screen was sent for; null until one is sent.
  const [requestId, setRequestId] = useState<string | null>(null);
  const tickGone = useRef<(() => void) | null>(null);
  // A sign-up left half-way reopens where it was (signUpResume.ts). Nothing shows until it's been
  // looked for, so the first screen never swaps for the saved one.
  const [ready, setReady] = useState(false);
  const lookedFor = useRef(false);
  // The account is made: nothing more is saved.
  const finished = useRef(false);
  // The field of the screen on show (the first one on the name screen).
  const fieldRef = useRef<TextInputInstance>(null);
  const lastNameRef = useRef<TextInputInstance>(null);

  // Code screen: when the code went (the countdown to a new one runs from it)
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);
  const clock = useCodeClock(step === 'code' ? codeSentAt : null);

  // Username screen — availability
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'unknown' | 'invalid'
  >('idle');
  const usernameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Return was pressed while the name was still being checked: move on once it's free.
  const nextWhenChecked = useRef(false);

  // ── Zustand form state ─────────────────────────────────────────────────────
  const {
    firstName,
    lastName,
    username,
    displayName,
    age,
    contactNumber,
    fitnessGoals,
    email,
    setField,
    toggleGoal,
    reset: resetForm,
  } = useSignUpStore();

  // Apple or Google account: pre-fill the name it gave (kept in the form at sign-in, and on the
  // account in case the app was closed since). Never overwrites what was typed.
  const socialMeta = useAuthStore((st) => (social ? st.user?.user_metadata : undefined));
  // An email account with no profile: its own half-finished sign-up (matched by email) fills the
  // profile screens.
  const accountEmail = useAuthStore((st) => (social ? (st.user?.email ?? null) : null));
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
  // still works (or with a checked code the account can still be made with); otherwise the email
  // screen, where Next sends a new code.
  useEffect(() => {
    if (!visible || lookedFor.current) return;
    lookedFor.current = true;
    let live = true;
    void (async () => {
      try {
        const saved = await loadSignUp();
        const sentAt =
          saved && !social ? await reusableSentAt(saved.form.email, Date.now(), 'signup') : null;
        if (!live) return;
        const at = saved
          ? resumeAt(saved, socialUserId ?? null, Date.now(), sentAt, accountEmail)
          : null;
        if (saved && at) {
          useSignUpStore.setState({ ...saved.form });
          setRequestId(saved.requestId ?? null);
          if (at.keepCode) {
            setEnteredCode(saved.code);
            setOtp(saved.code);
            setCodeAt(saved.codeAt);
          }
          if (at.step === 'code') setCodeSentAt(sentAt);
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
  }, [visible, social, socialUserId, accountEmail]);

  // ── Saved at each screen, and as Mahi goes to the background ──────────────
  const saveNow = useCallback(
    (at: SignUpStep, code: string, checkedAt: number | null, request: string | null) => {
      const f = useSignUpStore.getState();
      return saveSignUp({
        step: at,
        social,
        userId: socialUserId ?? null,
        savedAt: Date.now(),
        form: {
          firstName: f.firstName,
          lastName: f.lastName,
          username: f.username,
          displayName: f.displayName,
          age: f.age,
          contactNumber: f.contactNumber,
          fitnessGoals: f.fitnessGoals,
          email: f.email,
        },
        code,
        codeAt: checkedAt,
        requestId: request,
      });
    },
    [social, socialUserId]
  );
  useEffect(() => {
    if (!visible || !ready) return;
    const save = () => {
      if (finished.current) return;
      void saveNow(step, enteredCode, codeAt, requestId);
    };
    save();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') save();
    });
    return () => sub.remove();
  }, [visible, ready, step, saveNow, enteredCode, codeAt, requestId]);

  // ── Each screen opens with its field selected, so the keyboard is ready ────
  // (autoFocus on each field does the same as it appears; this also covers coming back to a
  // screen). Goals, "Hold tight…" and the tick have no field: the keyboard goes away there.
  const noField = holding != null || ticking || (stepKeyboard(step) === 'none' && !typingInvite);
  useEffect(() => {
    if (!visible || !ready) return;
    if (noField) Keyboard.dismiss();
    else fieldRef.current?.focus();
  }, [visible, ready, step, typingInvite, noField]);

  // ── The lock-screen tracker follows each screen ───────────────────────────
  useEffect(() => {
    if (visible && ready) trackOnboarding(step, social);
  }, [visible, ready, step, social]);

  // ── "Hold tight…" gives way to the code once the email has gone and the picture has left ──
  const holdRef = useRef<Holding | null>(null);
  const setHold = (next: Holding | null) => {
    holdRef.current = next;
    setHolding(next);
  };
  const holdPartDone = (part: keyof Holding) => {
    const was = holdRef.current;
    if (!was) return;
    const now = { ...was, [part]: true };
    if (now.sent && now.heroGone) {
      setHold(null);
      setStep('code');
    } else {
      setHold(now);
    }
  };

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
          setStep((s) => (s === 'username' ? (stepAfter(steps, s) ?? s) : s));
        }
      }
    }, 500);
  }, [username, steps]);

  // ── Reset everything on close ──────────────────────────────────────────────
  const handleDismiss = useCallback(() => {
    setStep(firstStep);
    setTypingInvite(false);
    setError('');
    setLoading(false);
    setOtp('');
    setEnteredCode('');
    setCodeAt(null);
    holdRef.current = null;
    setHolding(null);
    setTicking(false);
    setLogInNeeded(false);
    setUsernameStatus('idle');
    nextWhenChecked.current = false;
    setEmailTaken(false);
    setRequestId(null);
    // Closed: nothing is kept to reopen, and the lock-screen tracker ends. (An Apple or Google
    // sign-up stays on its first screen while the sign-out finishes, never a blank one.)
    if (!social) setReady(false);
    void clearSignUp();
    endOnboarding();
    // The sent-code record is kept, so reopening with the same email goes back to that code.
    resetForm();
    onDismiss();
  }, [onDismiss, resetForm, firstStep, social]);

  // What's wrong with the username, or null (checked on its screen and again at the end).
  const usernameStepProblem = (): string | null => {
    if (!username.trim()) return 'Username is required.';
    const problem = usernameProblem(username);
    if (problem) return problem;
    return usernameStatus === 'taken' ? 'That username is already taken.' : null;
  };

  // Everything the account needs, checked once more before it is made.
  const answersProblem = (): string | null =>
    (!firstName.trim() || !lastName.trim() ? 'First and last name are required.' : null) ??
    usernameStepProblem() ??
    displayNameProblem(displayName) ??
    ageProblem(age) ??
    (fitnessGoals.length === 0 ? 'Select at least one fitness goal.' : null);

  // The setup screens couldn't be marked as owed: sign-up still finishes, without them.
  const reportMarkFailed = (e: unknown) =>
    reportError(e, { flow: 'signup', action: 'markSetupOwed', level: 'warning' });

  // ── The account is in and has its profile: sign-up is done ───────────────
  const done = async (profile: Awaited<ReturnType<typeof getProfile>>['data']) => {
    if (profile) {
      useUserStore.getState().setProfile(profile);
      useFeedStore.getState().sync(true);
      useTagStore.getState().syncOpenTags();
    }
    // Track completed sign-up. `joined_via` splits the two paths (Maximus, 2026-10-07): an invite
    // from a mate, or downloaded alone.
    const joinedVia = useInviteStore.getState().pendingToken ? 'invite' : 'self';
    posthog.capture('signup_completed', {
      joined_via: joinedVia,
      method: socialProvider ?? 'email',
      $set_once: { joined_via: joinedVia },
    });
    Sentry.addBreadcrumb({ category: 'signup', message: 'Account created', level: 'info' });
    // Nothing is kept to reopen, and the next sign-up on this phone starts empty.
    finished.current = true;
    await clearSignUp();
    resetForm();
    if (!social) await clearOTP();
    // onAuthStateChange in App.tsx moves the app on; onAuthComplete plays the exit.
    onAuthComplete();
  };

  // ── Saving the profile: a signed-in account that has none ─────────────────
  const saveProfile = async (userId: string) => {
    // The setup screens after sign-up are owed to this account, marked before its profile exists
    // (the app waits for the profile before moving on).
    await markSetupOwed(userId).catch(reportMarkFailed);

    // The invite the card showed is said yes to before the profile exists, so the claim (which
    // waits for the profile) goes ahead as soon as it's saved.
    if (shownInvite.current) useInviteStore.getState().confirm(shownInvite.current);

    // auth.uid() is set via RLS.
    const { error: profileError } = await supabase.from('profiles').insert({
      id: userId,
      username: username.trim().toLowerCase(),
      display_name: displayName.trim() || null,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      contact_number: ukNumber(contactNumber),
      fitness_goals: fitnessGoals.length > 0 ? fitnessGoals : null,
    });
    if (profileError)
      throw new Error('Profile save failed: ' + profileError.message, { cause: profileError });

    // Signing in already started loading the profile, before it existed. Load it again now it's
    // saved, so the camera and the invite claim (which waits for it) can go ahead.
    const { data: savedProfile, error: reloadError } = await getProfile(userId);
    if (reloadError) reportError(reloadError, { flow: 'signup', action: 'reloadProfile' });
    await done(reloadError ? null : savedProfile);
  };

  // ── An email account just signed in: the server made its profile with it ──
  // Loaded here so the camera and the invite claim can go ahead. Missing (cut off, or an older
  // server): this throws, and App shows the profile screens, filled from the saved sign-up.
  const openAccount = async (userId: string) => {
    if (shownInvite.current) useInviteStore.getState().confirm(shownInvite.current);
    const { data, error: loadError } = await getProfile(userId);
    if (loadError || !data) throw loadError ?? new Error('No profile after sign-up');
    await done(data);
  };

  // ── Moving between screens ─────────────────────────────────────────────────
  const forward = () => {
    const next = stepAfter(steps, step);
    setError('');
    if (next) setStep(next);
    // An Apple or Google account's last screen saves the profile.
    else if (social) void finishSocial();
  };

  // Back one screen; on the first, close (an Apple or Google account signs out there).
  const handleBack = () => {
    if (loading || holding || ticking) return;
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

  // Email → "Hold tight…" → code: send the code
  const sendCode = async () => {
    if (!email.trim()) {
      setError('Email is required.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      // Back then Next (or closing and reopening) with the same email: the code already sent
      // still works, so go back to it. Asking again inside a minute is refused by the server
      // and would leave the user stuck here; after that it would cancel the code they have.
      const sentAt = await reusableSentAt(email, Date.now(), 'signup');
      if (sentAt != null && requestId != null) {
        posthog.capture('signup_otp_reused');
        setCodeSentAt(sentAt);
        setStep('code');
        return;
      }
      setHold({ sent: false, heroGone: false });
      const sent = await sendCodeFor(email.trim(), 'signup');
      setRequestId(sent.requestId);
      setEmailTaken(false);
      Sentry.addBreadcrumb({ category: 'signup', message: 'OTP sent', level: 'info' });
      posthog.capture('signup_otp_sent');
      setCodeSentAt(Date.now());
      setOtp('');
      setEnteredCode('');
      setCodeAt(null);
      holdPartDone('sent');
    } catch (e: any) {
      setHold(null);
      reportAuthError(e, 'signup', 'send_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // The tick pops; resolves once it has left (or after its time, should the motion not report).
  const showTick = (): Promise<void> =>
    new Promise((resolve) => {
      const fallback = setTimeout(
        () => resolve(),
        SIGN_UP_TILES.tickHoldMs + SIGN_UP_TILES.leaveMs + SIGN_UP_TILES.leaveMs
      );
      tickGone.current = () => {
        clearTimeout(fallback);
        resolve();
      };
      setTicking(true);
    });

  // The account is made but not signed in: a log-in code is emailed and the code screen takes it.
  // Only ever before sign-in has succeeded (never after: then App shows the profile screens).
  const startLogIn = async () => {
    finished.current = true; // the account exists: reopening must not try to make it again
    // The typed answers stay saved (no code) until the profile exists.
    void saveNow('name', '', null, null);
    setLogInNeeded(true);
    setEnteredCode('');
    setCodeAt(null);
    setOtp('');
    try {
      const sent = await sendCodeFor(email.trim(), 'login');
      setRequestId(sent.requestId);
      setCodeSentAt(Date.now());
      fieldRef.current?.focus();
    } catch (e: any) {
      reportAuthError(e, 'signup', 'send_login_code');
      setError(authErrorText(e?.message, 'send-code'));
    }
  };

  // Signs the new account in with its one-time token, then opens it. App keeps the profile screens
  // away meanwhile (the sign-up store's `saving`). A failure after sign-in is never retried here:
  // App shows the profile screens, filled from the saved sign-up. Throws only when the sign-in
  // itself failed.
  const signInAndOpen = async (tokenHash: string): Promise<void> => {
    let signedIn = false;
    try {
      const { userId } = await signInOwingSetup(
        () => signInWithToken(tokenHash),
        reportMarkFailed
      );
      signedIn = true;
      await openAccount(userId);
    } catch (e) {
      if (!signedIn) throw e;
      reportError(e, { flow: 'signup', action: 'openAccount' });
    }
  };

  // A checked code makes the account (and its profile, on the server): complete-signup answers
  // with a one-time token, traded for the session. A failure before the account exists stays on
  // the code screen with Try again (the checked code still counts for 30 minutes); once it exists
  // but couldn't sign in, the person logs in with a new code instead.
  const finishSignUp = async (code: string) => {
    const problem = answersProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setLoading(true);
    setEmailTaken(false);
    const tickLeft = showTick();
    let made = false;
    useSignUpStore.getState().setSaving(true);
    try {
      const { tokenHash } = await completeSignup({
        email: email.trim().toLowerCase(),
        code,
        requestId: requestId ?? '',
        age: Number(age),
        termsAccepted: true,
        profile: {
          username: username.trim().toLowerCase(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
        },
      });
      made = true;
      // The account exists: the code has done its job; the answers stay until the profile does.
      finished.current = true;
      await saveNow('name', '', null, null);
      await tickLeft;
      await signInAndOpen(tokenHash);
    } catch (e: any) {
      setTicking(false);
      reportAuthError(e, 'signup', 'create_account');
      const refusal = refusalOf(e);
      if (made || refusal === 'log_in_needed') void startLogIn();
      else if (refusal === 'email_exists') setEmailTaken(true);
      else if (refusal === 'username_taken') {
        setEnteredCode('');
        setCodeAt(null);
        setUsernameStatus('taken');
        setStep('username');
        setError('That username is already taken.');
      } else {
        setError(authErrorText(e?.message, 'create'));
      }
    } finally {
      useSignUpStore.getState().setSaving(false);
      setLoading(false);
    }
  };

  // The log-in code, after an account made but not signed in: login-with-code's token becomes the
  // session, then the account opens.
  const logInNow = async (code: string) => {
    if (loading) return;
    setError('');
    setLoading(true);
    let token: string;
    try {
      ({ tokenHash: token } = await logInWithCode({
        email: email.trim(),
        code,
        requestId: requestId ?? '',
      }));
    } catch (e: any) {
      reportAuthError(e, 'signup', 'login_with_code');
      setError(authErrorText(e?.message, 'check-code'));
      setOtp('');
      setLoading(false);
      fieldRef.current?.focus();
      return;
    }
    useSignUpStore.getState().setSaving(true);
    try {
      await showTick();
      await signInAndOpen(token);
    } catch (e: any) {
      setTicking(false);
      setOtp('');
      reportAuthError(e, 'signup', 'login_after_signup');
      setError(authErrorText(e?.message, 'login'));
    } finally {
      useSignUpStore.getState().setSaving(false);
      setLoading(false);
    }
  };

  // The whole code is in: the server checks it (verify-otp), then the account is made with it.
  const checkCode = async (code: string) => {
    if (loading) return;
    // Anything wrong with the answers is said before the code is used up.
    const problem = answersProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setLoading(true);
    try {
      await verifyOTP(email, code);
      await clearOTP(); // spent on the server: going back to the email must send a fresh one
      setEnteredCode(code);
      setCodeAt(Date.now());
      Sentry.addBreadcrumb({ category: 'signup', message: 'OTP verified', level: 'info' });
      posthog.capture('signup_otp_verified');
    } catch (e: any) {
      posthog.capture('signup_otp_rejected');
      reportAuthError(e, 'signup', 'verify_otp');
      setError(authErrorText(e?.message, 'check-code'));
      setOtp('');
      setLoading(false);
      fieldRef.current?.focus();
      return;
    }
    await finishSignUp(code);
  };

  // Typed, pasted or filled in from Mail: once the whole code is in, check it.
  const handleOtpChange = (raw: string) => {
    const code = sanitiseOtp(raw, OTP_LENGTH);
    setOtp(code);
    setError('');
    if (enteredCode) {
      setEnteredCode('');
      setCodeAt(null);
    }
    if (code.length === OTP_LENGTH) void (logInNeeded ? logInNow(code) : checkCode(code));
  };

  // A new code, once the countdown allows
  const handleResend = async () => {
    if (loading || clock.resendInMs > 0) return;
    setError('');
    setLoading(true);
    try {
      const sent = await sendCodeFor(email.trim(), logInNeeded ? 'login' : 'signup');
      setRequestId(sent.requestId);
      setOtp('');
      setEnteredCode('');
      setCodeAt(null);
      setCodeSentAt(Date.now());
      fieldRef.current?.focus();
    } catch (e: any) {
      reportAuthError(e, 'signup', 'resend_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // An Apple or Google account: the last screen saves the profile (the account exists already).
  const finishSocial = async () => {
    if (!socialUserId || loading) return;
    const problem = answersProblem();
    if (problem) {
      setError(problem);
      return;
    }
    // Still checking: the username screen's note says so; wait for it.
    if (usernameStatus === 'checking') return;
    setError('');
    setLoading(true);
    try {
      await saveProfile(socialUserId);
    } catch (e: any) {
      reportAuthError(e, 'signup', 'create_account');
      setError(authErrorText(e?.message, 'create'));
    } finally {
      setLoading(false);
    }
  };

  // The return key, or the button under the screen: check this screen's answer, then move on.
  const handleNext = () => {
    if (loading || holding || ticking) return;
    if (typingInvite) {
      setTypingInvite(false);
      return;
    }
    setError('');
    switch (step) {
      case 'name':
        if (!firstName.trim() || !lastName.trim()) {
          return setError('First and last name are required.');
        }
        return forward();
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
      case 'age': {
        // 13 or older; complete-signup checks it again.
        const problem = ageProblem(age);
        if (problem) return setError(problem);
        return forward();
      }
      case 'goals':
        if (fitnessGoals.length === 0) return setError('Select at least one fitness goal.');
        return forward();
      case 'email':
        return void sendCode();
      case 'code':
        if (logInNeeded) {
          if (otp.length === OTP_LENGTH) return void logInNow(otp);
          return setError(`Enter the ${OTP_LENGTH}-digit code.`);
        }
        if (enteredCode) return void finishSignUp(enteredCode);
        if (otp.length === OTP_LENGTH) return void checkCode(otp);
        return setError(`Enter the ${OTP_LENGTH}-digit code.`);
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

  // ── Derived values ────────────────────────────────────────────────────────
  const atIndex = email.indexOf('@');
  const showPills = atIndex !== -1 && email.slice(atIndex + 1).length <= 1;
  const localPart = atIndex !== -1 ? email.slice(0, atIndex + 1) : email + '@';

  // The age is typed on the number pad; two digits move on by themselves (no return key there).
  const setAgeTyped = (typed: string) => {
    const digits = typedAge(typed);
    setField('age', digits);
    setError('');
    if (!isFullAge(digits)) return;
    const problem = ageProblem(digits);
    if (problem) setError(problem);
    else forward();
  };

  // Only these screens have a button: the number pad has no return key, and goals has no field.
  // The age gets one too once it's whole (come back to, or reopened): typing moves on only as the
  // second digit goes in. Everywhere else the keyboard's return key moves on.
  const lastStep = stepAfter(steps, step) == null;
  const hasButton =
    !typingInvite &&
    holding == null &&
    !ticking &&
    (step === 'number' || step === 'goals' || (step === 'age' && isFullAge(age)));
  const buttonLabel = lastStep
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
    <Text style={[stepText.question, { color: text }]} accessibilityRole="header">
      {title}
    </Text>
  );
  // A short line under the answer.
  const note = (line: string, colour: string = muted) => (
    <Text style={[stepText.note, { color: colour }]}>{line}</Text>
  );

  // A screen's field: huge centred text on the page, no box, selected as the screen opens, with
  // the screen's own keyboard.
  const keyboardFor = (s: SignUpStep): KeyboardTypeOptions => {
    const kind = stepKeyboard(s);
    return kind === 'none' || kind === 'code' ? 'default' : KEYBOARD_TYPE[kind];
  };
  const field = {
    style: [stepText.field, { color: text }],
    placeholderTextColor: muted,
    selectionColor: COLORS.accent,
    keyboardAppearance: dark ? ('dark' as const) : ('light' as const),
    keyboardType: keyboardFor(step),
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

  // The agreement: under the email, the last thing typed before the account is made (Apple and
  // Google: on their first screen).
  const terms = (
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
  );

  // ── The screens ────────────────────────────────────────────────────────────
  const inviteScreen = (
    <>
      {question('Got an invite?')}
      <TextInput
        ref={fieldRef}
        {...field}
        keyboardType="default"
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

  const holdScreen = (
    <>
      {question('Hold tight, we’re just checking it’s you…')}
      {holding && !holding.heroGone ? (
        <HoldTight onGone={() => holdPartDone('heroGone')} />
      ) : (
        <ActivityIndicator color={text} />
      )}
    </>
  );

  const tickScreen = <TickTile onGone={() => tickGone.current?.()} />;

  const screens: Record<SignUpStep, React.ReactNode> = {
    name: (
      <>
        {/* The first screen says the invite the app was opened with. */}
        {inviteCard}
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
          returnKeyType="done"
          accessibilityLabel="Last name"
        />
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
        {social ? terms : null}
      </>
    ),
    username: (
      <>
        {question('Pick your username')}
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
          // The @handle is not the login, so keep iOS from offering saved accounts here.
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
    age: (
      <>
        {question('How old are you?')}
        <TextInput
          ref={fieldRef}
          {...field}
          value={age}
          onChangeText={setAgeTyped}
          placeholder="21"
          maxLength={2}
          accessibilityLabel="Your age"
        />
        {/* Why it's asked: 13 or older (store review for 1.0.0). Nothing in the app shows it. */}
        {note(`You need to be ${MIN_AGE} or older. We never show it on your profile.`)}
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
          textContentType="telephoneNumber"
          autoComplete="tel"
          accessibilityLabel="Phone number, optional"
        />
        {note('Optional. We use it to keep Mahi safe and never show it on your profile.')}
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
    email: (
      <>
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
          // The phone offers your own addresses above the keyboard.
          textContentType="emailAddress"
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
        {terms}
      </>
    ),
    code: (
      <>
        <CodeQuestion email={email.trim()} colour={text} />
        {logInNeeded ? note('Your account is made. This new code logs you in.') : null}
        {emailTaken ? (
          <>
            {note('This email already has an account.')}
            <TextButton
              label="Log in instead"
              colour={text}
              onPress={() => {
                handleDismiss();
                onLogInInstead?.();
              }}
            />
          </>
        ) : null}
        <OtpCodeInput
          ref={fieldRef}
          value={otp}
          onChange={handleOtpChange}
          length={OTP_LENGTH}
          textColor={text}
          autoFocus
        />
        {/* A checked code the account wasn't made with yet (no connection, say): finish with it. */}
        {enteredCode && !loading ? (
          <TextButton
            label="Try again"
            colour={text}
            onPress={() => void finishSignUp(enteredCode)}
          />
        ) : (
          <ResendLink
            resendInMs={clock.resendInMs}
            expired={codeSentAt != null && clock.secondsLeft === 0}
            colour={text}
            muted={muted}
            onPress={() => void handleResend()}
          />
        )}
      </>
    ),
  };

  const screenKey = holding ? 'hold' : ticking ? 'tick' : typingInvite ? 'invite' : step;
  const screen = holding
    ? holdScreen
    : ticking
      ? tickScreen
      : typingInvite
        ? inviteScreen
        : screens[step];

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
            disabled={loading || holding != null || ticking}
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
            // The keyboard stays up: every screen but goals is typed.
            keyboardDismissMode="none"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            {/* Each question leaves upward as the next rises in. */}
            {ready ? (
              <Reanimated.View
                key={screenKey}
                entering={stepEntering}
                exiting={stepExiting}
                style={styles.screen}
              >
                {screen}
              </Reanimated.View>
            ) : null}
            {error !== '' && (
              <Text style={[stepText.note, { color: red }]} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            {/* Sending or checking after the return key: there's no button to show it on. */}
            {loading && !hasButton && !holding && !ticking ? (
              <ActivityIndicator color={text} />
            ) : null}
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

        {/* Just above the keyboard: the button where there is one */}
        {ready && hasButton ? (
          <SafeAreaView edges={keyboardOpen ? [] : ['bottom']} style={styles.footer}>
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
  screen: { gap: SPACE.s16 },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.s8 },
  pill: {
    borderWidth: BORDER_WIDTH.w1_5,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s14,
    paddingVertical: SPACE.s8,
  },
  pillText: { ...TYPOGRAPHY.labelStrong },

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
