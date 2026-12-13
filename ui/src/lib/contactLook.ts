/**
 * One look at who in your contacts is on Mahi, shared by "Find friends in your contacts"
 * (src/components/FindMatesSheet.tsx) and the setup screen "You might know them"
 * (src/onboarding/steps/MatesStep.tsx). The phone's contacts are read fresh, only SHA-256 hashes
 * of numbers and emails go to the server (src/lib/contactMatch.ts has the rules), and nothing is
 * kept on the phone: each open makes a new look.
 *
 * The server's follow state for the people found is handed to the follow store, so each Follow
 * button starts from it.
 */
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { matchContacts } from '@/api/contacts';
import { readDeviceContacts } from '@/lib/contactsModule';
import {
  buildMatchPlan,
  isMatchRefusal,
  type DeviceContact,
  type MatchedAccount,
} from '@/lib/contactMatch';
import { useFollowStore } from '@/store/followStore';
import { reportError } from '@/lib/sentry';
import { track } from '@/lib/analytics';

export type ContactLook =
  | {
      kind: 'found';
      contacts: DeviceContact[];
      matches: MatchedAccount[];
      /** Which contacts each hash came from (the name a match has in your contacts). */
      contactIdsByHash: Record<string, string[]>;
    }
  /** message: the server's words ('' when the phone couldn't be read). */
  | { kind: 'failed'; message: string };

export async function lookUpContacts(): Promise<ContactLook> {
  try {
    const list = await readDeviceContacts();
    if (!list) throw new Error('expo-contacts is not in this build');
    const plan = await buildMatchPlan(list, (v) =>
      digestStringAsync(CryptoDigestAlgorithm.SHA256, v)
    );
    const byId = new Map<string, MatchedAccount>();
    for (const batch of plan.batches) {
      const { data, error } = await matchContacts(batch);
      if (error || !data) {
        const message = error?.message ?? '';
        if (!isMatchRefusal(message)) {
          reportError(error ?? new Error('match_contacts returned no data'), {
            flow: 'contacts',
            action: 'matchContacts',
            extra: { rpc: 'match_contacts', hashes: batch.length },
          });
        }
        return { kind: 'failed', message };
      }
      for (const m of data) {
        const seen = byId.get(m.id);
        byId.set(
          m.id,
          seen ? { ...m, matched_hashes: [...seen.matched_hashes, ...m.matched_hashes] } : m
        );
      }
    }
    const found = [...byId.values()];
    // The server's follow state is the truth for these people; the follow button starts from it.
    useFollowStore.setState((s) => ({
      followingByMe: {
        ...s.followingByMe,
        ...Object.fromEntries(found.map((m) => [m.id, m.is_following])),
      },
      followsMe: {
        ...s.followsMe,
        ...Object.fromEntries(found.map((m) => [m.id, m.follows_you])),
      },
      requestedByMe: {
        ...s.requestedByMe,
        ...Object.fromEntries(found.map((m) => [m.id, m.requested === true])),
      },
      privateById: {
        ...s.privateById,
        ...Object.fromEntries(found.map((m) => [m.id, m.is_private === true])),
      },
    }));
    track('contacts_matched', { count_on_mahi: found.length, count_total: list.length });
    return {
      kind: 'found',
      contacts: list,
      matches: found,
      contactIdsByHash: plan.contactIdsByHash,
    };
  } catch (e) {
    reportError(e, { flow: 'contacts', action: 'readContacts' });
    return { kind: 'failed', message: '' };
  }
}
