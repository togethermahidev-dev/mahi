import type { Metadata } from 'next';
import { ProfileLanding } from './ProfileLanding';

// Every profile link (/u/<username>) lands here when Mahi isn't installed: Netlify serves this
// one page for all of them (netlify.toml). With Mahi on the phone, the link opens the app instead.
export const metadata: Metadata = {
  title: 'A profile on Mahi',
  robots: { index: false, follow: false },
};

export default function ProfilePage() {
  return <ProfileLanding />;
}
