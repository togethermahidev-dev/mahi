/**
 * "You might know them" (owner, 2026-12-13, like Bump's): the people in your contacts who are on
 * Mahi, each with "+ Follow" (a private account answers "Requested"). The same look as "Find
 * friends in your contacts" (src/lib/contactLook.ts: only hashes of numbers and emails leave the
 * phone), the same follow button (the follow store's set_following), the rules in
 * src/lib/mightKnow.ts.
 *
 * Fresh only (owner, 2026-12-13): the list loads each time the screen opens and is never kept on
 * the phone; a loading state shows until the server answers, and follows are re-read live while
 * it's open. It never asks for contacts (the permissions screen did): refused, or nobody found,
 * gets a short line and Continue. The server sends no mates count, so none is shown.
 * The footer says "Continue without following" until someone is followed, then "Continue".
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { lookUpContacts } from '@/lib/contactLook';
import { loadContacts } from '@/lib/contactsModule';
import {
  LIVE_FOLLOW_CAP,
  isMatchRefusal,
  matchErrorText,
  type ContactsAccess,
  type MatchPhase,
} from '@/lib/contactMatch';
import {
  MATES_EMPTY,
  anyFollowed,
  mateButtonLabel,
  matesAccess,
  matesFooterLabel,
  matesView,
  matesWayOut,
  mightKnowAccounts,
  type MightKnowRow,
} from '@/lib/mightKnow';
import { phoneReading } from '@/lib/permissionRows';
import { followErrorText } from '@/lib/followBack';
import { haptic } from '@/lib/haptics';
import { reportError } from '@/lib/sentry';
import { useFollowStore } from '@/store/followStore';
import { useToastStore } from '@/store/toastStore';
import { useAppTheme, themeColors } from '@/hooks/useAppTheme';
import Avatar from '@/components/Avatar';
import { MahiCardActions } from '@/components/MahiCard';
import NativeButton from '@/components/NativeButton';
import { useCardInvite } from '@/hooks/useCardInvite';
import { linkLabel } from '@/lib/inviteLink';
import ListState from '@/components/ListState';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  ALPHA,
  BORDER_WIDTH,
  COLORS,
  OFFSET,
  RADIUS,
  SETUP_PERMISSIONS as S,
  SIZE,
  SPACE,
} from '@/constants/tokens';
import StepScreen, { StepButton, useStepColours } from '../StepScreen';
import type { SetupStepProps } from '../types';

const listEntering = FadeIn.reduceMotion(ReduceMotion.System);

export default function MatesStep({ userId, onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const { text } = useStepColours();
  const { muted, border } = themeColors(dark);
  const show = useToastStore((s) => s.show);
  const followingByMe = useFollowStore((s) => s.followingByMe);
  const followsMe = useFollowStore((s) => s.followsMe);
  const requestedByMe = useFollowStore((s) => s.requestedByMe);

  // A build without the contacts module has nothing to look in.
  const [access, setAccess] = useState<ContactsAccess | null>(() =>
    loadContacts() ? null : 'denied'
  );
  const [phase, setPhase] = useState<MatchPhase>('idle');
  const [failure, setFailure] = useState('');
  const [people, setPeople] = useState<MightKnowRow[]>([]);
  const live = useRef(true);
  const looking = useRef(false);
  const matchIds = useRef<string[]>([]);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (looking.current) return;
    looking.current = true;
    setPhase('loading');
    try {
      const look = await lookUpContacts();
      if (!live.current) return;
      if (look.kind === 'failed') {
        setFailure(look.message);
        setPhase('error');
        return;
      }
      const found = mightKnowAccounts(look);
      matchIds.current = found.map((p) => p.account.id);
      setPeople(found);
      setPhase('ready');
    } finally {
      looking.current = false;
    }
  }, []);

  // Read the permission (never ask), then look: fresh each time the screen opens.
  useEffect(() => {
    const sdk = loadContacts();
    if (!sdk) return;
    sdk
      .getPermissionsAsync()
      .then((p) => {
        if (!live.current) return;
        const next = matesAccess(phoneReading(p));
        setAccess(next);
        if (next === 'granted') void load();
      })
      .catch((err) => {
        reportError(err, { flow: 'setup', action: 'matesPermission', level: 'warning' });
        if (live.current) setAccess('denied');
      });
  }, [load]);

  // Follows change elsewhere (a follow back, a request answered): re-read these people live.
  useEffect(() => {
    return useFollowStore.getState().subscribeToFollows(userId, userId, () => {
      for (const id of matchIds.current.slice(0, LIVE_FOLLOW_CAP)) {
        void useFollowStore.getState().loadFollowData(userId, id);
      }
    });
  }, [userId]);

  // The tap is the confirm: Follow follows (or asks a private account), a second tap takes it back.
  const follow = async (id: string) => {
    haptic('selection');
    const { error } = await useFollowStore.getState().toggleFollow(userId, id);
    if (error) {
      reportError(error, {
        flow: 'follows',
        action: 'followFromSetup',
        extra: { rpc: 'set_following' },
      });
      show(followErrorText(error.message, 'Couldn’t update that follow. Try again.'));
    }
  };

  // The same object while the follow maps are unchanged, so the list redraws only on a real change.
  const followMaps = useMemo(
    () => ({ followingByMe, followsMe, requestedByMe }),
    [followingByMe, followsMe, requestedByMe]
  );
  const view = matesView(access, phase, people.length);
  const followed = anyFollowed(
    people.map((p) => p.account),
    followingByMe,
    requestedByMe
  );
  const refusal = isMatchRefusal(failure);

  let body: React.ReactNode;
  if (view === 'loading') {
    body = <ListState kind="loading" dark={dark} />;
  } else if (view === 'error') {
    body = (
      <ListState
        kind="error"
        dark={dark}
        title="Couldn’t check your contacts"
        line={refusal ? matchErrorText(failure) : undefined}
        onAction={refusal ? undefined : () => void load()}
      />
    );
  } else if (view === 'list') {
    body = (
      <Reanimated.View entering={listEntering} style={styles.list}>
        <FlashList
          data={people}
          keyExtractor={(p) => p.account.id}
          extraData={followMaps}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const { account } = item;
            const following = followingByMe[account.id] ?? account.is_following;
            const followsYou = followsMe[account.id] ?? account.follows_you;
            const requested = requestedByMe[account.id] ?? account.requested === true;
            return (
              <MateRow
                item={item}
                label={mateButtonLabel(following, followsYou, requested)}
                engaged={following || requested}
                hint={
                  following
                    ? 'Stops following them'
                    : requested
                      ? 'Takes back your follow request'
                      : 'Follows them'
                }
                dark={dark}
                text={text}
                muted={muted}
                border={border}
                onFollow={() => void follow(account.id)}
              />
            );
          }}
        />
      </Reanimated.View>
    );
  } else {
    const way = matesWayOut(view, access);
    body = (
      <View style={styles.emptyArea}>
        <Text style={[styles.empty, { color: muted }]}>{MATES_EMPTY[view]}</Text>
        {way.link ? <LinkWayOut dark={dark} muted={muted} /> : null}
        {way.settings ? (
          <NativeButton
            label="Open Settings"
            dark={dark}
            onPress={() =>
              Linking.openSettings().catch((err) =>
                reportError(err, { flow: 'setup', action: 'openSettings', level: 'warning' })
              )
            }
          />
        ) : null}
      </View>
    );
  }

  return (
    <StepScreen
      question="You might know them"
      footer={<StepButton label={matesFooterLabel(followed)} onPress={onDone} />}
    >
      {body}
    </StepScreen>
  );
}

/**
 * Your invite link under an empty list (nobody found, or contacts off): the blue pill that reads
 * it, then Share and Copy link. Loaded only when shown.
 */
