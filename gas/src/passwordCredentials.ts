import type { CryptoProvider } from './ports.js';

export interface PasswordCredential {
  salt: string;
  passwordHash: string;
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

export function hashPassword(
  crypto: CryptoProvider,
  salt: string,
  password: string,
): string {
  return crypto.sha256Hex(`${salt}:${password}`);
}

export function mintPasswordCredential(
  crypto: CryptoProvider,
  password: string,
): PasswordCredential {
  const salt = crypto.randomHex(16);
  return {
    salt,
    passwordHash: hashPassword(crypto, salt, password),
  };
}

export function verifyPasswordCredential(
  crypto: CryptoProvider,
  stored: PasswordCredential | undefined,
  candidatePassword: string,
): boolean {
  const expectedHash = hashPassword(
    crypto,
    stored?.salt ?? '',
    candidatePassword,
  );
  const storedHash = stored?.passwordHash ?? '';
  if (!storedHash) {
    return false;
  }
  return timingSafeEqualStrings(expectedHash, storedHash);
}
