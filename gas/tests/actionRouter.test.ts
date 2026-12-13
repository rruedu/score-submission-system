import { describe, expect, it, vi } from 'vitest';
import {
  ACTION_NAMES,
  createApiClient,
  decodeActionPayload,
  type ActionName,
  type ActionTransport,
} from '@shared/index.js';
import { createBackend } from '../src/backend.js';
import { handleAction } from '../src/router.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

describe('Shared Action Contract & GAS Router', () => {
  it('lists all 48 canonical actions in ACTION_NAMES', () => {
    expect(ACTION_NAMES).toHaveLength(48);
    expect(new Set(ACTION_NAMES).size).toBe(48);
    expect(ACTION_NAMES).toContain('setGradingPeriodRelease');
    expect(ACTION_NAMES).toContain('listRoomStudents');
    expect(ACTION_NAMES).toContain('getTeachingAssignmentRoster');
    expect(ACTION_NAMES).toContain('updateTeachingAssignmentStudents');
    expect(ACTION_NAMES).toContain('studentLogin');
    expect(ACTION_NAMES).toContain('studentGetSession');
    expect(ACTION_NAMES).toContain('studentChangePassword');
    expect(ACTION_NAMES).toContain('studentGetScoreView');
    expect(ACTION_NAMES).toContain('listStudentAccounts');
    expect(ACTION_NAMES).toContain('resetStudentPassword');
  });

  it('rejects unknown enum values instead of silently coercing them', () => {
    expect(() =>
      decodeActionPayload('updateTeacher', {
        token: 'tok',
        teacherId: 't-1',
        fullName: 'ครูสมศรี',
        status: 'superadmin',
      }),
    ).toThrow(/status/);

    expect(() =>
      decodeActionPayload('upsertStudent', {
        token: 'tok',
        termId: 'term-1',
        studentCode: '69001',
        fullName: 'กิตติ',
        gradeLevel: 'ม.1',
        room: '1',
        seatNumber: 1,
        status: 'graduated',
      }),
    ).toThrow(/status/);

    expect(() =>
      decodeActionPayload('setGradingPeriodStatus', {
        token: 'tok',
        termId: 'term-1',
        periodKey: 'quiz',
        status: 'open',
      }),
    ).toThrow(/periodKey/);

    expect(() =>
      decodeActionPayload('setGradingPeriodStatus', {
        token: 'tok',
        termId: 'term-1',
        periodKey: 'midterm',
        status: 'archived',
      }),
    ).toThrow(/status/);

    expect(() =>
      decodeActionPayload('setGradingPeriodRelease', {
        token: 'tok',
        termId: 'term-1',
        periodKey: 'quiz',
        released: true,
      }),
    ).toThrow(/periodKey/);

    expect(() =>
      decodeActionPayload('setGradingPeriodRelease', {
        token: 'tok',
        termId: 'term-1',
        periodKey: 'midterm',
        released: 'true',
      }),
    ).toThrow(/released/);
  });

  it('validates nested maxScores, score updates, and bulk import rows strictly', () => {
    expect(() =>
      decodeActionPayload('createTeachingAssignment', {
        token: 'tok',
        termId: 'term-1',
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: 'ท21101',
        subjectName: 'ภาษาไทย',
        maxScores: { pre_midterm: 20, midterm: 'bad', post_midterm: 30, final: 30 },
      }),
    ).toThrow(/maxScores/);

    expect(() =>
      decodeActionPayload('createTeachingAssignments', {
        token: 'tok',
        termId: 'term-1',
        rooms: [{ gradeLevel: 'ม.1', room: 123 }],
        subjectCode: 'ท21101',
        subjectName: 'ภาษาไทย',
        maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      }),
    ).toThrow(/rooms/);

    expect(() =>
      decodeActionPayload('saveScoreBatch', {
        token: 'tok',
        assignmentId: 'a-1',
        updates: [{ studentId: 's-1', periodKey: 'midterm', value: 'not-a-number' }],
      }),
    ).toThrow(/updates/);

    expect(() =>
      decodeActionPayload('bulkImportTeachers', {
        token: 'tok',
        rows: [{ username: 't1', fullName: 'ครูหนึ่ง', password: 'Password1!', status: 'invalid' }],
      }),
    ).toThrow(/rows/);

    expect(() =>
      decodeActionPayload('bulkImportStudents', {
        token: 'tok',
        termId: 'term-1',
        rows: [{ studentCode: '69001', fullName: 'กิตติ', gradeLevel: 'ม.1', room: '1', seatNumber: 'abc' }],
      }),
    ).toThrow(/rows/);

    expect(() =>
      decodeActionPayload('updateMySignature', {
        token: 'tok',
        signatureDataUrl: 12345,
      }),
    ).toThrow(/signatureDataUrl/);
  });

  it('decodes valid complex payloads including nullable and optional fields', () => {
    const scorePayload = decodeActionPayload('saveScoreBatch', {
      token: 'tok',
      assignmentId: 'a-1',
      updates: [
        { studentId: 's-1', periodKey: 'pre_midterm', value: 18.5 },
        { studentId: 's-2', periodKey: 'pre_midterm', value: null },
      ],
    });
    expect(scorePayload.updates).toEqual([
      { studentId: 's-1', periodKey: 'pre_midterm', value: 18.5 },
      { studentId: 's-2', periodKey: 'pre_midterm', value: null },
    ]);

    const profilePayload = decodeActionPayload('updateSchoolProfile', {
      token: 'tok',
      schoolName: 'โรงเรียนทดสอบ',
      logoDataUrl: null,
      directorName: 'นายสมชาย',
    });
    expect(profilePayload).toEqual({
      token: 'tok',
      schoolName: 'โรงเรียนทดสอบ',
      logoDataUrl: null,
      directorName: 'นายสมชาย',
      directorTitle: undefined,
    });

    const releasePayload = decodeActionPayload('setGradingPeriodRelease', {
      token: 'tok',
      termId: 'term-1',
      periodKey: 'midterm',
      released: true,
    });
    expect(releasePayload).toEqual({
      token: 'tok',
      termId: 'term-1',
      periodKey: 'midterm',
      released: true,
    });

    expect(
      decodeActionPayload('studentLogin', {
        studentCode: '69001',
        password: '69001',
      }),
    ).toEqual({
      studentCode: '69001',
      password: '69001',
    });

    expect(
      decodeActionPayload('studentChangePassword', {
        token: 'st1.abc.def',
        newPassword: 'MyNewPassword1',
      }),
    ).toEqual({
      token: 'st1.abc.def',
      currentPassword: undefined,
      newPassword: 'MyNewPassword1',
    });

    expect(
      decodeActionPayload('studentGetScoreView', {
        token: 'st1.abc.def',
      }),
    ).toEqual({
      token: 'st1.abc.def',
      termId: undefined,
    });

    expect(
      decodeActionPayload('studentGetScoreView', {
        token: 'st1.abc.def',
        termId: 'term-1',
      }),
    ).toEqual({
      token: 'st1.abc.def',
      termId: 'term-1',
    });

    expect(
      decodeActionPayload('listStudentAccounts', {
        token: 'tok',
      }),
    ).toEqual({
      token: 'tok',
    });

    expect(
      decodeActionPayload('resetStudentPassword', {
        token: 'tok',
        studentCode: '69001',
      }),
    ).toEqual({
      token: 'tok',
      studentCode: '69001',
    });
  });

  it('routes actions through handleAction and returns VALIDATION_ERROR or NOT_FOUND on invalid envelopes', () => {
    const store = createInMemorySheetStore();
    const backend = createBackend(store, createNodeCryptoProvider(), createTestClock());
    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'Password123!',
      initialAdminFullName: 'แอดมิน',
    });

    const unknownRes = handleAction(backend, { action: 'doesNotExist', payload: {} });
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.error.code).toBe('NOT_FOUND');
    }

    const badEnumRes = handleAction(backend, {
      action: 'updateTeacher',
      payload: {
        token: 'tok',
        teacherId: 't-1',
        fullName: 'ครูสมศรี',
        status: 'bogus',
      },
    });
    expect(badEnumRes.ok).toBe(false);
    if (!badEnumRes.ok) {
      expect(badEnumRes.error.code).toBe('VALIDATION_ERROR');
    }

    const profileRes = handleAction(backend, { action: 'getSchoolProfile', payload: {} });
    expect(profileRes.ok).toBe(true);

    const adminToken = backend.login({
      username: 'admin',
      password: 'Password123!',
    }).token;
    const term = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    backend.createTeacher({
      token: adminToken,
      username: 'teacher1',
      fullName: 'ครูสมศรี',
      initialPassword: 'TeacherPassword1!',
    });
    const teacherToken = backend.login({
      username: 'teacher1',
      password: 'TeacherPassword1!',
    }).token;

    const teacherReleaseRes = handleAction(backend, {
      action: 'setGradingPeriodRelease',
      payload: {
        token: teacherToken,
        termId: term.id,
        periodKey: 'pre_midterm',
        released: true,
      },
    });
    expect(teacherReleaseRes.ok).toBe(false);
    if (!teacherReleaseRes.ok) {
      expect(teacherReleaseRes.error.code).toBe('FORBIDDEN');
    }

    const unauthReleaseRes = handleAction(backend, {
      action: 'setGradingPeriodRelease',
      payload: {
        token: 'invalid-or-student-token',
        termId: term.id,
        periodKey: 'pre_midterm',
        released: true,
      },
    });
    expect(unauthReleaseRes.ok).toBe(false);
    if (!unauthReleaseRes.ok) {
      expect(unauthReleaseRes.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('builds a plain-object ApiClient from a 1-method ActionTransport that supports spyOn and object spread', async () => {
    const calls: Array<{ action: ActionName; payload: unknown }> = [];
    const transport: ActionTransport = {
      async invoke(action, payload) {
        calls.push({ action, payload });
        return null as never;
      },
    };

    const api = createApiClient(transport);
    const spy = vi.spyOn(api, 'listTerms');
    await api.listTerms('tok-1');
    await api.listTeachingAssignments('tok-1', 'term-1');
    await api.getSchoolProfile();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { action: 'listTerms', payload: { token: 'tok-1' } },
      { action: 'listTeachingAssignments', payload: { token: 'tok-1', termId: 'term-1' } },
      { action: 'getSchoolProfile', payload: {} },
    ]);

    // Own enumerable properties support `{ ...api, logout: ... }` overrides
    const overridden = {
      ...api,
      async logout(_token: string) {
        throw new Error('offline');
      },
    };
    await expect(overridden.logout('tok-1')).rejects.toThrow('offline');
  });
});
