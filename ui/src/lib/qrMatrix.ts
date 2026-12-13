/**
 * Your invite link as QR modules, for the Mahi card (src/lib/mahiCard.ts plans the drawing). The
 * strongest error correction (H: 30% may be covered) so the logo in the middle never stops it
 * reading. The qrcode package is plain JavaScript: nothing native to look for first.
 */
import { create } from 'qrcode';
import type { QrMatrix } from './mahiCard';

export function qrMatrix(text: string): QrMatrix {
  const { modules } = create(text, { errorCorrectionLevel: 'H' });
  return { size: modules.size, get: (row, col) => modules.get(row, col) };
}
