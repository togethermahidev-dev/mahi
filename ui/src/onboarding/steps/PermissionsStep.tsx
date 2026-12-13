/**
 * "Mahi needs a few permissions" (owner, 2026-12-13, like Bump's): notifications, contacts, then
 * camera and microphone, one row at a time (src/lib/permissionRows.ts has the rules, ../
 * permissionsDevice.ts the phone side).
 *
 * A beat after a row slides in, the screen dims, a soft glow and Mahi's arrows appear under where
 * the phone's box will sit (../art/Spotlight.tsx), then the phone asks. Allowed: the phone's switch
 * springs on in Mahi blue, the icon bounces, "cheers" writes itself above the switch and the phone
 * buzzes. Refused: the switch stays off with a red warning mark, the icon wiggles, a doodle burst
 * pops, shakes and fades, and the small line becomes "Tap to fix" in red. Tap to fix opens Mahi's
 * page in Settings on iPhone (Apple never asks twice) and asks again on Android while it may; back
 * in the app every row is read again. Continue appears once every row is answered: a refused row
 * doesn't block it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import {
  continueShown,
  fixAction,
  initialRowState,
  recheckRow,
  rowAccessibility,
  rowLine,
  rowMoment,
  rowToAsk,
  shownRows,
  visibleRowCount,
  type PermissionRow,
  type PhoneReading,
  type RowState,
} from '@/lib/permissionRows';
import { PERMISSION_ICONS, SETUP_SYMBOLS } from '@/lib/setupSymbols';
import { haptic } from '@/lib/haptics';
import { reportError } from '@/lib/sentry';
import { useAppTheme, themeColors } from '@/hooks/useAppTheme';
import { TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, COLORS, SETUP_PERMISSIONS as S, SPACE } from '@/constants/tokens';
import StepScreen, { StepButton, useStepColours } from '../StepScreen';
import { rowEntering } from '../motion';
import { askPermission, availablePermissions, readPermission } from '../permissionsDevice';
import PhoneSymbol from '../PhoneSymbol';
import PhoneSwitch from '../PhoneSwitch';
import Spotlight from '../art/Spotlight';
import DoodleBurst from '../art/DoodleBurst';
import Scribble from '../art/Scribble';
import type { SetupStepProps } from '../types';

/** How many times a row has turned allowed and been refused on this screen (each plays once). */
interface Plays {
  allowed: number;
  refused: number;
}

const NOT_READ: PhoneReading = { answer: 'unasked', canAskAgain: true };

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export default function PermissionsStep({ onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const rows = useMemo(() => shownRows(availablePermissions()), []);
  const [states, setStates] = useState<RowState[] | null>(null);
  // Rows once shown, and Continue once shown, stay (a row asked again keeps the rows below it).
  const [shownCount, setShownCount] = useState(0);
  const [canContinue, setCanContinue] = useState(false);
  const [plays, setPlays] = useState<Plays[]>(() => rows.map(() => ({ allowed: 0, refused: 0 })));
  const [spot, setSpot] = useState({ visible: false, round: 0 });
  // The latest states and readings, for the phone's answers and coming back to the app.
  const statesNow = useRef<RowState[] | null>(null);
  const readings = useRef<PhoneReading[]>(rows.map(() => NOT_READ));
  const asking = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** Moves the rows on, and plays what each change plays (src/lib/permissionRows.ts rowMoment). */
  const change = useCallback((next: (states: RowState[]) => RowState[]) => {
    const before = statesNow.current;
    if (!before) return;
    const after = next(before);
    statesNow.current = after;
    setStates(after);
    setShownCount((n) => visibleRowCount(after, n));
    setCanContinue((c) => c || continueShown(after));
    const moments = after.map((s, i) => rowMoment(before[i]!, s));
    if (!moments.some(Boolean)) return;
    setPlays((p) =>
      p.map((v, i) =>
        moments[i] === 'allowed'
          ? { ...v, allowed: v.allowed + 1 }
          : moments[i] === 'refused'
            ? { ...v, refused: v.refused + 1 }
            : v
      )
    );
    haptic(moments.includes('allowed') ? 'allowed' : 'warning');
  }, []);

  // Where each permission is at already: only one never asked is asked.
  useEffect(() => {
    Promise.all(
      rows.map((row) =>
        readPermission(row.key).catch((err) => {
          reportError(err, { flow: 'setup', action: 'readPermission', extra: { row: row.key } });
          return NOT_READ;
        })
      )
    ).then((found) => {
      if (!live.current) return;
      readings.current = found;
      const first = found.map(initialRowState);
      statesNow.current = first;
      setStates(first);
      setShownCount(visibleRowCount(first));
      setCanContinue(continueShown(first));
    });
  }, [rows]);

  /** The screen dims, the arrows draw, then the phone asks. */
  const ask = useCallback(
    async (index: number) => {
      const row = rows[index];
      const now = statesNow.current?.[index];
      if (!row || asking.current || (now !== 'waiting' && now !== 'refused')) return;
      asking.current = true;
      change((s) => s.map((v, i) => (i === index ? 'asking' : v)));
      setSpot((p) => ({ visible: true, round: p.round + 1 }));
      let reading: PhoneReading;
      try {
        await pause(S.requestDelayMs);
        reading = await askPermission(row.key);
      } catch (err) {
        reportError(err, { flow: 'setup', action: 'askPermission', extra: { row: row.key } });
        reading = { answer: 'refused', canAskAgain: true };
      }
      asking.current = false;
      if (!live.current) return;
      readings.current[index] = reading;
      setSpot((p) => ({ ...p, visible: false }));
      change((s) =>
        s.map((v, i) => (i === index ? (reading.answer === 'allowed' ? 'allowed' : 'refused') : v))
      );
    },
    [rows, change]
  );

  // A beat after the next row slides in, it is asked.
  const next = states ? rowToAsk(states) : null;
  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => void ask(next), S.askDelayMs);
    return () => clearTimeout(timer);
  }, [next, ask]);

  // Back in the app (from Settings): every row is read again; one turned on there turns blue.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (appState) => {
      if (appState !== 'active' || !statesNow.current) return;
      Promise.all(rows.map((row) => readPermission(row.key)))
        .then((found) => {
          if (!live.current) return;
          found.forEach((reading, i) => {
            if (statesNow.current?.[i] !== 'asking') readings.current[i] = reading;
          });
          change((s) => s.map((v, i) => recheckRow(v, found[i] ?? NOT_READ)));
        })
        .catch((err) => reportError(err, { flow: 'setup', action: 'recheckPermissions' }));
    });
    return () => sub.remove();
  }, [rows, change]);

  const fix = (index: number) => {
    const now = statesNow.current?.[index];
    if (now === 'waiting') {
      void ask(index);
      return;
    }
    if (now !== 'refused' || asking.current) return;
    haptic('selection');
    if (fixAction(Platform.OS, readings.current[index]?.canAskAgain ?? false) === 'ask') {
      void ask(index);
      return;
    }
    Linking.openSettings().catch((err) =>
      reportError(err, { flow: 'setup', action: 'openSettings', level: 'warning' })
    );
  };

  const shown = rows.slice(0, shownCount);
  return (
    <View style={styles.root}>
      <StepScreen
        question="Mahi needs a few permissions"
        footer={canContinue ? <StepButton label="Continue" onPress={onDone} /> : undefined}
      >
        <View style={styles.rows}>
          {shown.map((row, i) => (
            <Reanimated.View key={row.key} entering={rowEntering}>
              <PermissionRowView
                row={row}
                state={states?.[i] ?? 'waiting'}
                plays={plays[i] ?? { allowed: 0, refused: 0 }}
                dark={dark}
                onPress={() => fix(i)}
              />
            </Reanimated.View>
          ))}
        </View>
      </StepScreen>
      <Spotlight visible={spot.visible} round={spot.round} />
    </View>
  );
}

