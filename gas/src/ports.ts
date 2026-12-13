export interface Clock {
  now(): Date;
}

export interface CryptoProvider {
  sha256Hex(input: string): string;
  hmacSha256Hex(secret: string, input: string): string;
  randomHex(byteLength: number): string;
  randomId(): string;
}

export interface CacheStore {
  get(key: string): string | null;
  put(key: string, value: string, ttlSeconds: number): void;
  remove(key: string): void;
}

export interface SecretStore {
  getOrCreateSigningSecret(generate: () => string): string;
}

export function createInMemoryCacheStore(clock: Clock): CacheStore {
  const entries = new Map<string, { value: string; expiresAtMs: number }>();
  return {
    get(key: string): string | null {
      const entry = entries.get(key);
      if (!entry) {
        return null;
      }
      if (clock.now().getTime() >= entry.expiresAtMs) {
        entries.delete(key);
        return null;
      }
      return entry.value;
    },
    put(key: string, value: string, ttlSeconds: number): void {
      const expiresAtMs =
        clock.now().getTime() + Math.max(0, ttlSeconds) * 1000;
      entries.set(key, { value, expiresAtMs });
    },
    remove(key: string): void {
      entries.delete(key);
    },
  };
}

export function createInMemorySecretStore(initialSecret = ''): SecretStore {
  let secret = initialSecret;
  return {
    getOrCreateSigningSecret(generate: () => string): string {
      if (!secret) {
        secret = generate();
      }
      return secret;
    },
  };
}
