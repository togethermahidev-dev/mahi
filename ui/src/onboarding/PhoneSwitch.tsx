/**
 * A permission row's switch, drawn by the phone (owner, 2026-12-13: "anything native is better"):
 * Apple's SwiftUI toggle on iPhone, springing on in Mahi blue, and Material 3's switch on Android.
 * It only shows the row's state: the row around it takes the tap and speaks for it (role switch,
 * on or off, Tap to fix), so the switch takes no touches and is hidden from screen readers. A
 * refused row shows it off, with the red warning mark beside it (PermissionsStep).
 *
 * A build without the native controls (OTA updates reach older builds) gets React Native's own
 * switch, which is the phone's too.
 */
import React from 'react';
import { Platform, Switch as CoreSwitch, StyleSheet, View } from 'react-native';
import { loadCompose, loadSwiftUI } from '@/lib/expoUiModule';
import { COLORS, SETUP_PERMISSIONS as S } from '@/constants/tokens';

export default function PhoneSwitch({
  on,
  dark,
}: {
  on: boolean;
  dark: boolean;
}): React.JSX.Element {
  const scheme = dark ? 'dark' : 'light';
  let control: React.ReactNode = null;
  if (Platform.OS === 'ios') {
    const swift = loadSwiftUI();
    if (swift) {
      const { Host, Toggle } = swift.ui;
      const { Animation, animation, labelsHidden, tint } = swift.modifiers;
      control = (
        <Host matchContents colorScheme={scheme} ignoreSafeArea="all">
          <Toggle
            isOn={on}
            modifiers={[
              labelsHidden(),
              tint(COLORS.accent),
              animation(Animation.spring(S.switchSpring), on),
            ]}
          />
        </Host>
      );
    }
  } else if (Platform.OS === 'android') {
    const compose = loadCompose();
    if (compose) {
      const { Host: MaterialHost, Switch } = compose.ui;
      control = (
        <MaterialHost matchContents colorScheme={scheme} ignoreSafeAreaKeyboardInsets>
          <Switch
            value={on}
            colors={{
              checkedTrackColor: COLORS.accent,
              checkedBorderColor: COLORS.accent,
              checkedThumbColor: COLORS.white,
            }}
          />
        </MaterialHost>
      );
    }
  }
  return (
    <View
      style={styles.box}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {control ?? <CoreSwitch value={on} disabled trackColor={{ true: COLORS.accent }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: S.switchWidth,
    height: S.switchHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
