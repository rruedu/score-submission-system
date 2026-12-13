import {
  ApiError,
  STUDENT_AUTH_LIMITS,
  type StudentSessionScope,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
import type { CryptoProvider } from './ports.js';
import type { SheetRow } from './sheetStore.js';

const TOKEN_PREFIX = 'st1';

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_DECODE_MAP = new Map<string, number>(
  Array.from(BASE64URL_ALPHABET).map((ch, idx) => [ch, idx]),
);

function utf8ToBytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let codePoint = str.charCodeAt(i);
    if (
      codePoint >= 0xd800 &&
      codePoint <= 0xdbff &&
      i + 1 < str.length
    ) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        codePoint =
          ((codePoint - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return bytes;
}

function bytesToUtf8(bytes: readonly number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i]!;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const cp = ((b0 & 0x1f) << 6) | (bytes[i + 1]! & 0x3f);
      out += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const cp =
        ((b0 & 0x0f) << 12) |
        ((bytes[i + 1]! & 0x3f) << 6) |
        (bytes[i + 2]! & 0x3f);
      out += String.fromCharCode(cp);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const cp =
        ((b0 & 0x07) << 18) |
        ((bytes[i + 1]! & 0x3f) << 12) |
        ((bytes[i + 2]! & 0x3f) << 6) |
        (bytes[i + 3]! & 0x3f);
      const offset = cp - 0x10000;
      out += String.fromCharCode(
        0xd800 + (offset >> 10),
        0xdc00 + (offset & 0x3ff),
      );
      i += 4;
    } else {
      throw new Error('Invalid UTF-8 sequence');
    }
  }
  return out;
}

function encodeBase64Url(text: string): string {
  const bytes = utf8ToBytes(text);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(triple >> 18) & 0x3f]!;
    out += BASE64URL_ALPHABET[(triple >> 12) & 0x3f]!;
    if (hasB1) {
      out += BASE64URL_ALPHABET[(triple >> 6) & 0x3f]!;
    }
    if (hasB2) {
      out += BASE64URL_ALPHABET[triple & 0x3f]!;
    }
  }
  return out;
}

function decodeBase64Url(encoded: string): string | null {
  if (!encoded || encoded.length % 4 === 1) {
    return null;
  }
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 4) {
    const c0 = BASE64URL_DECODE_MAP.get(encoded[i]!);
    const c1 = BASE64URL_DECODE_MAP.get(encoded[i + 1]!);
    const hasC2 = i + 2 < encoded.length;
    const hasC3 = i + 3 < encoded.length;
    const c2 = hasC2 ? BASE64URL_DECODE_MAP.get(encoded[i + 2]!) : 0;
    const c3 = hasC3 ? BASE64URL_DECODE_MAP.get(encoded[i + 3]!) : 0;
    if (
      c0 === undefined ||
      c1 === undefined ||
      c2 === undefined ||
      c3 === undefined
    ) {
      return null;
    }
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((triple >> 16) & 0xff);
    if (hasC2) {
      bytes.push((triple >> 8) & 0xff);
    }
    if (hasC3) {
      bytes.push(triple & 0xff);
    }
  }
  try {
    return bytesToUtf8(bytes);
  } catch {
    return null;
  }
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export interface StudentTokenClaims {
  sub: string;
  scope: StudentSessionScope;
  cv: string;
  iat: number;
  exp: number;
}

export function computeCredentialVersion(
  crypto: CryptoProvider,
  accountRow: SheetRow | undefined,
): string {
  if (!accountRow) {
    return '';
  }
  return crypto
    .sha256Hex(
      `${accountRow.password_updated_at ?? ''}:${accountRow.salt ?? ''}`,
    )
    .slice(0, 16);
}

function getSigningSecret(ctx: ServiceContext): string {
  return ctx.secrets.getOrCreateSigningSecret(() => ctx.crypto.randomHex(32));
}

export function signStudentToken(
  ctx: ServiceContext,
  studentCode: string,
  scope: StudentSessionScope,
  accountRow: SheetRow | undefined,
  nowMs: number,
): { token: string; expiresAt: string } {
  const exp = nowMs + STUDENT_AUTH_LIMITS.SESSION_DURATION_MS;
  const claims: StudentTokenClaims = {
    sub: studentCode,
    scope,
    cv: computeCredentialVersion(ctx.crypto, accountRow),
    iat: nowMs,
    exp,
  };
  const encodedPayload = encodeBase64Url(JSON.stringify(claims));
  const signingInput = `${TOKEN_PREFIX}.${encodedPayload}`;
  const signature = ctx.crypto.hmacSha256Hex(
    getSigningSecret(ctx),
    signingInput,
  );
  return {
    token: `${signingInput}.${signature}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function parseAndVerifyStudentToken(
  ctx: ServiceContext,
  rawToken: string,
): StudentTokenClaims {
  const trimmed = rawToken.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }
  const expectedSig = ctx.crypto.hmacSha256Hex(
    getSigningSecret(ctx),
    `${TOKEN_PREFIX}.${encodedPayload}`,
  );
  if (!timingSafeEqualStrings(providedSig, expectedSig)) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }

  const decoded = decodeBase64Url(encodedPayload);
  if (!decoded) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }
  let claims: StudentTokenClaims;
  try {
    claims = JSON.parse(decoded) as StudentTokenClaims;
  } catch {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }
  if (
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    (claims.scope !== 'active' && claims.scope !== 'must_change_password') ||
    typeof claims.cv !== 'string' ||
    typeof claims.exp !== 'number' ||
    !Number.isFinite(claims.exp)
  ) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันนักเรียนไม่ถูกต้องหรือหมดอายุ');
  }

  if (ctx.clock.now().getTime() >= claims.exp) {
    throw new ApiError(
      'UNAUTHORIZED',
      'เซสชันนักเรียนหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    );
  }
  return claims;
}
