/**
 * The pages both app stores ask for, and the one address people write to. Every page and the
 * footer read these, so the address is typed once (tests: scripts/store-pages.test.mjs).
 */
export const SUPPORT_EMAIL = 'info@togethermahi.com';

/** The company behind Mahi (owner, 2026-12-12), shown in the privacy policy and terms. */
export const COMPANY = {
  name: 'MAHI TECHNOLOGY LTD',
  number: '16825621',
  address: '64 Sutherland Grove, London, SW18 5QW, United Kingdom',
} as const;

/** When the privacy policy and terms took effect. */
export const EFFECTIVE_DATE = '13 December 2026';

export const STORE_PAGES = [
  { href: '/privacy/', label: 'Privacy', title: 'Privacy policy' },
  { href: '/terms/', label: 'Terms', title: 'Terms of use' },
  { href: '/support/', label: 'Support', title: 'Support' },
  { href: '/delete-account/', label: 'Delete account', title: 'Delete your Mahi account' },
] as const;

export type StorePageHref = (typeof STORE_PAGES)[number]['href'];

export function storePage(href: StorePageHref) {
  const page = STORE_PAGES.find((p) => p.href === href);
  if (!page) throw new Error(`Unknown page ${href}`);
  return page;
}
