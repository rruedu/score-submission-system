import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpApiClient } from '../src/api/httpApiClient.js';
import { StudentPortalApp } from '../src/student/StudentPortalApp.js';

vi.mock('../src/utils/popup.js', () => ({
  confirmDialog: vi.fn().mockResolvedValue(true),
  showErrorAlert: vi.fn().mockResolvedValue(undefined),
  showErrorModal: vi.fn().mockResolvedValue(undefined),
  showSuccessToast: vi.fn().mockResolvedValue(undefined),
  showInfoToast: vi.fn().mockResolvedValue(undefined),
  withLoadingPopup: vi.fn(
    async (_title: string, work: () => Promise<unknown>) => work(),
  ),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('StudentPortalApp retry waiting banner', () => {
  it('shows a clear Thai waiting/retrying message during transient 429 retries and recovers once succeeded', async () => {
    let loginAttempts = 0;
    const pendingDelays: Array<() => void> = [];

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        action?: string;
      };

      if (body.action === 'getSchoolProfile') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              schoolName: 'โรงเรียนทดสอบพอร์ทัล',
              logoDataUrl: null,
              directorName: '',
              directorTitle: 'ผู้อำนวยการสถานศึกษา',
            },
          }),
          { status: 200 },
        );
      }

      if (body.action === 'studentLogin') {
        loginAttempts += 1;
        if (loginAttempts <= 2) {
          return new Response('Too Many Requests', { status: 429 });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              token: 'stu-tok-1',
              expiresAt: '2026-12-31T00:00:00.000Z',
              student: {
                studentCode: '69001',
                fullName: 'เด็กหญิงมานี ใจดี',
                gradeLevel: 'ม.1',
                room: '1',
                seatNumber: 1,
                termId: 'term-1',
                termDisplayLabel: '1/2569',
                scope: 'active',
              },
            },
          }),
          { status: 200 },
        );
      }

      if (body.action === 'studentGetScoreView') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              selectedTerm: {
                termId: 'term-1',
                displayLabel: '1/2569',
                isActive: true,
              },
              availableTerms: [
                {
                  termId: 'term-1',
                  displayLabel: '1/2569',
                  isActive: true,
                },
              ],
              student: {
                studentCode: '69001',
                fullName: 'เด็กหญิงมานี ใจดี',
                gradeLevel: 'ม.1',
                room: '1',
                seatNumber: 1,
              },
              releasedPeriodKeys: ['pre_midterm'],
              assignments: [],
            },
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'unknown' } }), { status: 200 });
    });

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 3,
        delayImpl: () =>
          new Promise<void>((resolve) => {
            pendingDelays.push(resolve);
          }),
        randomImpl: () => 0.5,
      },
    );

    render(<StudentPortalApp api={api} />);

    fireEvent.change(await screen.findByLabelText('รหัสนักเรียน'), {
      target: { value: '69001' },
    });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), {
      target: { value: 'MyPass99' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    // First 429 triggers retry 1/3 -> waiting banner must be visible
    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain('กำลังลองเชื่อมต่อใหม่อัตโนมัติ');
    expect(banner.textContent).toContain('1/3');

    // Release first backoff delay -> second 429 triggers retry 2/3
    pendingDelays.shift()?.();
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('2/3');
    });

    // Release second backoff delay -> third attempt succeeds and transitions to score view
    pendingDelays.shift()?.();
    expect(await screen.findByText('เด็กหญิงมานี ใจดี')).toBeTruthy();

    // Waiting banner clears once recovered
    await waitFor(() => {
      expect(screen.queryByText(/กำลังลองเชื่อมต่อใหม่อัตโนมัติ/)).toBeNull();
    });
    expect(loginAttempts).toBe(3);
  });
});
