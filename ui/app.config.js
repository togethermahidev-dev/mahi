// app.config.js
/** The brand colour (COLORS.accent in src/constants/tokens.ts; designTokens.test.ts checks they match). */
const ACCENT = '#59c2d7';

/** @type {import('expo/config').ExpoConfig} */
const config = {
  name: 'Mahi',
  slug: 'mahi',
  owner: 'togethermahis-organization',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  scheme: 'mahi',
  extra: {
    eas: {
      projectId: 'e05bad51-f352-464e-b344-78d7d60b5ce4',
    },
    // Read back from each over-the-air update (src/lib/otaUpdate.ts isRequired): every update is
    // sent required (installed at the next full start behind "Downloading update") unless it is
    // published with MAHI_UPDATE_OPTIONAL=1, which only offers "Update ready".
    update: { mandatory: process.env.MAHI_UPDATE_OPTIONAL !== '1' },
  },
  plugins: [
    'expo-dev-client',
    'expo-updates',
    'expo-font',
    'expo-status-bar',
    // Expo SDK 58 uses the UIKit scene life cycle by default, which apps built with the iOS 27 SDK
    // need to launch on iOS 27 (SDK 57 needed expo-build-properties' enableSceneSupport for it).
    'expo-build-properties',
    '@react-native-community/datetimepicker',
    // The sign-in session's keychain (src/lib/sessionStorage.ts). On Android it keeps its data out
    // of Auto Backup; no Face ID text, as Mahi never asks for Face ID.
    ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
    // Sign in with Apple (build 13+; src/lib/appleAuthModule.ts). Adds the capability.
    'expo-apple-authentication',
    // Google sign-in (build 14+; src/lib/googleAuthModule.ts, switch `auth-google-signin`). Adds
    // the URL scheme Google's sheet returns to: the iPhone OAuth client ID turned around. Must
    // match GOOGLE_IOS_CLIENT_ID in src/lib/googleSignIn.ts (a test checks).
    [
      '@react-native-google-signin/google-signin',
      {
        iosUrlScheme: 'com.googleusercontent.apps.951153820499-2ci6or7hpikj9ga6cfv8ajt8vs488dgf',
      },
    ],
    ['expo-notifications', { color: ACCENT, defaultChannel: 'default' }],
    // Mahi's own Swift (build 13+): the Control Centre / lock screen button "Post a workout" (iOS
    // 18+, switch `control-post-workout`), added to the widget extension below, and its intents,
    // in the app too; the App Shortcuts "Post a workout in Mahi", "Open my invites in Mahi", "Find
    // friends on Mahi" (switch `siri-shortcuts`), in the app only. Must stay ABOVE expo-widgets
    // (see the plugin's notes).
    './modules/mahi-apple-extras/app.plugin.js',
    // Invite buttons for Snapchat and Instagram (switch `social-invites`): lets Mahi ask whether
    // each app is on the phone (iPhone URL schemes, Android <queries>).
    './modules/mahi-social-share/app.plugin.js',
    // Long press on the app icon: Post a workout, Find mates, Messages (switch `quick-actions`,
    // src/hooks/useQuickActions.ts). Each only opens a page. iPhone icons are SF Symbols.
    'expo-quick-actions',
    // A mate's tag on the lock screen and Dynamic Island (Live Activity) and a home-screen widget
    // (build 13+; src/widgets/liveTagWidgets.tsx). Adds the widget extension target, the App Group
    // both share, and NSSupportsLiveActivities. The widget's name must match createWidget's.
    [
      'expo-widgets',
      {
        bundleIdentifier: 'com.mahi.app.widgets',
        groupIdentifier: 'group.com.mahi.app',
        widgets: [
          {
            name: 'MahiTag',
            displayName: 'Mahi',
            description: 'A friend’s tag and how long you have left, or your Mahi points.',
            ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
          },
        ],
      },
    ],
    // iOS wakes Mahi now and then (15 minutes at the least) to refresh the widget and the Live
    // Activity (build 13+; src/lib/widgetRefreshTask.ts).
    // Adds the "processing" background mode and the task's identifier.
    'expo-background-task',
    // Share one or two photos from Photos to Mahi (build 13+;
    // src/hooks/useSharedPhotos.ts). Adds the share extension com.mahi.app.share-extension,
    // shown as "Post to Mahi", in the same App Group. Photos only, at most two; iPhone only.
    [
      'expo-share-intent',
      {
        iosActivationRules: { NSExtensionActivationSupportsImageWithMaxCount: 2 },
        iosAppGroupIdentifier: 'group.com.mahi.app',
        iosShareExtensionName: 'Post to Mahi',
        disableAndroid: true,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Mahi uses your photos so you can pick a profile photo.',
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission:
          'Mahi uses your contacts to find friends already on Mahi and to invite the ones who aren’t. If you text someone an invite, Mahi keeps their name and number with that invite.',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: 'Mahi uses your camera to take your workout photos and videos.',
        microphonePermission: 'Mahi uses the microphone to record sound in your workout videos.',
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Mahi uses your location to optionally tag where a post was taken.',
        // Mahi only ever asks while it's in use: no "always" wording for App Review to ask about
        // (security review, 2026-10-15). false leaves the key out.
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
      },
    ],
    [
      '@sentry/react-native/expo',
      {
        organization: 'mahi-org',
        project: 'react-native',
        url: 'https://sentry.io/',
      },
    ],
    // Didit identity checks (flag identity-verification, dormant in build 11). NFC passport
    // reading off, automatic capture on: no NFC capability, entitlement or usage text needed.
    // The plugin's preferred keys; its legacy iosNfcEnabled/androidNfcEnabled: false would give
    // Android the smaller 'core' variant (manual capture) instead.
    [
      '@didit-protocol/sdk-react-native',
      { iosVariant: 'autodetection', androidVariant: 'autodetection' },
    ],
    [
      'expo-splash-screen',
      {
        backgroundColor: ACCENT,
        dark: {
          backgroundColor: ACCENT,
        },
      },
    ],
  ],
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.mahi.app',
    // Sign in with Apple entitlement (EAS turns the capability on for com.mahi.app).
    usesAppleSignIn: true,
    // One build number for every lane (eas.json appVersionSource "local"). Moved only by
    // `pnpm release:prepare`, never by hand or by EAS.
    buildNumber: '14',
    // Invite, shared-post and profile links open the app when it is installed.
    // Needs apple-app-site-association served from that domain.
    associatedDomains: ['applinks:togethermahi.com', 'applinks:www.togethermahi.com'],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription: 'Mahi uses your camera to take your workout photos and videos.',
      NSMicrophoneUsageDescription:
        'Mahi uses the microphone to record sound in your workout videos.',
      NSPhotoLibraryUsageDescription: 'Mahi uses your photos so you can pick a profile photo.',
      NSLocationWhenInUseUsageDescription:
        'Mahi uses your location to optionally tag where a post was taken.',
      // No NSUserTrackingUsageDescription: nothing in the app asks to track (no App Tracking
      // Transparency prompt, no advertising ID). Takes effect at the next native build.
    },
  },
  updates: {
    url: 'https://u.expo.dev/e05bad51-f352-464e-b344-78d7d60b5ce4',
    checkAutomatically: 'ON_LOAD',
    // Open at once from the code already on the phone; the launch check runs behind the app and
    // an update it finds shows "Downloading update" (src/hooks/useOtaUpdate.ts). Native: takes
    // effect from the next build.
    fallbackToCacheTimeout: 0,
    enableBsdiffPatchSupport: true,
  },
  // Follows `version`, so an OTA reaches exactly the builds of that version. Never set by hand.
  runtimeVersion: { policy: 'appVersion' },
  android: {
    // Same number as ios.buildNumber, every lane. Moved only by `pnpm release:prepare`.
    versionCode: 14,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: ACCENT,
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: false,
    // No Android backups of Mahi's data (the sign-in session lives in secure-store; see its
    // plugin above). Takes effect at the next native build.
    allowBackup: false,
    // Never granted, even if a package asks: Mahi only reads contacts and never draws over other
    // apps.
    blockedPermissions: [
      'android.permission.WRITE_CONTACTS',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
    // The Android half of the same invite, post and profile links. Needs
    // web/public/.well-known/assetlinks.json on the domain, with this app's signing fingerprints.
    // The trailing slash keeps other pages (/privacy, /index…) in the browser.
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/i/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/i/' },
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/p/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/p/' },
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/u/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/u/' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    favicon: './assets/favicon.png',
  },
};

// ─── App Clip (build 13+) — begin ─────────────────────────────────────────────────────────────
// Invite links (togethermahi.com/i/<token>) on an iPhone without Mahi open a tiny native App Clip
// (clip/MahiClip, SwiftUI, bundle id com.mahi.app.Clip) with "Get Mahi". Its own
// '@bacons/apple-targets' entry reads only ./clip, so it never picks up (or doubles) targets in
// ./targets read by any other entry. The app gets `appclips:` too, as Apple asks for both.
// Off: remove the App Clip experience in App Store Connect.
config.plugins.push(['@bacons/apple-targets', { root: './clip', appleTeamId: '733RLXDJNY' }]);
config.ios.associatedDomains.push('appclips:togethermahi.com');
// ─── App Clip — end ───────────────────────────────────────────────────────────────────────────

module.exports = config;
