/**
 * Android's tab bar waits for its Material icons to be drawn into images, then shows. If drawing
 * takes too long (NATIVE_ICONS.tabWaitMs) or never finishes, it shows with titles only instead, so
 * the app is never stuck on a blank screen. Whichever comes first wins: the bar never swaps after.
 */
export type TabIconEvent<S> = { kind: 'ready'; icons: S } | { kind: 'timeout'; titlesOnly: S };

/** The icons the bar shows after this event (null: still waiting). */
export function nextTabIcons<S>(current: S | null, event: TabIconEvent<S>): S {
  if (current) return current;
  return event.kind === 'ready' ? event.icons : event.titlesOnly;
}
