/**
 * The phone's own icons: Apple's (SF Symbols) on iPhone — needs build 11 — and Google's Material
 * Symbols on Android.
 *
 * Pure rules, unit-tested: when the app's drawn icons (src/components/ScreenIcons.tsx) swap to
 * the phone's, and which icon each one becomes. The native side (is the symbols module in this
 * build?) lives in `src/lib/symbolModule.ts`, kept apart so this stays testable under node.
 */
import type { AndroidSymbol, SymbolViewProps, SymbolWeight } from 'expo-symbols';

/** A valid SF Symbol name (checked by the type list that ships with expo-symbols). */
export type SFSymbolName = Extract<SymbolViewProps['name'], string>;

/** Every icon the app draws that can become the phone's own (ScreenIcons.tsx and the camera,
 * invite and profile icons). */
export type ScreenIconKey =
  | 'search'
  | 'camera'
  | 'feed'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'heart'
  | 'heartFilled'
  | 'video'
  | 'soundOn'
  | 'soundOff'
  | 'more'
  | 'emoji'
  | 'keyboard'
  | 'themeLight'
  | 'themeDark'
  | 'lock'
  | 'like'
  | 'comment'
  | 'messages'
  | 'flashOff'
  | 'flashOn'
  | 'flashAuto'
  | 'flipCamera'
  | 'share'
  | 'copy'
  | 'link'
  | 'invite'
  | 'info'
  | 'arrowUp'
  | 'avatar'
  | 'back'
  | 'close'
  | 'chevron'
  | 'mail'
  | 'thumbsUp'
  | 'tick';

/**
 * Each drawing's Apple icon. `null` keeps the drawing: the brand "echo" icons (a blue offset
 * layer behind, like the MAHI logo) and the medal with its count have no Apple match.
 */
export const SF_SYMBOLS: Record<ScreenIconKey, SFSymbolName | null> = {
  search: 'magnifyingglass',
  camera: 'camera',
  feed: 'text.alignleft', // three lines, the last shorter — same as the drawing
  profile: 'person',
  settings: 'gearshape',
  notifications: 'bell',
  heart: 'heart',
  heartFilled: 'heart.fill',
  video: 'video',
  soundOn: 'speaker.wave.2',
  soundOff: 'speaker.slash', // Apple's standard "muted" speaker
  more: 'ellipsis', // the '…' menu on posts and comments
  emoji: 'face.smiling', // the composers' emoji button
  keyboard: 'keyboard', // the same button while emoji is up: back to letters
  themeLight: 'sun.max', // Settings' light / dark switch, in light mode
  themeDark: 'moon', // …and in dark mode
  lock: 'lock', // the one padlock for every locked state (owner, 2026-10-08)
  like: null,
  comment: null,
  messages: null,
  flashOff: 'bolt.slash', // the camera's flash button: off…
  flashOn: 'bolt.fill', // …on (solid, as in the drawing, so it never reads as auto)…
  flashAuto: 'bolt.badge.a', // …auto
  flipCamera: 'arrow.triangle.2.circlepath.camera', // front / back camera
  share: 'square.and.arrow.up', // share sheet
  copy: 'doc.on.doc', // copied link
  link: 'link', // a plain invite link
  invite: 'person.badge.plus', // "Invite a friend" on the profile
  info: 'info.circle', // the points card's "i"
  arrowUp: 'arrow.up', // "Switch to camera" pill
  avatar: 'person.fill', // the empty profile photo
  back: 'chevron.left', // back out of a page
  close: 'xmark', // close a sheet
  chevron: 'chevron.right', // a row that opens a page
  mail: 'envelope.fill', // the setup's share-link screen
  thumbsUp: 'hand.thumbsup.fill', // sign-up's "Hold tight…" picture
  tick: 'checkmark', // the right code
};

/** A Material Symbol: its name and its character in the symbols font. */
export interface MaterialSymbol {
  name: AndroidSymbol;
  codepoint: number;
}

const m = (name: AndroidSymbol, codepoint: number): MaterialSymbol => ({ name, codepoint });

/**
 * Each drawing's Material icon on Android. The character is kept beside the name (the font map is
 * not exported by expo-symbols); a test checks every pair against it. `null` keeps the drawing:
 * the brand echo icons, and solid drawings the outline-only font can't match.
 */
export const MATERIAL_SYMBOLS: Record<ScreenIconKey, MaterialSymbol | null> = {
  search: m('search', 59574),
  camera: m('photo_camera', 58386),
  feed: m('format_align_left', 57910),
  profile: m('person', 59389),
  settings: m('settings', 59576),
  notifications: m('notifications', 59380),
  // The font has no filled heart, so both stay drawn: a like never switches style mid-tap.
  heart: null,
  heartFilled: null,
  video: m('videocam', 57419),
  soundOn: m('volume_up', 57424),
  soundOff: m('volume_off', 57423),
  more: m('more_horiz', 58835),
  emoji: m('mood', 59378),
  keyboard: m('keyboard', 58130),
  themeLight: m('light_mode', 58648),
  themeDark: m('dark_mode', 58652),
  lock: m('lock', 59543),
  like: null,
  comment: null,
  messages: null,
  flashOff: m('flash_off', 58342),
  flashOn: m('flash_on', 58343),
  flashAuto: m('flash_auto', 58341),
  flipCamera: m('cameraswitch', 61419),
  share: m('share', 59405),
  copy: m('content_copy', 57677),
  link: m('link', 57687),
  invite: m('person_add', 59390),
  info: m('info', 59534),
  arrowUp: m('arrow_upward', 58840),
  avatar: null, // a solid person: the font's is an outline, so the drawing stays
  back: m('arrow_back', 58820),
  close: m('close', 58829),
  chevron: m('chevron_right', 58828),
  mail: m('mail', 57688),
  thumbsUp: m('thumb_up', 59612),
  tick: m('check', 58826),
};

/** Line weight closest to the drawings' 1.8 stroke on a 24-unit grid. */
export const SF_SYMBOL_WEIGHT: SymbolWeight = 'regular';

/**
 * Apple's icons show only on iPhone, with the symbols native module in this build (build 11+).
 * OTA updates also reach build 10, which has no such module: there, and on Android, the app keeps
 * the drawings exactly.
 */
export function symbolsAvailable(platform: string, nativeModulePresent: boolean): boolean {
  return platform === 'ios' && nativeModulePresent;
}

/** The Apple icon to show for a drawing, or null to keep the drawing. */
export function sfSymbolFor(icon: ScreenIconKey, available: boolean): SFSymbolName | null {
  return available ? SF_SYMBOLS[icon] : null;
}

/**
 * Material icons show only on Android, with expo-font's native loader in this build (the icons are
 * a font shipped in the update). Without it, and on iPhone, the drawings stay.
 */
export function materialAvailable(platform: string, fontLoaderPresent: boolean): boolean {
  return platform === 'android' && fontLoaderPresent;
}

/** The Material character to show for a drawing, or null to keep the drawing. */
export function materialSymbolFor(icon: ScreenIconKey, available: boolean): string | null {
  const symbol = available ? MATERIAL_SYMBOLS[icon] : null;
  return symbol ? String.fromCharCode(symbol.codepoint) : null;
}
