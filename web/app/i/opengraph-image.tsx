import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { COLORS, SETUP_CARD } from '../../../ui/src/constants/tokens';
import { FONTS, FONT_FAMILY } from '../../../ui/src/constants/fonts';

// The picture a chat shows under an invite link (Messages, WhatsApp…): Mahi's icon and an
// invitation, in the app's colours and type. Drawn once when the site is built (a static file), so
// every invite link shares it; the app's share-link screen shows the same preview.

export const dynamic = 'force-static';
export const alt = 'You’re invited to Mahi';
export const size = { width: SETUP_CARD.og.width, height: SETUP_CARD.og.height };
export const contentType = 'image/png';

const TITLE = 'You’re invited to Mahi';
const LINE = 'Do your Mahi together and hold each other accountable.';
const SITE_NAME = 'togethermahi.com';

/** Each face the picture uses, and its weight in Google Fonts' terms (ui/src/constants/fonts.ts). */
const FACES = [
  { name: FONTS.medium, weight: 500 as const, text: TITLE },
  { name: FONTS.regular, weight: 400 as const, text: `${LINE}${SITE_NAME}` },
];

/**
 * One Montserrat face, cut down to the letters drawn, from Google Fonts (where the site's own
 * Montserrat comes from too). Null when it can't be fetched: the picture then uses a plain face.
 */
async function loadFace(weight: number, text: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=${FONT_FAMILY}:wght@${weight}&text=${encodeURIComponent(text)}`
    ).then((r) => (r.ok ? r.text() : ''));
    const src = /src: url\(([^)]+)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    if (!src) return null;
    const font = await fetch(src);
    return font.ok ? await font.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export default async function Image() {
  const icon = await readFile(join(process.cwd(), 'app', 'icon.png'), 'base64');
  const faces = await Promise.all(
    FACES.map(async (face) => ({ ...face, data: await loadFace(face.weight, face.text) }))
  );
  const fonts = faces.flatMap(({ name, weight, data }) =>
    data ? [{ name, data, weight, style: 'normal' as const }] : []
  );
  const face = (name: string) => (fonts.some((f) => f.name === name) ? name : undefined);

  return new ImageResponse(
    (
      <div
        style={{
          width: size.width,
          height: size.height,
          display: 'flex',
          alignItems: 'center',
          gap: SETUP_CARD.og.gap,
          padding: SETUP_CARD.og.gap,
          backgroundColor: COLORS.white,
          color: COLORS.inkDeep,
        }}
      >
        <img
          src={`data:image/png;base64,${icon}`}
          alt=""
          width={SETUP_CARD.og.tile}
          height={SETUP_CARD.og.tile}
          style={{ borderRadius: SETUP_CARD.og.radius }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: SETUP_CARD.og.line }}>
          <div style={{ fontFamily: face(FONTS.medium), fontSize: SETUP_CARD.og.title }}>{TITLE}</div>
          <div style={{ fontFamily: face(FONTS.regular), fontSize: SETUP_CARD.og.line }}>{LINE}</div>
          <div
            style={{
              fontFamily: face(FONTS.regular),
              fontSize: SETUP_CARD.og.line,
              color: COLORS.accentText,
            }}
          >
            {SITE_NAME}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts }
  );
}
