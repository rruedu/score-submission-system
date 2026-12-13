import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '@shared/index.js';
import { createCachingApiClient } from '../src/api/dataCache.js';
import { App } from '../src/app/App.js';
import { useCachedQuery } from '../src/app/useCachedQuery.js';
import { createTestApiClient } from './testApiClient.js';

describe('SWR Caching, Prefetch, and Hybrid Loading Feedback', () => {
  it('deduplicates concurrent reads, serves SWR cache hits, invalidates on writes, and clears on logout', async () => {
    const baseApi = createTestApiClient([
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

    // Creating a term invalidates cached terms, so next query fetches fresh data
    await cachedApi.createTerm({
      token: auth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    const updatedTerms = await cachedApi.listTerms(auth.token);
    expect(updatedTerms).toHaveLength(1);
    expect(listTermsSpy).toHaveBeenCalledTimes(2);

    // Logout clears cache and ends session
    await cachedApi.logout(auth.token);
    await expect(cachedApi.listTerms(auth.token)).rejects.toThrow();
  });

  it('ignores out-of-order stale responses when query arguments change mid-flight', async () => {
    const user = userEvent.setup();
    const baseApi = createTestApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
    ]);
    const auth = await baseApi.login({
      username: 'admin',
      password: 'Password123!',
    });
    const term1 = await baseApi.createTerm({
      token: auth.token,
      academicYear: '2568',
      termNumber: '2',
      displayLabel: '2/2568',
      activate: false,
    });
    const term2 = await baseApi.createTerm({
      token: auth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    let resolveTerm1!: () => void;
    const term1Gate = new Promise<void>((resolve) => {
      resolveTerm1 = resolve;
    });

    const racingApi: ApiClient = {
      ...baseApi,
      async getAdminDashboard(token, termId) {
        if (termId === term1.id) {
          await term1Gate;
        }
        return baseApi.getAdminDashboard(token, termId);
      },
    };

    function RaceHarness() {
      const [termId, setTermId] = useState(term1.id);
      const query = useCachedQuery(
        racingApi,
        'getAdminDashboard',
        [auth.token, termId],
        {
          silent: true,
          errorFallback: 'โหลดไม่สำเร็จ',
        },
      );
      return (
        <div>
          <button type="button" onClick={() => setTermId(term2.id)}>
            switch-term-2
          </button>
          <span data-testid="active-term-label">
            {query.data?.term.displayLabel ?? 'none'}
          </span>
        </div>
      );
    }

    render(<RaceHarness />);

    // Switch to term2 while term1 request is still blocked
    await user.click(screen.getByRole('button', { name: 'switch-term-2' }));
    await waitFor(() => {
      expect(screen.getByTestId('active-term-label')).toHaveTextContent('1/2569');
    });

    // Release slow term1 response -> must NOT overwrite term2 state
    resolveTerm1();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('active-term-label')).toHaveTextContent('1/2569');
  });

  it('shows SweetAlert2 loading popup on cold load and allows manual refresh with toast', async () => {
    const user = userEvent.setup();
    const baseApi = createTestApiClient([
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
