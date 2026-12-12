import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  Animated,
  View,
  Text,
  TextInput,
  FlatList,
  Pressable,
  StyleSheet,
  Platform,
  ActivityIndicator,
  useWindowDimensions,
  Keyboard,
  PanResponder,
  Alert,
  type TextInputInstance,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SearchIcon } from '@/components/ScreenIcons';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
  searchProfiles,
  type ProfileSearchResult,
} from '@/api';
import { useInviteAMate } from '@/components/ShareSheet';
import PointsBadge from '@/components/PointsBadge';
import Avatar from '@/components/Avatar';
import { useAuthStore, useBlockStore } from '@/store';
import UserProfileScreen from '@/screens/UserProfileScreen';
import { Sentry, reportError } from '@/lib/sentry';
import {
  COLORS,
  ALPHA,
  BLUR_INTENSITY,
  DURATION,
  ICON_SIZE,
  LAYER,
  LAYOUT,
  OFFSET,
  RADIUS,
  SIZE,
  SPACE,
  SPRING,
  SWIPE,
  WAIT,
  withAlpha,
} from '@/constants/tokens';
import { FIELD_TEXT, GLYPH, TYPOGRAPHY } from '@/constants/typography';
import { useCoverRail } from '@/hooks/useChrome';
import { themeColors } from '@/hooks/useAppTheme';
import { INVITE_BUTTON } from '@/lib/tagSlots';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { emptySearchView, withoutPerson, type RecentStatus } from '@/lib/recentSearches';

