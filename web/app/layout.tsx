import type { Metadata, Viewport } from 'next';
import { Montserrat } from 'next/font/google';
import { COLORS } from '../../ui/src/constants/tokens';
import './globals.css';

// The app's one typeface, Montserrat (headings Medium). Family, weights and styles match
// ui/src/constants/fonts.ts (three weights, no italic); scripts/check-tokens.mjs fails the build
// if they drift.
const appFont = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal'],
  variable: '--font-app',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Mahi — join the waitlist',
  description:
    "Mahi is the fitness accountability app: your first workout needs no tags. After that, answer a friend's tag within 60 hours with any workout, pick 3 friends to hold accountable and earn Mahi points. Coming to iPhone and Android.",
};

export const viewport: Viewport = {
  themeColor: COLORS.paper,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB" className={appFont.variable}>
      <body suppressHydrationWarning className="min-h-dvh bg-paper font-sans text-ink-deep">{children}</body>
    </html>
  );
}
