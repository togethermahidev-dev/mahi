import { readFileSync } from 'fs';
import { join } from 'path';

type CollectedType = {
  NSPrivacyCollectedDataType: string;
  NSPrivacyCollectedDataTypeLinked: boolean;
  NSPrivacyCollectedDataTypeTracking: boolean;
  NSPrivacyCollectedDataTypePurposes: string[];
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const config = require(join(__dirname, '..', '..', '..', 'app.config.js')) as {
  plugins: unknown[];
  ios: {
    supportsTablet?: boolean;
    infoPlist: Record<string, unknown>;
    privacyManifests?: {
      NSPrivacyTracking?: boolean;
      NSPrivacyTrackingDomains?: string[];
      NSPrivacyAccessedAPITypes?: {
        NSPrivacyAccessedAPIType: string;
        NSPrivacyAccessedAPITypeReasons: string[];
      }[];
      NSPrivacyCollectedDataTypes?: CollectedType[];
    };
  };
  android: { blockedPermissions?: string[] };
};

const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

function plugin(name: string): unknown {
  return config.plugins.find((p) => p === name || (Array.isArray(p) && p[0] === name));
}

function pluginOptions(name: string): Record<string, unknown> {
  const p = plugin(name);
  return Array.isArray(p) ? (p[1] as Record<string, unknown>) : {};
}

describe('Store review: what the app tells Apple and Google (next native build)', () => {
  it('is an iPhone app only: never offered on iPad, which was never checked', () => {
    expect(config.ios.supportsTablet).toBe(false);
  });

  it('never asks Android for activity recognition: only the tilt sensor is used', () => {
    expect(config.android.blockedPermissions).toContain('android.permission.ACTIVITY_RECOGNITION');
  });

  it('asks Android for approximate location only: a post keeps its place to about a kilometre', () => {
    expect(config.android.blockedPermissions).toContain('android.permission.ACCESS_FINE_LOCATION');
    expect(config.android.blockedPermissions).toContain(
      'android.permission.ACCESS_BACKGROUND_LOCATION'
    );
    expect(config.android.blockedPermissions).not.toContain(
      'android.permission.ACCESS_COARSE_LOCATION'
    );
  });

  it('declares no tracking and the reasons for each system feature Apple asks about', () => {
    const manifest = config.ios.privacyManifests;
    expect(manifest?.NSPrivacyTracking).toBe(false);
    expect(manifest?.NSPrivacyTrackingDomains ?? []).toEqual([]);
    const reasons = Object.fromEntries(
      (manifest?.NSPrivacyAccessedAPITypes ?? []).map((t) => [
        t.NSPrivacyAccessedAPIType,
        t.NSPrivacyAccessedAPITypeReasons,
      ])
    );
    expect(reasons).toEqual({
      // CA92.1: the app's own settings. 1C8F.1: the App Group shared with the App Clip, the
      // widget and the share extension.
      NSPrivacyAccessedAPICategoryUserDefaults: ['CA92.1', '1C8F.1'],
      NSPrivacyAccessedAPICategoryFileTimestamp: ['C617.1'],
      NSPrivacyAccessedAPICategorySystemBootTime: ['35F9.1'],
      NSPrivacyAccessedAPICategoryDiskSpace: ['E174.1'],
    });
  });

  it('lists the data Mahi collects, tied to the account where it is, and none of it for tracking', () => {
    const types = config.ios.privacyManifests?.NSPrivacyCollectedDataTypes ?? [];
    const byName = Object.fromEntries(types.map((t) => [t.NSPrivacyCollectedDataType, t]));
    const linked = [
      'NSPrivacyCollectedDataTypeEmailAddress',
      'NSPrivacyCollectedDataTypeName',
      'NSPrivacyCollectedDataTypeUserID',
      'NSPrivacyCollectedDataTypePhotosorVideos',
      'NSPrivacyCollectedDataTypeAudioData',
      'NSPrivacyCollectedDataTypeEmailsOrTextMessages',
      'NSPrivacyCollectedDataTypeContacts',
      'NSPrivacyCollectedDataTypeCoarseLocation',
      // The phone number asked at sign-up.
      'NSPrivacyCollectedDataTypePhoneNumber',
      // Captions, comments and the bio.
      'NSPrivacyCollectedDataTypeOtherUserContent',
      // Recent searches, kept on the server.
      'NSPrivacyCollectedDataTypeSearchHistory',
      'NSPrivacyCollectedDataTypeCrashData',
      'NSPrivacyCollectedDataTypePerformanceData',
      'NSPrivacyCollectedDataTypeProductInteraction',
    ];
    for (const name of linked) {
      expect(byName[name]?.NSPrivacyCollectedDataTypeLinked).toBe(true);
    }
    for (const t of types) {
      expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false);
      expect(t.NSPrivacyCollectedDataTypePurposes.length).toBeGreaterThan(0);
    }
    // No advertising data and no precise location: posts keep a rounded place only.
    expect(byName.NSPrivacyCollectedDataTypeAdvertisingData).toBeUndefined();
    expect(byName.NSPrivacyCollectedDataTypePreciseLocation).toBeUndefined();
  });

  it('says plainly why it would use motion, in the sensors plugin and the location plugin alike', () => {
    const text = config.ios.infoPlist.NSMotionUsageDescription;
    expect(typeof text).toBe('string');
    expect(text).toMatch(/sideways/);
    expect(pluginOptions('expo-sensors').motionPermission).toBe(text);
    expect(pluginOptions('expo-location').motionUsagePermission).toBe(text);
  });

  it('never shows the generic location wording', () => {
    const location = pluginOptions('expo-location');
    expect(location.locationWhenInUsePermission).toMatch(/Mahi/);
    expect(location.locationFullAccuracyPermission).toMatch(/Mahi/);
  });

  it('measures app start-up and counts app opens (both packages and the start-up plugin)', () => {
    expect(pkg.dependencies['expo-observe']).toMatch(/^~58\./);
    expect(pkg.dependencies['expo-insights']).toMatch(/^~58\./);
    expect(plugin('expo-observe')).toBeDefined();
  });
});
