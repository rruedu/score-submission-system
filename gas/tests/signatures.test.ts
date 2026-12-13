import { SIGNATURE_MAX_DATA_URL_LENGTH } from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { handleAction } from '../src/router.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

const SAMPLE_SIG_A =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_SIG_B =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PC9zdmc+';

describe('Electronic Signatures API (ADR-0005)', () => {
  it('stores teacher signatures in a lazy TeacherSignatures tab, protects director signature behind auth, and enforces role permissions', () => {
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

    const teacher1 = backend.createTeacher({
      token: adminToken,
      username: 'teacher1',
      fullName: 'ครูสมศรี ใจดี',
      initialPassword: 'Password1!',
    });
    const teacher2 = backend.createTeacher({
      token: adminToken,
      username: 'teacher2',
      fullName: 'ครูสมชาย รักเรียน',
      initialPassword: 'Password1!',
    });
    const teacher1Token = backend.login({
      username: 'teacher1',
      password: 'Password1!',
    }).token;

    // Unauthenticated directory read fails
    expect(() => backend.getSignatureDirectory('invalid-token')).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    // Works cleanly on existing workbooks even before TeacherSignatures exists
    expect(backend.getSignatureDirectory(teacher1Token)).toEqual({
      directorSignatureDataUrl: null,
      teachers: [
        {
          teacherId: teacher2.id,
          fullName: 'ครูสมชาย รักเรียน',
          status: 'active',
          signatureDataUrl: null,
        },
        {
          teacherId: teacher1.id,
          fullName: 'ครูสมศรี ใจดี',
          status: 'active',
          signatureDataUrl: null,
        },
      ],
    });

    // Validation rejects invalid URLs and oversized payloads
    expect(() =>
      backend.updateMySignature({
        token: teacher1Token,
        signatureDataUrl: 'https://evil.example.com/sig.png',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.updateMySignature({
        token: teacher1Token,
        signatureDataUrl: `data:image/png;base64,${'A'.repeat(SIGNATURE_MAX_DATA_URL_LENGTH)}`,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Teacher cannot update director signature or another teacher's signature
    expect(() =>
      backend.updateDirectorSignature({
        token: teacher1Token,
        signatureDataUrl: SAMPLE_SIG_A,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() =>
      backend.updateTeacherSignature({
        token: teacher1Token,
        teacherId: teacher2.id,
        signatureDataUrl: SAMPLE_SIG_A,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    // Teacher 1 saves own signature via router
    const myRes = handleAction(backend, {
      action: 'updateMySignature',
      payload: { token: teacher1Token, signatureDataUrl: SAMPLE_SIG_A },
    });
    expect(myRes).toEqual({
      ok: true,
      data: { signatureDataUrl: SAMPLE_SIG_A },
    });
    expect(store.listSheets().includes('TeacherSignatures')).toBe(true);

    // Admin saves Director signature and Teacher 2 signature via router
    const dirRes = handleAction(backend, {
      action: 'updateDirectorSignature',
      payload: { token: adminToken, signatureDataUrl: SAMPLE_SIG_B },
    });
    expect(dirRes).toEqual({
      ok: true,
      data: { directorSignatureDataUrl: SAMPLE_SIG_B },
    });

    const t2Res = handleAction(backend, {
      action: 'updateTeacherSignature',
      payload: {
        token: adminToken,
        teacherId: teacher2.id,
        signatureDataUrl: SAMPLE_SIG_B,
      },
    });
    expect(t2Res.ok).toBe(true);

    // Public SchoolProfile NEVER leaks directorSignatureDataUrl
    const publicProfile = backend.getSchoolProfile();
    expect('directorSignatureDataUrl' in publicProfile).toBe(false);

    // Authenticated teacher sees all signatures in directory
    const dir = backend.getSignatureDirectory(teacher1Token);
    expect(dir.directorSignatureDataUrl).toBe(SAMPLE_SIG_B);
    expect(
      dir.teachers.find((t) => t.teacherId === teacher1.id)?.signatureDataUrl,
    ).toBe(SAMPLE_SIG_A);
    expect(
      dir.teachers.find((t) => t.teacherId === teacher2.id)?.signatureDataUrl,
    ).toBe(SAMPLE_SIG_B);

    // Clearing director signature works
    backend.updateDirectorSignature({
      token: adminToken,
      signatureDataUrl: null,
    });
    expect(
      backend.getSignatureDirectory(adminToken).directorSignatureDataUrl,
    ).toBeNull();
  });
});
