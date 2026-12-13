/**
 * expo-crypto for the node test harness (jest.config.js): the real package is a native module the
 * harness can't load. Node's own randomUUID and hashing give the same results (a digest is
 * lower-case hex, as expo-crypto's default). A test that needs fixed ids still mocks expo-crypto
 * itself.
 */
import { createHash } from 'node:crypto';

export { randomUUID } from 'node:crypto';

export enum CryptoDigestAlgorithm {
  SHA256 = 'SHA-256',
}

export async function digestStringAsync(
  algorithm: CryptoDigestAlgorithm,
  data: string
): Promise<string> {
  if (algorithm !== CryptoDigestAlgorithm.SHA256) throw new Error(`stub: ${algorithm}`);
  return createHash('sha256').update(data, 'utf8').digest('hex');
}
