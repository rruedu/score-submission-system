import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore, type SheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

describe('GAS read-path lock-free performance guarantee', () => {
  it('acquires LockService on writes while executing pure read endpoints lock-free', () => {
    const inner = createInMemorySheetStore();
    let lockCalls = 0;
    const instrumentedStore: SheetStore = {
      ...inner,
      withLock<T>(fn: () => T): T {
        lockCalls += 1;
        return inner.withLock(fn);
      },
    };

    const backend = createBackend(
      instrumentedStore,
      createNodeCryptoProvider(),
      createTestClock(),
    );

    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'AdminPassword1!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });
    const adminAuth = backend.login({
      username: 'admin',
      password: 'AdminPassword1!',
    });
    const term = backend.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    const lockCallsAfterWrites = lockCalls;
    expect(lockCallsAfterWrites).toBeGreaterThanOrEqual(3);

    // Pure read endpoints must NOT acquire global LockService
    backend.getSchoolProfile();
    backend.getSession(adminAuth.token);
    backend.listTerms(adminAuth.token);
    backend.listTeachers(adminAuth.token);
    backend.listStudents({ token: adminAuth.token, termId: term.id });
    backend.listAvailableRooms(adminAuth.token, term.id);
    backend.listTeachingAssignments(adminAuth.token, term.id);
    backend.getAdminDashboard(adminAuth.token, term.id);

    expect(lockCalls).toBe(lockCallsAfterWrites);
  });
});
