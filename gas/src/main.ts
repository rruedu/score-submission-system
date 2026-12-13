import { createBackend } from './backend.js';
import {
  createGasCacheStore,
  createGasCryptoProvider,
  createGasSecretStore,
  createGasSheetStore,
  createSystemClock,
} from './gasAdapters.js';
import { handleAction, type ActionEnvelope } from './router.js';

const DEFAULT_SPREADSHEET_ID = '1wS-UbVv0SuN2iaMdTtrduMV0zzRlHwclahmdjpQ5u68';

function getRuntimeBackend() {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId =
    props.getProperty('SPREADSHEET_ID') ?? DEFAULT_SPREADSHEET_ID;
  const store = createGasSheetStore(spreadsheetId);
  return createBackend(store, createGasCryptoProvider(), createSystemClock(), {
    cache: createGasCacheStore(),
    secrets: createGasSecretStore(),
  });
}

function jsonResponse(data: unknown): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

export function setupWorkbook() {
  const props = PropertiesService.getScriptProperties();
  const backend = getRuntimeBackend();
  const result = backend.setupWorkbook({
    initialAdminUsername: props.getProperty('INITIAL_ADMIN_USERNAME') ?? 'admin',
    initialAdminPassword:
      props.getProperty('INITIAL_ADMIN_PASSWORD') ?? 'Admin@1234',
    initialAdminFullName:
      props.getProperty('INITIAL_ADMIN_FULL_NAME') ?? 'ผู้ดูแลระบบวิชาการ',
  });
  Logger.log(JSON.stringify(result));
  return result;
}

export function doGet() {
  return jsonResponse({
    ok: true,
    service: 'score-submission-system-gas',
  });
}

export function doPost(e: GoogleAppsScript.Events.DoPost) {
  try {
    const raw = e?.postData?.contents ?? '{}';
    const envelope = JSON.parse(raw) as ActionEnvelope;
    const result = handleAction(getRuntimeBackend(), envelope);
    return jsonResponse(result);
  } catch {
    return jsonResponse({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'รูปแบบคำขอ JSON ไม่ถูกต้อง',
      },
    });
  }
}
