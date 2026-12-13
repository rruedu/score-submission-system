import crypto from 'node:crypto';
import type { Clock, CryptoProvider } from '../src/ports.js';

export function createTestClock(initialIso = '2026-12-12T10:00:00.000Z'): Clock & {
  advanceMinutes(minutes: number): void;
} {
  let currentMs = Date.parse(initialIso);
  return {
    now() {
      return new Date(currentMs);
    },
    advanceMinutes(minutes: number) {
      currentMs += minutes * 60_000;
    },
  };
}

export function createNodeCryptoProvider(): CryptoProvider {
  let idCounter = 0;
  return {
    sha256Hex(input: string) {
      return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
    },
    hmacSha256Hex(secret: string, input: string) {
      return crypto
        .createHmac('sha256', secret)
        .update(input, 'utf8')
        .digest('hex');
    },
    randomHex(byteLength: number) {
      return crypto.randomBytes(byteLength).toString('hex');
    },
    randomId() {
      idCounter += 1;
      return `id_${idCounter}_${crypto.randomBytes(4).toString('hex')}`;
    },
  };
}