function UserRow({
  item,
  dark,
  onPress,
  onRemove,
}: {
  item: ProfileSearchResult;
  dark: boolean;
  onPress: () => void;
  /** A recent search: the cross takes them off the list. */
  onRemove?: () => void;
}) {
  const text = dark ? COLORS.offWhite : COLORS.offBlack;
  const { muted, border } = themeColors(dark);
  const avatarBg = dark ? COLORS.surfaceDark : COLORS.offWhite;
  const surface = dark ? COLORS.surfaceDark2 : COLORS.white;

  const displayName = item.display_name ?? item.first_name ?? item.username ?? '—';

  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: surface, borderColor: border },
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={item.username ? `${displayName}, @${item.username}` : displayName}
    >
      <Avatar
        uri={item.avatar_url}
        name={displayName}
        size={SIZE.z44}
        color={text}
        backgroundColor={avatarBg}
      />
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: text }]}>{displayName}</Text>
        {item.username ? (
          <Text style={[styles.handle, { color: muted }]}>@{item.username}</Text>
        ) : null}
      </View>
      {/* No "0 points" next to anyone: a 0 shows nothing, as on posts. */}
      {item.streak_current ? (
        <PointsBadge points={item.streak_current} style={{ color: muted }} />
      ) : null}
      {onRemove ? (
        <Pressable
          style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
          onPress={onRemove}
          hitSlop={OFFSET.o8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${displayName} from recent searches`}
        >
          <Text style={[styles.removeText, { color: muted }]}>×</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

interface GlobalSearchOverlayProps {
  visible: boolean;
  onClose: () => void;
  dark: boolean;
  /** Your own row: go to your Profile page (closing search). Without it, the row closes search. */
  onOpenOwnProfile?: () => void;
}

export default function GlobalSearchOverlay({
  visible,
  onClose,
  dark,
  onOpenOwnProfile,
}: GlobalSearchOverlayProps): React.JSX.Element | null {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(-OFFSET.o24)).current;
  const inputRef = useRef<TextInputInstance>(null);
  const insets = useSafeAreaInsets();
  // Reduce Motion: no slide, only the fade.
  const reduceMotion = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  // Opened from Messages, the glass bar would sit on the results: it hides while search is open.
  useCoverRail(visible);

  const text = dark ? COLORS.offWhite : COLORS.offBlack;
  const { muted } = themeColors(dark);
  const inputBg = dark ? withAlpha(COLORS.white, ALPHA.a12) : withAlpha(COLORS.black, ALPHA.a08);
  const tint = dark ? 'dark' : 'light';

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProfileSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  // "Invite a friend" under a search that found no one: the link is being made.
  const [inviting, setInviting] = useState(false);
  // The link opens in Mahi's share sheet.
  const { invite: inviteAMate, sheet: inviteSheet } = useInviteAMate();
  const [searched, setSearched] = useState(false);
  /** The last search failed: say so (never "no one called…"), with Try again. */
  const [failed, setFailed] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const currentUserId = useAuthStore((s) => s.user?.id);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Recent searches (switch recent-searches): read fresh from the server each time search opens,
  // a loading state first; the phone keeps no copy.
  const recentOn = useFeatureFlag('recent-searches');
  const [recent, setRecent] = useState<ProfileSearchResult[]>([]);
  const [recentStatus, setRecentStatus] = useState<RecentStatus>('loading');
  /** Only the newest read may set the list. */
  const recentReadRef = useRef(0);
  /** The save for the profile just opened from search, so the list read after it includes them. */
  const recentSaveRef = useRef<Promise<unknown>>(Promise.resolve());

  const loadRecent = useCallback(async () => {
    const read = ++recentReadRef.current;
    setRecent([]);
    setRecentStatus('loading');
    await recentSaveRef.current;
    const { data, error } = await getRecentSearches();
    if (read !== recentReadRef.current) return;
    if (error || !data) {
      console.log('[GlobalSearch] recent searches error |', error?.message);
      reportError(error ?? new Error('get_recent_searches returned nothing'), {
        flow: 'search',
        action: 'getRecentSearches',
        level: 'warning',
      });
      setRecentStatus('failed');
      return;
    }
    setRecent(data.filter((u) => !useBlockStore.getState().isBlocked(u.id)));
    setRecentStatus('ready');
  }, []);

  useEffect(() => {
    if (visible && recentOn) void loadRecent();
    if (!visible) {
      recentReadRef.current += 1;
      setRecent([]);
      setRecentStatus('loading');
    }
  }, [visible, recentOn, loadRecent]);

  const openFromSearch = useCallback(
    (userId: string) => {
      Sentry.addBreadcrumb({
        category: 'search',
        message: `Profile tapped: ${userId}`,
        level: 'info',
      });
      Keyboard.dismiss();
      if (recentOn) {
        recentSaveRef.current = addRecentSearch(userId).then(({ error }) => {
          if (error) {
            reportError(error, { flow: 'search', action: 'addRecentSearch', level: 'warning' });
          }
        });
      }
      setProfileUserId(userId);
    },
    [recentOn]
  );

  const removeRecent = useCallback(
    (userId: string) => {
      setRecent((list) => withoutPerson(list, userId));
      void removeRecentSearch(userId).then(({ error }) => {
        if (!error) return;
        reportError(error, { flow: 'search', action: 'removeRecentSearch', level: 'warning' });
        void loadRecent();
      });
    },
    [loadRecent]
  );

  const confirmClearRecent = useCallback(() => {
    Alert.alert('Clear recent searches?', 'You can’t undo this.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: () => {
          setRecent([]);
          void clearRecentSearches().then(({ error }) => {
            if (!error) return;
            reportError(error, { flow: 'search', action: 'clearRecentSearches', level: 'warning' });
            void loadRecent();
          });
        },
      },
    ]);
  }, [loadRecent]);

  const emptyView = emptySearchView({
    enabled: recentOn,
    status: recentStatus,
    count: recent.length,
  });

  // Swipe-up anywhere on the overlay dismisses it (and blocks the gesture
  // from leaking through to the pages behind it).
  const dismissPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, { dy }) => Math.abs(dy) > SWIPE.slop,
      onPanResponderRelease: (_e, { dy, vy }) => {
        if (dy < -SWIPE.distance || vy < -SWIPE.velocity) {
          Keyboard.dismiss();
          onClose();
        }
      },
      // Allow child elements (search bar, result rows, cancel) to reclaim touches.
      onPanResponderTerminationRequest: () => true,
    })
  ).current;

  useEffect(() => {
    if (visible) {
      console.log('[GlobalSearch] opened');
      Sentry.addBreadcrumb({ category: 'search', message: 'Search overlay opened', level: 'info' });
      if (reduceMotion) slideAnim.setValue(0);
      Animated.parallel([
        Animated.spring(fadeAnim, {
          toValue: 1,
          ...SPRING.overlay,
          useNativeDriver: true,
        }),
        Animated.spring(slideAnim, {
          toValue: 0,
          ...SPRING.overlay,
          useNativeDriver: true,
        }),
      ]).start(() => {
        inputRef.current?.focus();
      });
    } else {
      inputRef.current?.blur();
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 0, duration: DURATION.d180, useNativeDriver: true }),
        // Reduce Motion: it fades out where it is, no slide up.
        Animated.timing(slideAnim, {
          toValue: reduceMotion ? 0 : -OFFSET.o24,
          duration: DURATION.d180,
          useNativeDriver: true,
        }),
      ]).start();
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setQuery('');
      setResults([]);
      setSearched(false);
      setFailed(false);
      setProfileUserId(null);
    }
  }, [visible]);

  const runSearch = useCallback(async (value: string) => {
    setLoading(true);
    try {
      const { data, error } = await searchProfiles(value);
      if (error) {
        console.log('[GlobalSearch] search error |', error.message);
        reportError(error, {
          flow: 'search',
          action: 'searchProfiles',
          level: 'warning',
          extra: { queryLength: value.length },
        });
      }
      const filtered = (data ?? []).filter((u) => !useBlockStore.getState().isBlocked(u.id));
      setResults(filtered);
      setFailed(!!error || !data);
      setSearched(true);
    } catch (e) {
      console.log('[GlobalSearch] search exception |', e);
      reportError(e, {
        flow: 'search',
        action: 'searchProfiles',
        extra: { queryLength: value.length },
      });
      setResults([]);
      setFailed(true);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleChange = useCallback(
    (value: string) => {
      setQuery(value);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!value.trim()) {
        setResults([]);
        setSearched(false);
        setFailed(false);
        return;
      }
      debounceRef.current = setTimeout(() => void runSearch(value), WAIT.search);
    },
    [runSearch]
  );

  if (!visible) return null;

  return (
    <Animated.View style={[styles.root, { opacity: fadeAnim }]} {...dismissPan.panHandlers}>
      {/* Full-screen frosted glass background */}
      <BlurView intensity={BLUR_INTENSITY.i35} tint={tint} style={StyleSheet.absoluteFill} />

      {/* Subtle colour wash on top of blur */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: dark
              ? withAlpha(COLORS.inkSoft, ALPHA.a25)
              : withAlpha(COLORS.paper, ALPHA.a25),
          },
        ]}
        pointerEvents="none"
      />

      {/* Tap backdrop to dismiss. Hidden from screen readers: the Cancel button does the same. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        onPress={() => {
          Keyboard.dismiss();
          onClose();
        }}
      />

      <View style={styles.content} pointerEvents="box-none">
        <Animated.View
          style={{ paddingTop: insets.top + SPACE.s8, transform: [{ translateY: slideAnim }] }}
        >
          {/* Search bar row */}
          <View style={styles.barRow}>
            <View style={[styles.pill, { backgroundColor: inputBg }]}>
              <View style={styles.magnify}>
                <SearchIcon size={ICON_SIZE.i16} color={muted} />
              </View>
              <TextInput
                ref={inputRef}
                style={[styles.input, { color: text }]}
                placeholder="Name or @username"
                placeholderTextColor={muted}
                value={query}
                onChangeText={handleChange}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                enablesReturnKeyAutomatically
                clearButtonMode="while-editing"
                accessibilityLabel="Search people"
              />
            </View>
            <Pressable
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Cancel search"
              hitSlop={{ top: OFFSET.o8, bottom: OFFSET.o8, left: OFFSET.o8, right: OFFSET.o8 }}
            >
              <Text style={[styles.cancelText, { color: text }]}>Cancel</Text>
            </Pressable>
          </View>

          {/* Divider */}
          <View
            style={[
              styles.divider,
              {
                backgroundColor: dark
                  ? withAlpha(COLORS.offWhite, ALPHA.a10)
                  : withAlpha(COLORS.offBlack, ALPHA.a08),
              },
            ]}
          />

          {/* Results */}
          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={muted} />
            </View>
          ) : searched && failed && results.length === 0 ? (
            <View style={styles.centered}>
              <Text style={[styles.emptyText, { color: text }]}>
                Search isn’t working right now.
              </Text>
              <Text style={[styles.hintText, { color: muted }]}>
                Check your connection and try again.
              </Text>
              <Pressable
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
                onPress={() => void runSearch(query)}
                accessibilityRole="button"
              >
                <Text style={styles.retryBtnText}>Try again</Text>
              </Pressable>
            </View>
          ) : searched && results.length === 0 ? (
            <View style={styles.centered}>
              <Text style={[styles.emptyText, { color: text }]}>
                No one called “{query.trim()}” on Mahi yet.
              </Text>
              <Text style={[styles.hintText, { color: muted }]}>Not on Mahi yet? Invite them.</Text>
              <Pressable
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
                onPress={() => {
                  if (inviting) return;
                  setInviting(true);
                  void inviteAMate().finally(() => setInviting(false));
                }}
                disabled={inviting}
                accessibilityRole="button"
                accessibilityHint="Makes a link to share. When they join, you’ll follow each other."
                accessibilityState={{ busy: inviting }}
              >
                {inviting ? (
                  <ActivityIndicator color={COLORS.offBlack} />
                ) : (
                  <Text style={styles.retryBtnText}>{INVITE_BUTTON}</Text>
                )}
              </Pressable>
            </View>
          ) : !searched && emptyView === 'loading' ? (
            <View style={styles.centered}>
              <ActivityIndicator color={muted} accessibilityLabel="Loading recent searches" />
            </View>
          ) : !searched && emptyView === 'recent' ? (
            <FlatList
              data={recent}
              keyExtractor={(item) => item.id}
              ListHeaderComponent={
                <View style={styles.recentHeader}>
                  <Text style={[styles.recentTitle, { color: text }]} accessibilityRole="header">
                    Recent
                  </Text>
                  <Pressable
                    style={({ pressed }) => pressed && styles.pressed}
                    onPress={confirmClearRecent}
                    hitSlop={OFFSET.o8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear all recent searches"
                  >
                    <Text style={[styles.clearText, { color: text }]}>Clear all</Text>
                  </Pressable>
                </View>
              }
              renderItem={({ item }) => (
                <UserRow
                  item={item}
                  dark={dark}
                  onPress={() => openFromSearch(item.id)}
                  onRemove={() => removeRecent(item.id)}
                />
              )}
              automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.list}
              style={{ maxHeight: windowHeight * LAYOUT.searchResultsHeight }}
            />
          ) : !searched ? (
            <View style={styles.centered}>
              <Text style={[styles.hintText, { color: muted }]}>
                Find friends on Mahi. Follow each other and you can tag each other.
              </Text>
            </View>
          ) : (
            <FlatList
              data={results}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <UserRow
                  item={item}
                  dark={dark}
                  onPress={() => {
                    if (item.id === currentUserId) {
                      // Your own row goes to your Profile page.
                      Keyboard.dismiss();
                      if (onOpenOwnProfile) onOpenOwnProfile();
                      else onClose();
                      return;
                    }
                    openFromSearch(item.id);
                  }}
                />
              )}
              // Rows that run under the keyboard stay reachable by scrolling.
              automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.list}
              style={{ maxHeight: windowHeight * LAYOUT.searchResultsHeight }}
            />
          )}
        </Animated.View>
      </View>

      {/* Full-screen profile — shown when a search result is tapped */}
      {profileUserId ? (
        <UserProfileScreen
          key={profileUserId}
          userId={profileUserId}
          onBack={() => {
            setProfileUserId(null);
            // Back from a profile: the list is read again, so they show at the top.
            if (recentOn) void loadRecent();
          }}
          dark={dark}
        />
      ) : null}
      {inviteSheet}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: ALPHA.a70,
  },
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: LAYER.overlay,
  },
  content: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.s16,
    paddingBottom: SPACE.s14,
    gap: SPACE.s10,
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s16,
    paddingVertical: Platform.OS === 'ios' ? SPACE.s12 : SPACE.s9,
    // Subtle inner border for glass feel
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: withAlpha(COLORS.white, ALPHA.a25),
  },
  magnify: {
    marginRight: SPACE.s8,
  },
  input: {
    ...FIELD_TEXT,
    flex: 1,
  },
  cancelBtn: {
    paddingVertical: SPACE.s8,
    paddingHorizontal: SPACE.s4,
  },
  cancelText: {
    ...TYPOGRAPHY.label,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: SPACE.s16,
    marginBottom: SPACE.s4,
  },
  list: {
    paddingHorizontal: SPACE.s20,
    paddingTop: SPACE.s8,
    paddingBottom: SPACE.s24,
  },
  centered: {
    alignItems: 'center',
    paddingTop: SPACE.s48,
    paddingHorizontal: SPACE.s24,
  },
  emptyText: {
    ...TYPOGRAPHY.h3,
    textAlign: 'center',
    marginBottom: SPACE.s8,
  },
  hintText: {
    ...TYPOGRAPHY.small,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.pill,
    minHeight: SIZE.z44,
    justifyContent: 'center',
    paddingHorizontal: SPACE.s24,
    marginTop: SPACE.s16,
  },
  retryBtnText: {
    ...TYPOGRAPHY.pillLabel,
    color: COLORS.offBlack,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.r20,
    paddingHorizontal: SPACE.s14,
    paddingVertical: SPACE.s12,
    gap: SPACE.s12,
    marginBottom: SPACE.s8,
  },
  rowText: {
    flex: 1,
    gap: SPACE.s2,
  },
  name: {
    ...TYPOGRAPHY.bodyStrong,
  },
  handle: {
    ...TYPOGRAPHY.caption,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: SPACE.s8,
  },
  recentTitle: {
    ...TYPOGRAPHY.sectionHeader,
  },
  clearText: {
    ...TYPOGRAPHY.label,
  },
  removeBtn: {
    minWidth: SIZE.z44,
    minHeight: SIZE.z44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -SPACE.s12,
  },
  removeText: {
    ...GLYPH.icon,
  },
});
