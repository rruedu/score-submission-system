import nodeCrypto from 'node:crypto';
import type { AccountRole, ApiClient } from '@shared/index.js';
import { createBackend } from '@gas/backend.js';
import { hashPassword } from '@gas/context.js';
import type { Clock, CryptoProvider } from '@gas/ports.js';
import { handleAction, type ActionEnvelope } from '@gas/router.js';
import {
  INITIAL_WORKBOOK_SHEETS,
  SHEET_HEADERS,
  createInMemorySheetStore,
} from '@gas/sheetStore.js';
import { createHttpApiClient } from '../src/api/httpApiClient.js';

export interface SeedAccount {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: AccountRole;
  active?: boolean;
}

export interface TestApiClientOptions {
  now?: () => number;
}

function createTestCrypto(): CryptoProvider {
  let idCounter = 0;
  return {
    sha256Hex(input: string) {
      return nodeCrypto.createHash('sha256').update(input, 'utf8').digest('hex');
    },
    hmacSha256Hex(secret: string, input: string) {
      return nodeCrypto
        .createHmac('sha256', secret)
        .update(input, 'utf8')
        .digest('hex');
    },
    randomHex(byteLength: number) {
      return nodeCrypto.randomBytes(byteLength).toString('hex');
    },
    randomId() {
      idCounter += 1;
      return `id_${idCounter}_${nodeCrypto.randomBytes(4).toString('hex')}`;
    },
  };
}

/**
 * In-process test adapter that routes frontend tests through the real
 * HttpApiClient, shared action decoders, GAS router, and GAS backend
 * backed by InMemorySheetStore.
 */
export function createTestApiClient(
  seedAccounts: readonly SeedAccount[] = [],
  options: TestApiClientOptions = {},
): ApiClient {
  const now = options.now ?? (() => Date.now());
  const clock: Clock = {
    now: () => new Date(now()),
  };
  const crypto = createTestCrypto();
  const store = createInMemorySheetStore();

  for (const sheetName of INITIAL_WORKBOOK_SHEETS) {
    store.ensureSheet(sheetName, SHEET_HEADERS[sheetName]);
  }

  if (seedAccounts.length > 0) {
    const nowIso = clock.now().toISOString();
    store.appendRows(
      'Users',
      seedAccounts.map((account) => {
        const salt = crypto.randomHex(16);
        return {
          user_id: account.id,
          username: account.username.trim(),
          salt,
          password_hash: hashPassword(crypto, salt, account.password),
          full_name: account.fullName.trim(),
          role: account.role,
          status: account.active === false ? 'disabled' : 'active',
          created_at: nowIso,
          updated_at: nowIso,
        };
      }),
    );
  }

  const backend = createBackend(store, crypto, clock);

  const inProcessFetch: typeof fetch = async (_input, init) => {
    const envelope = JSON.parse(String(init?.body ?? '{}')) as ActionEnvelope;
    const response = handleAction(backend, envelope);
    const wireJson = JSON.stringify(response);
    return {
      ok: true,
      status: 200,
      async json() {
        return JSON.parse(wireJson);
      },
    } as Response;
  };

  return createHttpApiClient('in-process://gas-webapp', inProcessFetch);
}