function PermissionRowView({
  row,
  state,
  plays,
  dark,
  onPress,
}: {
  row: PermissionRow;
  state: RowState;
  plays: Plays;
  dark: boolean;
  onPress: () => void;
}) {
  const { text } = useStepColours();
  const { muted } = themeColors(dark);
  const red = dark ? COLORS.danger : COLORS.dangerDeep;
  const blue = dark ? COLORS.accent : COLORS.accentText;
  const a11y = rowAccessibility(row, state);
  // The burst and the scribble each play once per change, then leave.
  const [burstDone, setBurstDone] = useState(0);
  const [scribbleDone, setScribbleDone] = useState(0);
  const refused = state === 'refused';
  const allowed = state === 'allowed';

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && refused && styles.pressed]}
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      accessibilityState={{ checked: a11y.checked, busy: a11y.busy }}
    >
      <View style={styles.icon}>
        <PhoneSymbol
          symbol={PERMISSION_ICONS[row.key]}
          size={S.rowIcon}
          color={text}
          effect={refused ? 'wiggle' : 'bounce'}
          trigger={plays.allowed + plays.refused}
        />
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, { color: text }]} numberOfLines={1}>
          {row.title}
        </Text>
        <Text style={[styles.line, { color: refused ? red : muted }]} numberOfLines={1}>
          {rowLine(row, state)}
        </Text>
      </View>
      {refused ? (
        <PhoneSymbol
          symbol={SETUP_SYMBOLS.warning}
          size={S.warningSize}
          color={red}
          effect="bounce"
          trigger={plays.refused}
        />
      ) : null}
      <View style={styles.switchBox}>
        <PhoneSwitch on={allowed} dark={dark} />
        {refused && plays.refused > burstDone ? (
          <DoodleBurst key={plays.refused} color={red} onDone={() => setBurstDone(plays.refused)} />
        ) : null}
        {allowed && plays.allowed > scribbleDone ? (
          <Scribble
            key={plays.allowed}
            color={blue}
            onDone={() => setScribbleDone(plays.allowed)}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  rows: {
    flex: 1,
    paddingTop: SPACE.s80,
    paddingHorizontal: SPACE.s20,
    gap: S.rowGap,
  },
  row: {
    minHeight: S.rowMinHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s12,
    overflow: 'visible',
  },
  icon: {
    width: S.rowIconBox,
    height: S.rowIconBox,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: { flex: 1, gap: SPACE.s2 },
  title: { ...TYPOGRAPHY.bodyMedium },
  line: { ...TYPOGRAPHY.caption },
  switchBox: {
    width: S.switchWidth,
    height: S.switchHeight,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  pressed: { opacity: ALPHA.a70 },
});
