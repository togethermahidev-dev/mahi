/**
 * The letter a profile picture shows when there is no photo: the first character of the name
 * (skipping spaces, an emoji kept whole), as a capital; a question mark when there is no name.
 */
export function avatarInitial(name: string | null | undefined): string {
  const first = Array.from((name ?? '').trim())[0];
  return first ? first.toUpperCase() : '?';
}
