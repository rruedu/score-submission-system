import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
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

describe('Academic Terms and Global Grading Period Controls', () => {
  it('initializes all four Grading Periods as hidden, enforces a single active term, and strips hidden periods for Teachers', () => {
    const { store, backend, adminToken, teacherToken } = setupAdminAndTeacher();

    const term1 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    expect(term1.isActive).toBe(true);
    expect(term1.periodControls.map((p) => [p.periodKey, p.status])).toEqual([
      ['pre_midterm', 'hidden'],
      ['midterm', 'hidden'],
      ['post_midterm', 'hidden'],
      ['final', 'hidden'],
    ]);

    expect(backend.listTerms(teacherToken)[0]?.periodControls).toEqual([]);

    const updated = backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    expect(
      updated.periodControls.find((p) => p.periodKey === 'pre_midterm')?.status,
    ).toBe('open');

    const teacherTerm1 = backend.listTerms(teacherToken)[0];
    expect(teacherTerm1?.periodControls.map((p) => [p.periodKey, p.status])).toEqual([
      ['pre_midterm', 'open'],
    ]);

    const term2 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    expect(term2.isActive).toBe(true);

    const adminTerms = backend.listTerms(adminToken);
    expect(adminTerms.filter((t) => t.isActive)).toHaveLength(1);
    expect(adminTerms.find((t) => t.id === term1.id)?.isActive).toBe(false);

    const teacherPastTerm1 = backend
      .listTerms(teacherToken)
      .find((t) => t.id === term1.id);
    expect(
      teacherPastTerm1?.periodControls.map((p) => [p.periodKey, p.status]),
    ).toEqual([['pre_midterm', 'locked']]);

    expect(() =>
      backend.setGradingPeriodStatus({
        token: teacherToken,
        termId: term2.id,
        periodKey: 'pre_midterm',
        status: 'open',
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'SET_PERIOD_STATUS'),
    ).toBe(true);
  });
});
