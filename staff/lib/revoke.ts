// Ending a session on Supabase Auth, not just clearing the cookies. Logout needs a live access
// token, but an idle sign-out comes 30 minutes or more after the last one was issued, when it has
// usually ended; then the refresh token is swapped for a new pair first and that is used, so the
// session (and its refresh token) dies on the server. Scope "local" ends this session only, not the
// staff member's other devices. No packages, so node's test runner checks it (revoke.test.ts).

import { tokenExpiresSoon } from './guard.ts';

export type AuthTarget = { url: string; key: string; fetch?: typeof fetch; nowSeconds?: number };

/** True when Auth confirmed the session ended. Never throws. */
export async function endSession(
  tokens: { access?: string; refresh?: string },
  { url, key, fetch: fetchFn = fetch, nowSeconds }: AuthTarget,
): Promise<boolean> {
  const logout = async (access: string) => {
    const res = await fetchFn(`${url}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${access}` },
    });
    return res.status;
  };
  const refreshed = async (): Promise<string | null> => {
    if (!tokens.refresh) return null;
    const res = await fetchFn(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: tokens.refresh }),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
    return typeof body?.access_token === 'string' ? body.access_token : null;
  };

  try {
    const { access } = tokens;
    if (access && !tokenExpiresSoon(access, nowSeconds)) {
      const status = await logout(access);
      if (status !== 401 && status !== 403) return status >= 200 && status < 300;
    }
    const fresh = await refreshed();
    if (!fresh) return false;
    const status = await logout(fresh);
    return status >= 200 && status < 300;
  } catch {
    return false;
  }
}
