import Link from 'next/link';
import { STORE_PAGES } from '../_lib/contact';

export function SiteFooter() {
  return (
    <footer className="border-t-w1 border-off-white">
      <div className="mx-auto flex max-w-z800 flex-col gap-s8 px-s24 py-s32 text-f14 leading-l20 text-ios-grey-dark md:flex-row md:justify-between">
        <p>© {new Date().getFullYear()} Mahi</p>
        <p>
          We&apos;ll only email you about Mahi: when it&apos;s ready, and about test versions if you
          ticked the box.
        </p>
      </div>
      <nav aria-label="Policies and help" className="mx-auto max-w-z800 px-s24 pb-s32">
        <ul className="flex flex-wrap gap-x-s16 gap-y-s8 text-f14 leading-l20">
          {STORE_PAGES.map((page) => (
            <li key={page.href}>
              <Link
                href={page.href}
                className="rounded-r4 text-ink-deep underline decoration-accent decoration-w2 underline-offset-o4 hover:decoration-ink-deep focus-visible:outline-solid focus-visible:outline-w2 focus-visible:outline-accent focus-visible:outline-offset-o3"
              >
                {page.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
