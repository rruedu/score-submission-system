import { ApiError } from '@shared/index.js';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createHttpApiClient } from '../src/api/httpApiClient.js';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('Authentication and role navigation UI', () => {
  it('shows Admin navigation after Admin login and Teacher navigation after Teacher login, and shows errors on invalid login', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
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
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    const { unmount } = render(<App api={api} />);

    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    );

    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    );
    await screen.findByRole('button', { name: 'เข้าสู่ระบบ' });

    await user.clear(screen.getByLabelText('รหัสผ่าน'));
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ฝ่ายวิชาการ')).toBeInTheDocument();
    expect(screen.getByText('แอดมิน')).toBeInTheDocument();
    expect(screen.getByText('จัดการบัญชีครู')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    expect(await screen.findByText('ออกจากระบบเรียบร้อยแล้ว')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    expect(screen.getByText('ครู')).toBeInTheDocument();
    expect(screen.getByText('รายวิชาที่สอน')).toBeInTheDocument();
    expect(screen.queryByText('จัดการบัญชีครู')).not.toBeInTheDocument();

    unmount();
  });

  it('persists session across page reloads and returns to login when stored token is invalid', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    const firstRender = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    firstRender.unmount();

    const secondRender = render(<App api={api} />);
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    secondRender.unmount();

    window.localStorage.setItem('score_system_session_token', 'stale-bad-token');
    render(<App api={api} />);
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();
  });

  it('returns to login when an in-memory session expires after reload', async () => {
    const user = userEvent.setup();
    let currentMs = Date.parse('2026-12-12T10:00:00.000Z');
    const api = createTestApiClient(
      [
        {
          id: 'u-teacher',
          username: 'teacher1',
          password: 'Teacher123!',
          fullName: 'ครูสมศรี ใจดี',
          role: 'teacher',
        },
      ],
      { now: () => currentMs },
    );

    const firstRender = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    firstRender.unmount();

    currentMs += 13 * 60 * 60 * 1000;
    render(<App api={api} />);
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();
  });

  it('allows an authenticated user to change their password and log in with the new password', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));

    await user.type(screen.getByLabelText('รหัสผ่านปัจจุบัน'), 'Teacher123!');
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), 'UpdatedPass999!');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'Mismatch999!');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน',
    );

    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน',
    );

    await user.clear(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'));
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'UpdatedPass999!');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว',
    );

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'UpdatedPass999!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
  });

  it('preserves stored token and offers retry when session restore fails due to transient server/network error', async () => {
    const user = userEvent.setup();
    const baseApi = createTestApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);
    const auth = await baseApi.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });
    window.localStorage.setItem('score_system_session_token', auth.token);

    let failOnce = true;
    const flakyApi = {
      ...baseApi,
      async getSession(token: string) {
        if (failOnce) {
          failOnce = false;
          throw new ApiError(
            'INTERNAL_ERROR',
            'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่',
          );
        }
        return baseApi.getSession(token);
      },
    };

    render(<App api={flakyApi} />);

    expect(
      await screen.findByText(/ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้/),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('score_system_session_token')).toBe(
      auth.token,
    );

    await user.click(screen.getByRole('button', { name: 'ลองเชื่อมต่อใหม่' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
  });

  it('displays the automatic retry banner in App when HTTP transport retries transient failures', async () => {
    const user = userEvent.setup();
    let releaseDelay: (() => void) | null = null;
    let loginAttempts = 0;

    const api = createHttpApiClient('https://script.google.com/macros/s/test/exec', {
      maxRetries: 3,
      delayImpl: () =>
        new Promise<void>((resolve) => {
          releaseDelay = resolve;
        }),
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          action?: string;
        };
        if (body.action === 'getSchoolProfile') {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                schoolName: 'โรงเรียนตัวอย่าง',
                logoDataUrl: null,
                directorName: '',
                directorTitle: 'ผู้อำนวยการโรงเรียน',
              },
            }),
            { status: 200 },
          );
        }
        if (body.action === 'login') {
          loginAttempts += 1;
          if (loginAttempts === 1) {
            return new Response('Too many requests', { status: 429 });
          }
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                token: 'tok-teacher-1',
                expiresAt: '2026-12-13T22:00:00.000Z',
                account: {
                  id: 'u-teacher',
                  username: 'teacher1',
                  fullName: 'ครูสมศรี ใจดี',
                  role: 'teacher',
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: [] }), {
          status: 200,
        });
      },
    });

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(
      await screen.findByText(/ระบบกำลังลองเชื่อมต่อใหม่อัตโนมัติ \(ครั้งที่ 1\/3\)/),
    ).toBeInTheDocument();

    releaseDelay!();
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByText(/ระบบกำลังลองเชื่อมต่อใหม่อัตโนมัติ/),
      ).not.toBeInTheDocument();
    });
  });

  it('redirects Teacher back to Login with a notice when session becomes UNAUTHORIZED mid-session on a normal screen', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'AdminPassword1!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);
    const adminAuth = await api.login({
      username: 'admin',
      password: 'AdminPassword1!',
    });

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();

    // Admin resets teacher password -> revokes teacher session immediately
    await api.resetTeacherPassword({
      token: adminAuth.token,
      teacherId: 'u-teacher',
      newPassword: 'ResetPassword99!',
    });

    await user.click(screen.getByRole('button', { name: 'รีเซ็ตรหัสผ่านนักเรียน' }));

    expect(
      await screen.findByRole('button', { name: 'เข้าสู่ระบบ' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('score_system_session_token')).toBeNull();
    expect(
      screen.getByText(/เซสชันไม่ถูกต้องหรือหมดอายุ|กรุณาเข้าสู่ระบบใหม่/),
    ).toBeInTheDocument();
  });

  it('keeps ScoreEntryGridView mounted with a warning banner when session expires while teacher has unsaved score edits', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'AdminPassword1!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);
    const adminAuth = await api.login({
      username: 'admin',
      password: 'AdminPassword1!',
    });
    const term = await api.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    const teacherAuth = await api.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });
    await api.createTeachingAssignment({
      token: teacherAuth.token,
      termId: term.id,
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์',
      gradeLevel: 'ม.1',
      room: '1',
      maxScores: {
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 25,
        final: 30,
      },
    });
    await api.logout(teacherAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'กรอกและนำเข้าคะแนน' }));
    const scoreInput = await screen.findByLabelText(
      /คะแนน .+ ของ เด็กชายกิตติ ใจดี/,
    );
    await user.clear(scoreInput);
    await user.type(scoreInput, '21');

    // Revoke teacher session before saving
    await api.resetTeacherPassword({
      token: adminAuth.token,
      teacherId: 'u-teacher',
      newPassword: 'ResetPassword99!',
    });

    await user.click(screen.getByRole('button', { name: 'บันทึกคะแนน' }));

    // Grid stays mounted with unsaved value preserved, and expiry banner with login CTA is shown
    expect(
      await screen.findByRole('button', { name: 'ไปหน้าเข้าสู่ระบบ' }),
    ).toBeInTheDocument();
    expect(scoreInput).toHaveValue('21');

    await user.click(screen.getByRole('button', { name: 'ไปหน้าเข้าสู่ระบบ' }));
    expect(
      await screen.findByRole('button', { name: 'เข้าสู่ระบบ' }),
    ).toBeInTheDocument();
  });
});
