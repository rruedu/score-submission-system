export interface Clock {
  now(): Date;
}

export interface CryptoProvider {
  sha256Hex(input: string): string;
  randomHex(byteLength: number): string;
  randomId(): string;
}
