import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  cacheKeys,
  createCachingApiClient,
  peekCached,
} from '../src/api/dataCache.js';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('SWR Caching, Prefetch, and Hybrid Loading Feedback', () => {
  it('deduplicates concurrent reads, invalidates cache on writes, and clears cache on logout', async () => {
    const baseApi = createInMemoryApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
    ]);
    const listTermsSpy = vi.spyOn(baseApi, 'listTerms');
    const cachedApi = createCachingApiClient(baseApi);

    const auth = await cachedApi.login({
      username: 'admin',
      password: 'Password123!',
    });

    // Two concurrent listTerms calls share one in-flight request
    const [a, b] = await Promise.all([
      cachedApi.listTerms(auth.token),
      cachedApi.listTerms(auth.token),
    ]);
    expect(a).toEqual(b);
    expect(listTermsSpy).toHaveBeenCalledTimes(1);
    expect(peekCached(cachedApi, cacheKeys.terms(auth.token))).toEqual([]);

    // Creating a term invalidates cached terms
    await cachedApi.createTerm({
      token: auth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    expect(peekCached(cachedApi, cacheKeys.terms(auth.token))).toBeUndefined();

    const updatedTerms = await cachedApi.listTerms(auth.token);
    expect(updatedTerms).toHaveLength(1);
    expect(peekCached(cachedApi, cacheKeys.terms(auth.token))).toHaveLength(1);

    // Logout clears entire cache
    await cachedApi.logout(auth.token);
    expect(peekCached(cachedApi, cacheKeys.terms(auth.token))).toBeUndefined();
  });

  it('shows SweetAlert2 loading popup on cold load and allows manual refresh with toast', async () => {
    const user = userEvent.setup();
    const baseApi = createInMemoryApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี',
        role: 'teacher',
      },
    ]);

    const adminAuth = await baseApi.login({
      username: 'admin',
      password: 'Password123!',
    });
    const term = await baseApi.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    await baseApi.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    await baseApi.logout(adminAuth.token);

    const gate: { release?: () => void } = {};
    let blockedOnce = false;
    const slowAssignmentsApi = {
      ...baseApi,
      async listTeachingAssignments(token: string, termId: string) {
        if (!blockedOnce) {
          blockedOnce = true;
          await new Promise<void>((resolve) => {
            gate.release = resolve;
          });
        }
        return baseApi.listTeachingAssignments(token, termId);
      },
    };

    render(<App api={slowAssignmentsApi} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'รายวิชาที่สอน' }),
    );

    // Cold load displays loading indicator while GAS request is pending
    expect(await screen.findByText('กำลังโหลดรายวิชาที่สอน...')).toBeInTheDocument();

    // Release pending network request -> view renders and manual refresh works
    gate.release?.();
    expect(
      await screen.findByRole('heading', { name: 'รายวิชาที่สอน' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'รีเฟรชข้อมูล' }));
    expect(await screen.findByText('อัปเดตข้อมูลล่าสุดแล้ว')).toBeInTheDocument();
  });
});
