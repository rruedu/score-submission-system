import type { Clock, CryptoProvider } from './ports.js';
import type { SheetName, SheetRow, SheetStore } from './sheetStore.js';

const LOCK_WAIT_MS = 30_000;

export function createGasSheetStore(spreadsheetId: string): SheetStore {
  const getSpreadsheet = () =>
    spreadsheetId
      ? SpreadsheetApp.openById(spreadsheetId)
      : SpreadsheetApp.getActiveSpreadsheet();

  const getRequiredSheet = (name: SheetName) => {
    const sheet = getSpreadsheet().getSheetByName(name);
    if (!sheet) {
      throw new Error(`Sheet "${name}" has not been initialized.`);
    }
    return sheet;
  };

  const readHeadersAndRows = (
    sheet: GoogleAppsScript.Spreadsheet.Sheet,
  ): { headers: string[]; rows: SheetRow[] } => {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow === 0 || lastCol === 0) {
      return { headers: [], rows: [] };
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

    return { headers, rows };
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

  return {
    withLock<T>(fn: () => T): T {
      const lock = LockService.getScriptLock();
      lock.waitLock(LOCK_WAIT_MS);
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    },

    ensureSheet(name, headers) {
      const ss = getSpreadsheet();
      let sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
      }
      if (sheet.getLastRow() === 0 && headers.length > 0) {
        const headerRange = sheet.getRange(1, 1, 1, headers.length);
        headerRange.setNumberFormat('@');
        headerRange.setValues([[...headers]]);
      }
    },

    listSheets() {
      return getSpreadsheet()
        .getSheets()
        .map((sheet) => sheet.getName() as SheetName);
    },

    getRows(name) {
      const sheet = getRequiredSheet(name);
      return readHeadersAndRows(sheet).rows;
    },

    appendRows(name, rows) {
      if (rows.length === 0) {
        return;
      }
      const sheet = getRequiredSheet(name);
      const { headers } = readHeadersAndRows(sheet);
      const startRow = Math.max(sheet.getLastRow(), 1) + 1;
      const matrix = serializeRows(headers, rows);
      const range = sheet.getRange(startRow, 1, matrix.length, headers.length);
      range.setNumberFormat('@');
      range.setValues(matrix);
    },

    updateRows(name, predicate, updater) {
      const sheet = getRequiredSheet(name);
      const { headers, rows } = readHeadersAndRows(sheet);
      let updatedCount = 0;
      const nextRows = rows.map((row) => {
        if (!predicate({ ...row })) {
          return row;
        }
        updatedCount += 1;
        return updater({ ...row });
      });
      if (updatedCount > 0) {
        rewriteDataRows(sheet, headers, nextRows);
      }
      return updatedCount;
    },

    deleteRows(name, predicate) {
      const sheet = getRequiredSheet(name);
      const { headers, rows } = readHeadersAndRows(sheet);
      const nextRows = rows.filter((row) => !predicate({ ...row }));
      const deletedCount = rows.length - nextRows.length;
      if (deletedCount > 0) {
        rewriteDataRows(sheet, headers, nextRows);
      }
      return deletedCount;
    },
  };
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
