'use client';

import { appProfileLink, profileFromPath } from '../_lib/links';
import {
  GetMahiButton,
  LandingShell,
  secondaryButton,
  useCountPageOpen,
  usePathname,
} from '../_components/LinkLanding';

// Shows only the username in the link itself: nothing about the person is read, so a private
// account looks the same as a public one here. Profiles open in the app.
export function ProfileLanding() {
  useCountPageOpen('profile');
  const path = usePathname();
  const username = path === null ? null : profileFromPath(path);

  return (
    <LandingShell>
      <h1 className="text-f28 leading-l38 font-medium text-ink-deep">
        {username ? `See @${username} on Mahi` : 'See this profile on Mahi'}
      </h1>
      <p className="text-f16 leading-l24 text-ios-grey-dark">
        Profiles on Mahi open in the app. Get Mahi to follow friends and keep each other going.
      </p>
      <GetMahiButton />
      {username ? (
        <a href={appProfileLink(username)} className={secondaryButton}>
          Open in Mahi
        </a>
      ) : null}
    </LandingShell>
  );
}
