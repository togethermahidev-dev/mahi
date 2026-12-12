// The pages both app stores ask for: privacy, terms, support and account deletion. Each has its
// page, its heading and a link in the footer; the built site (web/out) has them as plain pages
// that search engines may list.
// Run: pnpm --filter ./web test   (node --test). The web/out checks run after `pnpm --filter ./web build`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COMPANY, EFFECTIVE_DATE, STORE_PAGES, SUPPORT_EMAIL } from '../app/_lib/contact.ts';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(file(path), 'utf8');

test('the four store pages, in footer order', () => {
  assert.deepEqual(
    STORE_PAGES.map((p) => p.href),
    ['/privacy/', '/terms/', '/support/', '/delete-account/']
  );
  assert.equal(SUPPORT_EMAIL, 'info@togethermahi.com');
  assert.equal(EFFECTIVE_DATE, '13 December 2026');
});

for (const page of STORE_PAGES) {
  test(`${page.href} has a page with its heading`, () => {
    const source = read(`../app${page.href}page.tsx`);
    assert.match(source, new RegExp(`<LegalPage\\s+href="${page.href}"`));
    assert.match(source, new RegExp(`legalMetadata\\(\\s*'${page.href}'`));
  });
}

test('the shared layout shows the page title as the one heading', () => {
  const layout = read('../app/_components/LegalPage.tsx');
  assert.match(layout, /<h1[^>]*>\{storePage\(href\)\.title\}<\/h1>/);
});

test('privacy and terms show the effective date; the others do not need one', () => {
  for (const href of ['/privacy/', '/terms/']) {
    assert.match(read(`../app${href}page.tsx`), /effective/);
  }
});

test('the footer links to every store page', () => {
  const footer = read('../app/_components/SiteFooter.tsx');
  assert.match(footer, /STORE_PAGES\.map/);
  assert.match(footer, /href=\{page\.href\}/);
});

test('the support address is typed once, in the contact file', () => {
  for (const page of STORE_PAGES) {
    assert.doesNotMatch(read(`../app${page.href}page.tsx`), /@togethermahi\.com/);
  }
});

// Owner, 2026-12-12: the company behind Mahi, typed once and shown in the privacy policy and terms.
test('the company details are typed once and shown on privacy and terms', () => {
  assert.deepEqual(COMPANY, {
    name: 'MAHI TECHNOLOGY LTD',
    number: '16825621',
    address: '64 Sutherland Grove, London, SW18 5QW, United Kingdom',
  });
  for (const href of ['/privacy/', '/terms/']) {
    const source = read(`../app${href}page.tsx`);
    assert.match(source, /COMPANY\.name/);
    assert.match(source, /COMPANY\.number/);
    assert.match(source, /COMPANY\.address/);
    assert.doesNotMatch(source, /MAHI TECHNOLOGY|16825621|Sutherland/);
  }
});

// Owner, 2026-12-12: Mahi is offered in the UK only, so the pages name UK law, not EU law.
test('privacy and terms speak of UK law only', () => {
  for (const href of ['/privacy/', '/terms/']) {
    assert.doesNotMatch(read(`../app${href}page.tsx`), /\bEU\b|European/);
  }
});

// Owner, 2026-12-12: a report is kept for 2 years after it is closed, then deleted.
test('the privacy policy says how long reports are kept', () => {
  assert.match(read('../app/privacy/page.tsx'), /Reports are deleted 2 years after they are closed/);
});

const built = existsSync(file('../out/index.html'));

test('the built site has each page with its heading and the footer links', { skip: !built && 'no build in web/out' }, () => {
  for (const page of [{ href: '/' }, ...STORE_PAGES]) {
    const html = read(`../out${page.href}index.html`);
    if (page.title) {
      assert.match(html, new RegExp(`<h1[^>]*>${page.title}</h1>`), page.href);
      assert.doesNotMatch(html, /noindex/, page.href);
      assert.match(html, /mailto:info@togethermahi\.com/, page.href);
    }
    for (const link of STORE_PAGES) {
      assert.match(html, new RegExp(`<a[^>]*href="${link.href}"[^>]*>${link.label}</a>`), `${page.href} → ${link.href}`);
    }
  }
});
