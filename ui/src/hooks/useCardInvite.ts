/**
 * Your personal invite link, for the Mahi card and the setup's share screen (owner, 2026-12-13;
 * decision #292): one link a whole group chat can join from, up to a cap. Read fresh each time,
 * never kept on the phone (it can fill up or be cancelled). It waits for the account's profile:
 * the server needs that row, which can land a moment after sign-up.
 */
import { useCallback, useEffect, useState } from 'react';
import { getPersonalInvite } from '@/api/invites';
import type { MateInvite } from '@/api/tagSlots';
import { inviteUrl } from '@/lib/inviteLink';
import { mateInviteErrorText } from '@/lib/tagSlots';
import { reportError } from '@/lib/sentry';
import { useToastStore } from '@/store/toastStore';
import { useUserStore } from '@/store/userStore';

export interface CardInvite {
  link: MateInvite | null;
  /** The link to show and send (`togethermahi.com/i/<username>/<code>`), once both are known. */
  url: string | null;
  /** The link couldn't be made (a toast said why). */
  failed: boolean;
  retry: () => void;
  /** Your account is private: people who join follow you by request. */
  isPrivate: boolean;
}

export function useCardInvite(): CardInvite {
  const profileId = useUserStore((s) => s.profile?.id ?? null);
  const username = useUserStore((s) => s.profile?.username ?? null);
  const isPrivate = useUserStore((s) => s.profile?.is_private ?? false);
  const [link, setLink] = useState<MateInvite | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!profileId) return;
    let live = true;
    void (async () => {
      const { data, error } = await getPersonalInvite();
      if (!live) return;
      if (error || !data) {
        reportError(error ?? new Error('get_personal_invite returned no data'), {
          flow: 'invites',
          action: 'loadCardInvite',
          level: 'warning',
          extra: { rpc: 'get_personal_invite' },
        });
        useToastStore.getState().show(mateInviteErrorText(error?.message ?? ''));
      }
      setLink(data);
      setFailed(!data);
    })();
    return () => {
      live = false;
    };
  }, [attempt, profileId]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  // Drawn once the username is in too, so the code never changes under someone's camera.
  const url = link && username ? (inviteUrl(username, link.code) ?? link.url) : null;
  return { link, url, failed, retry, isPrivate };
}
