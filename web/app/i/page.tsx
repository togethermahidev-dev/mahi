import type { Metadata } from 'next';
import { APP_STORE_ID, SITE, appClipBanner } from '../_lib/links';
import { InviteLanding } from './InviteLanding';

const banner = appClipBanner(APP_STORE_ID);

// Every invite link (/i/<token>) lands here when Mahi isn't installed: Netlify serves this one
// page for all of them (netlify.toml) and it reads the token from the address. With Mahi on an
// iPhone, the link opens the app instead and this page is never seen.
export const metadata: Metadata = {
  title: "You're invited to Mahi",
  // What a chat shows under the link: these words and the picture in ./opengraph-image.tsx, at
  // its full address on the site.
  metadataBase: new URL(SITE),
  openGraph: {
    title: "You're invited to Mahi",
    description: 'Do your Mahi together and hold each other accountable.',
    siteName: 'Mahi',
  },
  robots: { index: false, follow: false },
  // Safari's App Clip banner, once Mahi has an App Store id (links.ts APP_STORE_ID).
  ...(banner ? { other: { 'apple-itunes-app': banner } } : {}),
};

export default function InvitePage() {
  return <InviteLanding />;
}
