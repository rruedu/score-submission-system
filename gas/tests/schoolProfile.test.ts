import {
  DEFAULT_DIRECTOR_TITLE,
  SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
} from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore, SHEET_HEADERS } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupAdminAndTeacher() {
  const store = createInMemorySheetStore();
  const backend = createBackend(
    store,
    createNodeCryptoProvider(),
    createTestClock(),
  );
  backend.setupWorkbook({
    initialAdminUsername: 'admin',
    initialAdminPassword: 'AdminPassword1!',
    initialAdminFullName: 'ฝ่ายวิชาการ',
  });
  const adminToken = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  }).token;
  backend.createTeacher({
    token: adminToken,
    username: 'teacher1',
    fullName: 'ครูสมศรี',
    initialPassword: 'Teacher123!',
  });
  const teacherToken = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;
  return { store, backend, adminToken, teacherToken };
}

describe('School Profile Settings API', () => {
  it('returns default SchoolProfile even when Settings tab does not exist yet, and lets Admin update and clear logo', () => {
    const store = createInMemorySheetStore();
    for (const name of [
      'Users',
      'Terms',
      'PeriodControls',
      'Students',
      'TeachingAssignments',
      'Scores',
      'Sessions',
      'AuditLogs',
    ] as const) {
      store.ensureSheet(name, SHEET_HEADERS[name]);
    }

    const backend = createBackend(
      store,
      createNodeCryptoProvider(),
      createTestClock(),
    );

    // Works cleanly on legacy workbooks before Settings tab exists
    expect(backend.getSchoolProfile()).toEqual({
      schoolName: '',
      logoDataUrl: null,
      directorName: '',
      directorTitle: DEFAULT_DIRECTOR_TITLE,
    });
  });

  it('validates logo Data URL, restricts updates to Admin, and persists SchoolProfile across reads', () => {
    const { store, backend, adminToken, teacherToken } = setupAdminAndTeacher();

    expect(() =>
      backend.updateSchoolProfile({
        token: teacherToken,
        schoolName: 'โรงเรียนทดสอบ',
        logoDataUrl: null,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    expect(() =>
      backend.updateSchoolProfile({
        token: adminToken,
        schoolName: 'โรงเรียนทดสอบ',
        logoDataUrl: 'https://evil.example.com/logo.png',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.updateSchoolProfile({
        token: adminToken,
        schoolName: 'โรงเรียนทดสอบ',
        logoDataUrl: `data:image/png;base64,${'A'.repeat(SCHOOL_LOGO_MAX_DATA_URL_LENGTH)}`,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const sampleLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const saved = backend.updateSchoolProfile({
      token: adminToken,
      schoolName: 'โรงเรียนรัฐราษฎร์อุปถัมภ์',
      logoDataUrl: sampleLogo,
      directorName: 'นายสมชาย ใจดี',
      directorTitle: 'ผู้อำนวยการโรงเรียนรัฐราษฎร์อุปถัมภ์',
    });
    expect(saved).toEqual({
      schoolName: 'โรงเรียนรัฐราษฎร์อุปถัมภ์',
      logoDataUrl: sampleLogo,
      directorName: 'นายสมชาย ใจดี',
      directorTitle: 'ผู้อำนวยการโรงเรียนรัฐราษฎร์อุปถัมภ์',
    });
    expect(backend.getSchoolProfile()).toEqual(saved);

    const cleared = backend.updateSchoolProfile({
      token: adminToken,
      schoolName: 'โรงเรียนรัฐราษฎร์อุปถัมภ์',
      logoDataUrl: null,
      directorName: '  ',
      directorTitle: '  ',
    });
    expect(cleared.logoDataUrl).toBeNull();
    expect(cleared.directorName).toBe('');
    expect(cleared.directorTitle).toBe(DEFAULT_DIRECTOR_TITLE);
    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'UPDATE_SCHOOL_SETTINGS'),
    ).toBe(true);
  });
});