function LinkWayOut({ dark, muted }: { dark: boolean; muted: string }) {
  const invite = useCardInvite();
  return (
    <View style={styles.wayOut}>
      {invite.url ? (
        <View style={styles.linkPill}>
          <Text style={styles.linkPillText} numberOfLines={1}>
            {linkLabel(invite.url)}
          </Text>
        </View>
      ) : invite.failed ? null : (
        <ActivityIndicator color={muted} accessibilityLabel="Making your link" />
      )}
      <MahiCardActions link={invite.link} dark={dark} />
    </View>
  );
}

function MateRow({
  item,
  label,
  engaged,
  hint,
  dark,
  text,
  muted,
  border,
  onFollow,
}: {
  item: MightKnowRow;
  label: string;
  engaged: boolean;
  hint: string;
  dark: boolean;
  text: string;
  muted: string;
  border: string;
  onFollow: () => void;
}) {
  const { account } = item;
  const name = account.display_name || account.username;
  return (
    <View style={styles.row}>
      <Avatar
        uri={account.avatar_url}
        name={name}
        size={S.mateAvatar}
        color={text}
        backgroundColor={dark ? COLORS.surfaceDark : COLORS.offWhite}
      />
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: text }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.detail, { color: muted }]} numberOfLines={1}>
          @{account.username}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [
          styles.pill,
          engaged
            ? { borderColor: border }
            : { borderColor: COLORS.accent, backgroundColor: COLORS.accent },
          pressed && styles.pressed,
        ]}
        onPress={onFollow}
        hitSlop={OFFSET.o8}
        accessibilityRole="button"
        accessibilityLabel={`${label}, @${account.username}`}
        accessibilityHint={hint}
      >
        <Text style={[styles.pillText, { color: engaged ? text : COLORS.offBlack }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, alignSelf: 'stretch' },
  listContent: { paddingHorizontal: SPACE.s20, paddingTop: SPACE.s16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s12,
    paddingVertical: SPACE.s10,
  },
  rowText: { flex: 1, gap: SPACE.s2 },
  name: { ...TYPOGRAPHY.bodyStrong },
  detail: { ...TYPOGRAPHY.caption },
  pill: {
    minHeight: SIZE.z32,
    minWidth: S.followMinWidth,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: BORDER_WIDTH.w1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.s14,
    paddingVertical: SPACE.s6,
  },
  pillText: { ...TYPOGRAPHY.labelStrong },
  empty: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
    paddingHorizontal: SPACE.s32,
  },
  emptyArea: { alignItems: 'center', gap: SPACE.s24 },
  wayOut: { alignItems: 'center', gap: SPACE.s12, paddingHorizontal: SPACE.s20 },
  linkPill: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s16,
    paddingVertical: SPACE.s12,
  },
  linkPillText: { ...TYPOGRAPHY.bodyStrong, color: COLORS.inkDeep },
  pressed: { opacity: ALPHA.a70 },
});
