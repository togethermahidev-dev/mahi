import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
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
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  optionalStep,
  signUpSteps,
  stepAfter,
  stepBefore,
  typedDob,
  type SignUpStep,
} from '@/lib/signUpSteps';
import { sitePageUrl } from '@/lib/mahiLinks';
import { reportAuthError } from '@/lib/authReport';
import { Sentry, reportError } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';
import { env } from '@/lib/env';
import { FIELD_TEXT, GLYPH, STEP_FIELD_TEXT, TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BORDER_WIDTH,
  OFFSET,
  RADIUS,
  SIZE,
  SPACE,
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
 * Sign-up, one question per full screen (owner, 2026-12-13: "full screen step views where the
 * field is not boxes and also auto selected for them to type"). Each screen's field is big text
 * on the page, selected as the screen opens so the keyboard is already up; the button sits just
 * above the keyboard. The order is src/lib/signUpSteps.ts.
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

  // ── Each screen opens with its field selected, so the keyboard is ready ────
  // (autoFocus on each field does the same as it appears; this also covers coming back to a
  // screen). The goals screen has no field: the keyboard goes away there.
  useEffect(() => {
    if (!visible) return;
    if ((step === 'goals' || step === 'accountable') && !typingInvite) Keyboard.dismiss();
    else fieldRef.current?.focus();
  }, [visible, step, typingInvite]);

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
      if (error) {
        reportError(error, { flow: 'signup', action: 'checkUsername', level: 'warning' });
        setUsernameStatus('unknown');
        return;
      }
      setUsernameStatus(data ? 'available' : 'taken');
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
    setUsernameStatus('idle');
    setEmailExists(false);
    // The sent-code record is kept, so reopening with the same email goes back to that code.
    resetForm();
    onDismiss();
  }, [onDismiss, resetForm, firstStep]);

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
      Sentry.addBreadcrumb({ category: 'signup', message: 'OTP verified', level: 'info' });
      posthog.capture('signup_otp_verified');
      setStep('name');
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
        // Still checking: the note under the field already says so (not an error).
        if (usernameStatus === 'checking') return;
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
        contact_number: contactNumber.trim() || null,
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
      // cleared.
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

  // The date of birth is typed on the number pad and shown as DD / MM / YYYY.
  const dob = dobDigits({ dd: dobDD, mm: dobMM, yyyy: dobYYYY });
  const setDob = (typed: string) => {
    const parts = dobFromDigits(typedDob(typed));
    setField('dobDD', parts.dd);
    setField('dobMM', parts.mm);
    setField('dobYYYY', parts.yyyy);
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const stepIndex = steps.indexOf(step);
  // An optional screen left empty: its button says Skip.
  const leftEmpty =
    (step === 'number' && !contactNumber.trim()) || (step === 'displayName' && !displayName.trim());
  const nextLabel = typingInvite
    ? 'Done'
    : step === 'accountable'
      ? 'Create account'
      : optionalStep(step) && leftEmpty
        ? 'Skip'
        : 'Next';
  // An invite from a link is still loading: no "Got an invite code?" until it has.
  const inviteLoading = !!pendingInvite && !codeInput && !inviteChecked;

  // ── Pieces every screen uses ───────────────────────────────────────────────
  // The question, read out as the screen's heading, and a line under it.
  const question = (title: string, line?: string) => (
    <View style={styles.question}>
      <Text style={[styles.title, { color: text }]} accessibilityRole="header">
        {title}
      </Text>
      {line ? <Text style={[styles.subtitle, { color: muted }]}>{line}</Text> : null}
    </View>
  );

  // A screen's field: big text on the page, no box, selected as the screen opens.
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
      {question('Got an invite?', 'Paste the link or code a friend sent you.')}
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
      {codeInput.trim().length >= 6 && (!pendingInvite || inviteChecked) ? (
        <Text style={[styles.fieldNote, { color: muted }]}>
          {pendingInvite
            ? "That invite code isn't right. Check it and try again."
            : 'An invite code is 6 letters and numbers.'}
        </Text>
      ) : null}
      {inviteCard}
    </>
  );

  const screens: Record<SignUpStep, React.ReactNode> = {
    email: (
      <>
        {inviteCard}
        {question('What’s your email?', 'We’ll send you a code to check it’s yours.')}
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
        {emailExists && (
          <Text style={[styles.fieldNote, { color: amber }]}>
            Looks like you have an account — try logging in.
          </Text>
        )}
        {/* An invite typed in: its own screen, back here with Done */}
        {!invitePreview && !inviteLoading ? (
          <Pressable
            onPress={() => {
              setError('');
              setTypingInvite(true);
            }}
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
            accessibilityRole="button"
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.link, { color: text }]}>
              {codeInput ? 'Change the invite code' : 'Got an invite code?'}
            </Text>
          </Pressable>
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
        <View style={styles.fieldRow}>
          <TextInput
            ref={fieldRef}
            {...field}
            style={[styles.field, styles.fieldGrow, { color: text }]}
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
          <Pressable
            onPress={() => setShowPassword((p) => !p)}
            style={({ pressed }) => pressed && styles.pressed}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.toggle, { color: muted }]}>
              {showPassword ? 'Hide' : 'Show'}
            </Text>
          </Pressable>
        </View>
        {/* The rule, from the start, so the hint and the check agree */}
        <Text style={[styles.fieldNote, { color: muted }]}>{PASSWORD_HINT}</Text>
        {/* Password strength bar */}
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
      </>
    ),
    code: (
      <>
        {question('Enter the code', `We sent it to ${email}.`)}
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
        <Text style={[styles.countdown, { color: secondsLeft < 60 ? red : muted }]}>
          {secondsLeft > 0 ? `Expires in ${mins}:${secs}` : 'Code expired — please resend'}
        </Text>
        <Pressable
          onPress={handleResend}
          disabled={!resendReady || loading}
          style={({ pressed }) => pressed && styles.pressed}
          accessibilityRole="button"
          accessibilityState={{ disabled: !resendReady || loading }}
          hitSlop={HIT_SLOP}
        >
          <Text style={[styles.resendText, { color: resendReady ? text : muted }]}>
            {resendReady ? 'Resend code' : 'Resend available in 1 min'}
          </Text>
        </Pressable>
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
        {/* Why it's asked: 13 or older (store review for 1.0.0). Nothing in the app shows it. */}
        {question(
          'When’s your birthday?',
          `You need to be ${MIN_AGE} or older. We use it to keep Mahi safe and never show it on your profile.`
        )}
        <TextInput
          ref={fieldRef}
          {...field}
          value={dobShown(dob)}
          onChangeText={setDob}
          placeholder="DD / MM / YYYY"
          keyboardType="number-pad"
          returnKeyType="next"
          accessibilityLabel="Date of birth: day, month, year"
        />
      </>
    ),
    number: (
      <>
        {question(
          'What’s your number?',
          'Optional. We use it to keep Mahi safe and never show it on your profile.'
        )}
        <TextInput
          ref={fieldRef}
          {...field}
          value={contactNumber}
          onChangeText={(v) => setField('contactNumber', v)}
          placeholder="+44 7700 000000"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          returnKeyType="next"
          accessibilityLabel="Phone number, optional"
        />
      </>
    ),
    username: (
      <>
        {question('Pick a username', 'Friends find you and tag you by it.')}
        <View style={styles.fieldRow}>
          <Text style={[styles.atSign, { color: username ? text : muted }]}>@</Text>
          <TextInput
            ref={fieldRef}
            {...field}
            style={[styles.field, styles.fieldGrow, { color: text }]}
            value={username}
            onChangeText={(v) => {
              setField('username', v.replace('@', ''));
              setUsernameStatus('idle');
            }}
            placeholder="janesmith"
            // The @handle is not the login, so keep iOS from offering saved passwords here.
            textContentType="none"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            accessibilityLabel="Username"
          />
        </View>
        {usernameStatus === 'checking' && (
          <Text style={[styles.fieldNote, { color: muted }]}>Checking…</Text>
        )}
        {usernameStatus === 'available' && (
          <Text style={[styles.fieldNote, { color: green }]}>Available</Text>
        )}
        {usernameStatus === 'taken' && (
          <Text style={[styles.fieldNote, { color: red }]}>Already taken</Text>
        )}
        {usernameStatus === 'invalid' && (
          <Text style={[styles.fieldNote, { color: red }]}>{usernameProblem(username)}</Text>
        )}
        {usernameStatus === 'unknown' && (
          <Text style={[styles.fieldNote, { color: muted }]}>
            Couldn’t check this name right now.
          </Text>
        )}
      </>
    ),
    displayName: (
      <>
        {question(
          'Add a display name',
          'Optional. It’s the name on your profile; leave it and your first name shows.'
        )}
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
      </>
    ),
    goals: (
      <>
        {question('What are your fitness goals?', 'Select all that apply.')}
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
    accountable: (
      <>
        {question(
          'Have you done your Mahi today?',
          'Doing your Mahi holds you accountable: post a workout and tag friends, and when a friend tags you, they’re waiting on yours.'
        )}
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
        {/* Back (on the first screen: close, or Cancel for Apple and Google) and how far along */}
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
          <View
            style={styles.progress}
            accessible
            accessibilityLabel={`Step ${stepIndex + 1} of ${steps.length}`}
          >
            {steps.map((s, i) => (
              <View
                key={s}
                style={[
                  styles.progressSegment,
                  { backgroundColor: text, opacity: i <= stepIndex ? 1 : ALPHA.a20 },
                ]}
              />
            ))}
          </View>
          <View style={styles.iconSpacer} />
        </View>

        <ScrollView
          style={styles.body}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          // The keyboard stays up: every screen but the last is typed.
          keyboardDismissMode="none"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          {typingInvite ? inviteScreen : screens[step]}
        </ScrollView>

        {/* The button, just above the keyboard */}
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
          {error !== '' && (
            <Text style={[styles.errorText, { color: red }]} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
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
              <Text style={[styles.navBtnText, { color: bg }]}>{nextLabel}</Text>
            )}
          </Pressable>
        </SafeAreaView>
        <KeyboardInset />
      </SafeAreaView>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s16,
    paddingHorizontal: SPACE.s20,
    paddingTop: SPACE.s8,
  },
  iconButton: {
    width: SIZE.z44,
    height: SIZE.z44,
    borderRadius: RADIUS.r22,
    borderWidth: BORDER_WIDTH.w1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: { width: SIZE.z44, height: SIZE.z44 },
  backArrow: { ...GLYPH.icon },
  progress: { flex: 1, flexDirection: 'row', gap: SPACE.s4 },
  progressSegment: { flex: 1, height: SIZE.z4, borderRadius: RADIUS.r2 },

  body: { flex: 1 },
  content: {
    paddingHorizontal: SPACE.s24,
    paddingTop: SPACE.s40,
    paddingBottom: SPACE.s24,
    gap: SPACE.s16,
  },
  question: { gap: SPACE.s8, marginBottom: SPACE.s8 },
  title: { ...TYPOGRAPHY.display },
  subtitle: { ...TYPOGRAPHY.bodyLarge },

  // A screen's field: big text, no box.
  field: { ...STEP_FIELD_TEXT, paddingVertical: SPACE.s8 },
  fieldRow: { flexDirection: 'row', alignItems: 'center' },
  fieldGrow: { flex: 1 },
  atSign: { ...STEP_FIELD_TEXT, paddingRight: SPACE.s2 },
  hiddenField: {
    ...FIELD_TEXT,
    position: 'absolute',
    width: SIZE.z1,
    height: SIZE.z1,
    opacity: ALPHA.a01,
  },
  toggle: { ...TYPOGRAPHY.labelStrong, paddingHorizontal: SPACE.s4 },
  fieldNote: { ...TYPOGRAPHY.small },
  linkButton: { alignSelf: 'flex-start' },
  link: { ...TYPOGRAPHY.bodyStrong },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s8 },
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

  countdown: { ...TYPOGRAPHY.body, textAlign: 'center' },
  resendText: { ...TYPOGRAPHY.bodyMedium, textAlign: 'center' },

  inviteCard: {
    borderRadius: RADIUS.r14,
    paddingHorizontal: SPACE.s16,
    paddingVertical: SPACE.s14,
    gap: SPACE.s4,
  },
  inviteWho: { ...TYPOGRAPHY.bodyStrong },
  inviteWhat: { ...TYPOGRAPHY.small },

  goalsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s10 },
  goalPill: { borderRadius: RADIUS.r50, paddingHorizontal: SPACE.s18, paddingVertical: SPACE.s12 },
  goalText: { ...TYPOGRAPHY.filterLabel },

  footer: {
    paddingHorizontal: SPACE.s24,
    paddingTop: SPACE.s8,
    paddingBottom: SPACE.s16,
    gap: SPACE.s12,
  },
  termsNote: { ...TYPOGRAPHY.caption, textAlign: 'center' },
  termsLink: { ...TYPOGRAPHY.captionStrong },
  errorText: { ...TYPOGRAPHY.small, textAlign: 'center' },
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
