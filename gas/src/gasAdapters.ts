import type {
  CacheStore,
  Clock,
  CryptoProvider,
  SecretStore,
} from './ports.js';
import {
  applyUpsertRows,
  findMissingHeaders,
  normalizeSheetRow,
  SHEET_HEADERS,
  type SheetName,
  type SheetRow,
  type SheetStore,
} from './sheetStore.js';

const LOCK_WAIT_MS = 30_000;

export function createGasSheetStore(spreadsheetId: string): SheetStore {
  let cachedSpreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet | null = null;
  let cachedSheetNames: SheetName[] | null = null;
  const sheetCache = new Map<SheetName, GoogleAppsScript.Spreadsheet.Sheet>();
  const tableCache = new Map<SheetName, { headers: string[]; rows: SheetRow[] }>();

  const getSpreadsheet = () => {
    if (!cachedSpreadsheet) {
      cachedSpreadsheet = spreadsheetId
        ? SpreadsheetApp.openById(spreadsheetId)
        : SpreadsheetApp.getActiveSpreadsheet();
    }
    return cachedSpreadsheet;
  };

  const getRequiredSheet = (name: SheetName) => {
    const cached = sheetCache.get(name);
    if (cached) {
      return cached;
    }
    const sheet = getSpreadsheet().getSheetByName(name);
    if (!sheet) {
      throw new Error(`Sheet "${name}" has not been initialized.`);
    }
    sheetCache.set(name, sheet);
    return sheet;
  };

  const readHeadersOnly = (
    name: SheetName,
    sheet: GoogleAppsScript.Spreadsheet.Sheet,
  ): string[] => {
    const cached = tableCache.get(name);
    if (cached) {
      return cached.headers;
    }
    const lastCol = sheet.getLastColumn();
    if (sheet.getLastRow() === 0 || lastCol === 0) {
      return [];
    }
    const rawHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0] ?? [];
    return rawHeaders.map((cell) => String(cell ?? '').trim());
  };

  const readHeadersAndRows = (
    name: SheetName,
    sheet: GoogleAppsScript.Spreadsheet.Sheet,
  ): { headers: string[]; rows: SheetRow[] } => {
    const cached = tableCache.get(name);
    if (cached) {
      return cached;
    }
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow === 0 || lastCol === 0) {
      const empty = { headers: [], rows: [] };
      tableCache.set(name, empty);
      return empty;
    }
    const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    const headers = (values[0] ?? []).map((cell) => String(cell ?? '').trim());
    const rows: SheetRow[] = [];

    for (let r = 1; r < values.length; r += 1) {
      const rawRow = values[r] ?? [];
      const rowObj: SheetRow = {};
      for (let c = 0; c < headers.length; c += 1) {
        const header = headers[c];
        if (header) {
          rowObj[header] = String(rawRow[c] ?? '');
        }
      }
      rows.push(rowObj);
    }

    const result = { headers, rows };
    tableCache.set(name, result);
    return result;
  };

  const serializeRows = (headers: readonly string[], rows: readonly SheetRow[]) =>
    rows.map((row) => headers.map((header) => String(row[header] ?? '')));

  const rewriteDataRows = (
    sheet: GoogleAppsScript.Spreadsheet.Sheet,
    headers: string[],
    rows: SheetRow[],
  ) => {
    const existingRows = sheet.getLastRow();
    if (existingRows > 1 && headers.length > 0) {
      sheet.getRange(2, 1, existingRows - 1, headers.length).clearContent();
    }
    if (rows.length === 0 || headers.length === 0) {
      return;
    }
    const matrix = serializeRows(headers, rows);
    const range = sheet.getRange(2, 1, matrix.length, headers.length);
    range.setNumberFormat('@');
    range.setValues(matrix);
  };

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      const lock = LockService.getScriptLock();
      lock.waitLock(LOCK_WAIT_MS);
      // Clear cached rows after acquiring lock so writes always see committed state.
      tableCache.clear();
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    },

    ensureSheet(name, headers) {
      const ss = getSpreadsheet();
      let sheet = sheetCache.get(name) ?? ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
        cachedSheetNames = null;
      }
      sheetCache.set(name, sheet);
      if (sheet.getLastRow() === 0 && headers.length > 0) {
        const headerRange = sheet.getRange(1, 1, 1, headers.length);
        headerRange.setNumberFormat('@');
        headerRange.setValues([[...headers]]);
        tableCache.set(name, { headers: [...headers], rows: [] });
        return;
      }
      if (headers.length > 0) {
        const existingHeaders = readHeadersOnly(name, sheet);
        const missing = findMissingHeaders(existingHeaders, headers);
        if (missing.length > 0) {
          const startCol = existingHeaders.length + 1;
          const range = sheet.getRange(1, startCol, 1, missing.length);
          range.setNumberFormat('@');
          range.setValues([missing]);
          const cached = tableCache.get(name);
          if (cached) {
            cached.headers = [...existingHeaders, ...missing];
            for (const row of cached.rows) {
              for (const col of missing) {
                if (!(col in row)) {
                  row[col] = '';
                }
              }
            }
          }
        }
      }
    },

    listSheets() {
      if (!cachedSheetNames) {
        cachedSheetNames = getSpreadsheet()
          .getSheets()
          .map((sheet) => sheet.getName() as SheetName);
      }
      return cachedSheetNames;
    },

    getRows(name) {
      const sheet = getRequiredSheet(name);
      return readHeadersAndRows(name, sheet).rows.map((row) => ({ ...row }));
    },

    getRowsOrEmpty(name) {
      const cachedSheet = sheetCache.get(name);
      if (cachedSheet) {
        return readHeadersAndRows(name, cachedSheet).rows.map((row) => ({
          ...row,
        }));
      }
      if (cachedSheetNames && !cachedSheetNames.includes(name)) {
        return [];
      }
      const sheet = getSpreadsheet().getSheetByName(name);
      if (!sheet) {
        return [];
      }
      sheetCache.set(name, sheet);
      return readHeadersAndRows(name, sheet).rows.map((row) => ({ ...row }));
    },

    appendRows(name, rows) {
      if (rows.length === 0) {
        return;
      }
      const sheet = getRequiredSheet(name);
      const headers = readHeadersOnly(name, sheet);
      const startRow = Math.max(sheet.getLastRow(), 1) + 1;
      const matrix = serializeRows(headers, rows);
      const range = sheet.getRange(startRow, 1, matrix.length, headers.length);
      range.setNumberFormat('@');
      range.setValues(matrix);
      const cached = tableCache.get(name);
      if (cached) {
        cached.rows.push(
          ...rows.map((row) => normalizeSheetRow(headers, row)),
        );
      }
    },

    updateRows(name, predicate, updater) {
      const sheet = getRequiredSheet(name);
      const { headers, rows } = readHeadersAndRows(name, sheet);
      let updatedCount = 0;
      const nextRows = rows.map((row) => {
        if (!predicate({ ...row })) {
          return row;
        }
        updatedCount += 1;
        return normalizeSheetRow(headers, updater({ ...row }));
      });
      if (updatedCount > 0) {
        rewriteDataRows(sheet, headers, nextRows);
        tableCache.set(name, { headers, rows: nextRows });
      }
      return updatedCount;
    },

    upsertRows(name, keyFields, entries, options) {
      if (entries.length === 0) {
        return;
      }
      store.ensureSheet(name, SHEET_HEADERS[name]);
      const sheet = getRequiredSheet(name);
      const { headers, rows } = readHeadersAndRows(name, sheet);
      const { nextRows, updatedCount, insertedRows } = applyUpsertRows(
        headers,
        rows,
        keyFields,
        entries,
        options,
      );
      if (updatedCount === 0) {
        if (insertedRows.length > 0) {
          store.appendRows(name, insertedRows);
        }
        return;
      }
      rewriteDataRows(sheet, headers, nextRows);
      tableCache.set(name, { headers, rows: nextRows });
    },

    deleteRows(name, predicate) {
      const sheet = getRequiredSheet(name);
      const { headers, rows } = readHeadersAndRows(name, sheet);
      const nextRows = rows.filter((row) => !predicate({ ...row }));
      const deletedCount = rows.length - nextRows.length;
      if (deletedCount > 0) {
        rewriteDataRows(sheet, headers, nextRows);
        tableCache.set(name, { headers, rows: nextRows });
      }
      return deletedCount;
    },
  };

  return store;
}

