import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import {
  ONBOARDING_LOGO,
  onboardingLogoFile,
  type OnboardingStage,
} from '@/lib/onboardingActivity';
import {
  endOnboarding,
  resumeOnboarding,
  setOnboardingLogo,
  trackOnboarding,
} from '@/lib/onboardingTracker';
import { loadLiveTagWidgets, type LiveTagWidgetsModule } from '@/lib/widgetsModule';
import { reportError } from '@/lib/sentry';
import { useAuthStore, useUserStore } from '@/store';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';

const LOGO_ASSET = require('../../assets/adaptive-icon.png') as number;

/** The logo was saved (or is being saved) this session. */
let logoStarted = false;

/**
 * Widgets can't read the app's own files, so the app saves a small copy of the Mahi circle logo
 * (assets/adaptive-icon.png, made so the whole word fits a round mask) in expo-widgets' shared
 * folder once, like a tagger's photo, then hands its path to the tracker. Until then the logo's
 * spot stays empty.
 */
function saveLogo(widgets: LiveTagWidgetsModule) {
  const dir = widgets.widgetsDirectory;
  if (!dir || logoStarted) return;
  logoStarted = true;
  const target = onboardingLogoFile(dir);
  FileSystem.getInfoAsync(target)
    .then(async (info) => {
      if (!info.exists) {
        const asset = await Asset.fromModule(LOGO_ASSET).downloadAsync();
        const small = await manipulateAsync(
          asset.localUri ?? asset.uri,
          [{ resize: { width: ONBOARDING_LOGO.px, height: ONBOARDING_LOGO.px } }],
          { format: SaveFormat.PNG }
        );
        try {
          await FileSystem.copyAsync({ from: small.uri, to: target });
        } finally {
          FileSystem.deleteAsync(small.uri, { idempotent: true }).catch(() => {});
        }
      }
      setOnboardingLogo(target);
    })
    .catch((err) => {
      logoStarted = false;
      reportError(err, { flow: 'signup', action: 'onboardingLogo', level: 'warning' });
    });
}

/**
 * The lock-screen onboarding tracker's wiring (src/lib/onboardingTracker.ts), mounted once in
 * App.tsx. `page`: the page after sign-up that is open (`onboardingPage` in
 * src/lib/onboardingActivity.ts), which moves a running tracker on; `social`: an Apple or Google
 * account. Each time Mahi opens or comes back, the running tracker counts a fresh hour. It ends
 * with the first post, on a real sign-out (an account that was signed in goes away; never just
 * because nobody is signed in, as the email sign-up runs signed out), or when the switch
 * `live-activity` reads off. Does nothing on builds without expo-widgets.
 */
export function useOnboardingActivity(page: OnboardingStage | null, social: boolean): void {
  const enabled = useFeatureFlag('live-activity');

  useEffect(() => {
    if (page) trackOnboarding(page, social);
  }, [page, social]);

  useEffect(() => {
    if (!enabled) endOnboarding();
  }, [enabled]);

  useEffect(() => {
    const widgets = loadLiveTagWidgets();
    if (!widgets) return;
    saveLogo(widgets);
    void resumeOnboarding();

    let signedIn = !!useAuthStore.getState().user;
    let posted = false;
    const checkPosted = () => {
      const now = useUserStore.getState().profile?.has_posted_before === true;
      if (now && !posted) endOnboarding();
      posted = now;
    };
    checkPosted();
    const unsubscribe = [
      useAuthStore.subscribe(() => {
        const now = !!useAuthStore.getState().user;
        if (signedIn && !now) endOnboarding();
        signedIn = now;
      }),
      useUserStore.subscribe(checkPosted),
    ];
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void resumeOnboarding();
    });
    return () => {
      unsubscribe.forEach((u) => u());
      foreground.remove();
    };
  }, []);
}
