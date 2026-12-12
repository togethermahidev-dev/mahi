import type { Metadata } from 'next';
import { SUPPORT_EMAIL, storePage, type StorePageHref } from '../_lib/contact';
import { SITE } from '../_lib/links';
import { SiteFooter } from './SiteFooter';
import { Wordmark } from './Wordmark';

// One layout for the privacy, terms, support and delete-account pages: plain reading text,
// static and open to search engines.

export function legalMetadata(href: StorePageHref, description: string): Metadata {
  return {
    title: `${storePage(href).title} — Mahi`,
    description,
    alternates: { canonical: `${SITE}${href}` },
  };
}

export function LegalPage({
  href,
  effective,
  intro,
  children,
}: {
  href: StorePageHref;
  effective?: string;
  intro: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <main className="mx-auto flex max-w-z800 flex-col items-start gap-s24 px-s24 pt-s48 pb-s64 md:pt-s80 md:pb-s96">
        <Wordmark />
        <h1 className="mt-s8 text-f32 leading-l38 font-medium text-ink-deep">{storePage(href).title}</h1>
        {effective ? (
          <p className="text-f15 leading-l22 text-ios-grey-dark">Effective {effective}</p>
        ) : null}
        <p className="text-f17 leading-l28 text-ios-grey-dark">{intro}</p>
        <div className="flex w-full flex-col gap-s32">{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-s12">
      <h2 className="text-f22 leading-l28 font-medium text-ink-deep">{title}</h2>
      {children}
    </section>
  );
}

export function P({ children }: { children: React.ReactNode }) {
  return <p className="text-f16 leading-l24 text-ios-grey-dark">{children}</p>;
}

export function Items({ children }: { children: React.ReactNode }) {
  return (
    <ul className="flex list-disc flex-col gap-s8 pl-s20 text-f16 leading-l24 text-ios-grey-dark">
      {children}
    </ul>
  );
}

export function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="flex list-decimal flex-col gap-s8 pl-s20 text-f16 leading-l24 text-ios-grey-dark">
      {children}
    </ol>
  );
}

export const linkClass =
  'rounded-r4 font-semi-bold text-ink-deep underline decoration-accent decoration-w2 underline-offset-o4 hover:decoration-ink-deep focus-visible:outline-solid focus-visible:outline-w2 focus-visible:outline-accent focus-visible:outline-offset-o3';

export function Email({ subject }: { subject?: string }) {
  const href = `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return (
    <a href={href} className={linkClass}>
      {SUPPORT_EMAIL}
    </a>
  );
}