export function createGasCryptoProvider(): CryptoProvider {
  const bytesToHex = (bytes: number[]): string =>
    bytes
      .map((byte) => (byte < 0 ? byte + 256 : byte).toString(16).padStart(2, '0'))
      .join('');

  return {
    sha256Hex(input: string) {
      const digest = Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        input,
        Utilities.Charset.UTF_8,
      );
      return bytesToHex(digest);
    },
    hmacSha256Hex(secret: string, input: string) {
      const signature = Utilities.computeHmacSha256Signature(
        input,
        secret,
        Utilities.Charset.UTF_8,
      );
      return bytesToHex(signature);
    },
    randomHex(byteLength: number) {
      let hex = '';
      while (hex.length < byteLength * 2) {
        hex += Utilities.getUuid().replace(/-/g, '');
      }
      return hex.slice(0, byteLength * 2);
    },
    randomId() {
      return Utilities.getUuid();
    },
  };
}

export function createSystemClock(): Clock {
  return {
    now() {
      return new Date();
    },
  };
}

const GAS_MAX_CACHE_TTL_SECONDS = 21_600;

export function createGasCacheStore(): CacheStore {
  const cache = CacheService.getScriptCache();
  return {
    get(key: string): string | null {
      return cache.get(key);
    },
    put(key: string, value: string, ttlSeconds: number): void {
      const clamped = Math.min(
        GAS_MAX_CACHE_TTL_SECONDS,
        Math.max(1, Math.floor(ttlSeconds)),
      );
      cache.put(key, value, clamped);
    },
    remove(key: string): void {
      cache.remove(key);
    },
  };
}

const SIGNING_SECRET_PROPERTY = 'STUDENT_TOKEN_SIGNING_SECRET';

export function createGasSecretStore(): SecretStore {
  let cachedSecret: string | null = null;
  return {
    getOrCreateSigningSecret(generate: () => string): string {
      if (cachedSecret) {
        return cachedSecret;
      }
      const props = PropertiesService.getScriptProperties();
      const existing = props.getProperty(SIGNING_SECRET_PROPERTY);
      if (existing) {
        cachedSecret = existing;
        return existing;
      }
      const lock = LockService.getScriptLock();
      lock.waitLock(LOCK_WAIT_MS);
      try {
        const rechecked = props.getProperty(SIGNING_SECRET_PROPERTY);
        if (rechecked) {
          cachedSecret = rechecked;
          return rechecked;
        }
        const created = generate();
        props.setProperty(SIGNING_SECRET_PROPERTY, created);
        cachedSecret = created;
        return created;
      } finally {
        lock.releaseLock();
      }
    },
  };
}
