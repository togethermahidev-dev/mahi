'use client';

// Signs staff out when the portal is left alone, on the page itself (the server also does it on
// the next request, proxy.ts):
//   - 30 minutes with nothing done (no tap, key or scroll) → signed out, the sign-in page says why.
//     While someone is using the page it tells the server at most every 5 minutes (/keepalive), so
//     reading a long report without clicking doesn't count as idle.
//   - As an installed web app (saved to a home screen): the moment it leaves the screen
//     (backgrounded, locked, swiped away) the session is ended, and when it shows again it loads
//     the sign-in page fresh.
// The session cookies are httpOnly, so the page can't wipe them itself: it posts to /signout,
// which ends the session on Supabase too. keepalive lets that request finish even when the phone
// freezes the page straight after hiding it. Only inside the portal's pages (never the sign-in or
// code step, where staff leave the app to read their authenticator code).

import { useEffect } from 'react';
import { IDLE_MS, shouldPing } from '@/lib/idle';

function isInstalledApp(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function endSession(reason: '' | 'idle'): Promise<unknown> {
  return fetch(reason ? `/signout?reason=${reason}` : '/signout', {
    method: 'POST',
    keepalive: true,
    credentials: 'same-origin',
    redirect: 'manual',
  }).catch(() => null);
}

export function StaffLock() {
  useEffect(() => {
    const installed = isInstalledApp();
    let lastActive = Date.now();
    let lastPing = Date.now();
    let locked = false;

    const signOutIdle = () => {
      if (locked) return;
      locked = true;
      void endSession('idle').finally(() => location.replace('/login?reason=idle'));
    };

    const onActivity = () => {
      if (locked) return;
      const now = Date.now();
      if (now - lastActive > IDLE_MS) return signOutIdle();
      lastActive = now;
      if (shouldPing(lastPing, now)) {
        lastPing = now;
        void fetch('/keepalive', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (installed && !locked) {
          locked = true;
          void endSession('');
        }
        return;
      }
      // A full load, so nothing from a signed-in page can show again.
      if (locked) location.replace('/login');
      else if (Date.now() - lastActive > IDLE_MS) signOutIdle();
    };

    const timer = window.setInterval(() => {
      if (Date.now() - lastActive > IDLE_MS) signOutIdle();
    }, 30_000);
    const events = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, onActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onVisibility);

    return () => {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onVisibility);
    };
  }, []);

  return null;
}
