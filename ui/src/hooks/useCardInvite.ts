/**
 * The mate invite link the Mahi card shows (owner, 2026-12-13): read fresh each time the card
 * opens, never kept on the phone (invites run out and can be cancelled). A waiting link that never
 * went anywhere is shown again (`cardInvite`), else a new one is made. Anyone can scan the card, so
 * a link it showed is never taken back when it closes.
 */
import { useCallback, useEffect, useState } from 'react';
import { getMyInvites } from '@/api/invites';
import type { MateInvite } from '@/api/tagSlots';
import { makeMateLink } from '@/lib/inviteAMate';
import { inviteUrl } from '@/lib/inviteLink';
import { cardInvite } from '@/lib/myInvites';
import { reportError } from '@/lib/sentry';
import { useUserStore } from '@/store/userStore';

export interface CardInvite {
  link: MateInvite | null;
  /** The link to show and send (`togethermahi.com/i/<username>/<code>`), once both are known. */
  url: string | null;
  /** The link couldn't be made (a toast said why). */
  failed: boolean;
  retry: () => void;
}

export function useCardInvite(): CardInvite {
  const username = useUserStore((s) => s.profile?.username ?? null);
  const [link, setLink] = useState<MateInvite | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await getMyInvites();
      if (error) {
        reportError(error, {
          flow: 'invites',
          action: 'loadCardInvite',
          level: 'warning',
          extra: { rpc: 'get_my_invites' },
        });
      }
      const made = (data ? cardInvite(data) : null) ?? (await makeMateLink());
      if (!live) return;
      setLink(made);
      setFailed(made == null);
    })();
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  // Drawn once the username is in too, so the code never changes under someone's camera.
  const url = link && username ? (inviteUrl(username, link.code) ?? link.url) : null;
  return { link, url, failed, retry };
}
