import { ApiError } from '@shared/index.js';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App.js';
import { StudentPortalApp } from '../src/student/StudentPortalApp.js';
import { createTestApiClient } from './testApiClient.js';

async function seedSchoolWithActiveAndWithdrawnStudents(now?: () => number) {
  const api = createTestApiClient(
    [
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
        password: 'TeacherPassword1!',
        fullName: 'ครูสมศรี',
        role: 'teacher',
      },
    ],
    now ? { now } : {},
  );

  const adminLogin = await api.login({
    username: 'admin',
    password: 'AdminPassword1!',
  });
  await api.updateSchoolProfile({
    token: adminLogin.token,
    schoolName: 'โรงเรียนตัวอย่างวิทยา',
    logoDataUrl: null,
  });
  const term = await api.createTerm({
    token: adminLogin.token,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  await api.upsertStudent({
    token: adminLogin.token,
    termId: term.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  await api.upsertStudent({
    token: adminLogin.token,
    termId: term.id,
    studentCode: '69002',
    fullName: 'เด็กหญิงมานี ลาออก',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'withdrawn',
  });

  return { api, adminToken: adminLogin.token, term };
}

describe('Student Portal authentication, first-login change, and portal separation UI', () => {
  it('shows School Profile logo and name and subtle switch links on both login screens, and keeps session storage isolated', async () => {
    const user = userEvent.setup();
    const { api } = await seedSchoolWithActiveAndWithdrawnStudents();

    const teacherAdminView = render(<App api={api} />);
    expect(await screen.findByText('โรงเรียนตัวอย่างวิทยา')).toBeInTheDocument();
    const toStudentLink = screen.getByRole('link', {
      name: /พอร์ทัลนักเรียน/,
    });
    expect(toStudentLink.getAttribute('href')).toMatch(/student\/$/);

    // Log in as Teacher on root portal -> stores under score_system_session_token
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'TeacherPassword1!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี')).toBeInTheDocument();
    const teacherToken = window.localStorage.getItem(
      'score_system_session_token',
    );
    expect(teacherToken).toBeTruthy();
    teacherAdminView.unmount();

    // Render Student Portal -> NOT logged in despite Teacher session existing in localStorage
    render(<StudentPortalApp api={api} />);
    expect(await screen.findByText('โรงเรียนตัวอย่างวิทยา')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'พอร์ทัลนักเรียน' }),
    ).toBeInTheDocument();
    const toTeacherAdminLink = screen.getByRole('link', {
      name: /ครูและแอดมิน/,
    });
    expect(toTeacherAdminLink.getAttribute('href')).toMatch(/\/$/);
    // Teacher token remains untouched
    expect(window.localStorage.getItem('score_system_session_token')).toBe(
      teacherToken,
    );
  });

  it('forces first-login password change with validation, persists active session across reload, supports voluntary change, logout, and 2-hour expiry', async () => {
    const user = userEvent.setup();
    let currentMs = Date.parse('2026-12-13T10:00:00.000Z');
    const { api } = await seedSchoolWithActiveAndWithdrawnStudents(
      () => currentMs,
    );

    const firstRender = render(<StudentPortalApp api={api} />);

    // First login using student_code as initial password
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('รหัสผ่าน'), '69001');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    // Forced password change screen appears; main portal logout/menu is not shown
    expect(
      await screen.findByRole('heading', { name: 'ตั้งรหัสผ่านใหม่' }),
    ).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBeNull();

    // Reject password equal to student_code
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), '69001');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), '69001');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสนักเรียน',
    );
    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));

    // Set valid personal password
    await user.clear(screen.getByLabelText('รหัสผ่านใหม่'));
    await user.clear(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'));
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), 'StudentPass1');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'StudentPass1');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    // Lands straight in active Student Portal with student identity
    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();
    expect(screen.getByText(/69001/)).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBeTruthy();

    // Reload restores active session
    firstRender.unmount();
    const secondRender = render(<StudentPortalApp api={api} />);
    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();

    // Voluntary password change inside portal
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));
    await user.type(screen.getByLabelText('รหัสผ่านปัจจุบัน'), 'StudentPass1');
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), 'StudentPass2');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'StudentPass2');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว',
    );

    // Advance 2 hours -> reload returns to Student Login due to token expiry
    secondRender.unmount();
    currentMs += 2 * 60 * 60 * 1000;
    const thirdRender = render(<StudentPortalApp api={api} />);
    expect(
      await screen.findByRole('heading', { name: 'พอร์ทัลนักเรียน' }),
    ).toBeInTheDocument();

    // Sign in with the new personal password directly into active portal
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'StudentPass2');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();

    // Logout clears student token and returns to login screen
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'พอร์ทัลนักเรียน' }),
    ).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBeNull();
    thirdRender.unmount();
  });

  it('rejects withdrawn students and displays 5-attempt lockout error message', async () => {
    const user = userEvent.setup();
    const { api } = await seedSchoolWithActiveAndWithdrawnStudents();

    render(<StudentPortalApp api={api} />);

    // Withdrawn student denied
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69002');
    await user.type(screen.getByLabelText('รหัสผ่าน'), '69002');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(/ลาออก|พ้นสภาพ/);
    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));

    // 5 failed password attempts trigger 15-minute lockout message
    await user.clear(screen.getByLabelText('รหัสนักเรียน'));
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    for (let i = 0; i < 5; i += 1) {
      await user.clear(screen.getByLabelText('รหัสผ่าน'));
      await user.type(screen.getByLabelText('รหัสผ่าน'), `wrong-${i}`);
      await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
      const dialog = await screen.findByRole('dialog');
      if (i === 4) {
        expect(dialog).toHaveTextContent(/15 นาที/);
      }
      await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    }
  });

  it('preserves student token and offers retry when studentGetSession fails due to transient error', async () => {
    const user = userEvent.setup();
    const { api: baseApi } = await seedSchoolWithActiveAndWithdrawnStudents();
    const init = await baseApi.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const active = await baseApi.studentChangePassword({
      token: init.token,
      newPassword: 'StudentPass1',
    });
    window.localStorage.setItem(
      'score_system_student_session_token',
      active.token,
    );

    let failOnce = true;
    const flakyApi = {
      ...baseApi,
      async studentGetSession(token: string) {
        if (failOnce) {
          failOnce = false;
          throw new ApiError(
            'INTERNAL_ERROR',
            'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่',
          );
        }
        return baseApi.studentGetSession(token);
      },
    };

    render(<StudentPortalApp api={flakyApi} />);

    expect(
      await screen.findByText(/ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้/),
    ).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBe(active.token);

    await user.click(screen.getByRole('button', { name: 'ลองเชื่อมต่อใหม่' }));
    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();
  });

  it('returns student to Student Login with notice when session becomes UNAUTHORIZED during voluntary password change', async () => {
    const user = userEvent.setup();
    const { api, adminToken } = await seedSchoolWithActiveAndWithdrawnStudents();
    const init = await api.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const active = await api.studentChangePassword({
      token: init.token,
      newPassword: 'StudentPass1',
    });
    window.localStorage.setItem(
      'score_system_student_session_token',
      active.token,
    );

    render(<StudentPortalApp api={api} />);
    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));

    // Admin resets student password in background -> revokes active token
    await api.resetStudentPassword({
      token: adminToken,
      studentCode: '69001',
    });

    await user.type(screen.getByLabelText('รหัสผ่านปัจจุบัน'), 'StudentPass1');
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), 'StudentPass2');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'StudentPass2');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    expect(
      await screen.findByRole('heading', { name: 'พอร์ทัลนักเรียน' }),
    ).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBeNull();
    expect(
      screen.getByText(/เซสชันนักเรียนถูกยกเลิก|กรุณาเข้าสู่ระบบใหม่/),
    ).toBeInTheDocument();
  });

  it('preserves expiry notice via single session guard when studentGetScoreView returns UNAUTHORIZED', async () => {
    const { api } = await seedSchoolWithActiveAndWithdrawnStudents();
    const init = await api.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const active = await api.studentChangePassword({
      token: init.token,
      newPassword: 'StudentPass1',
    });
    window.localStorage.setItem(
      'score_system_student_session_token',
      active.token,
    );

    const expiredViewApi = {
      ...api,
      studentGetScoreView: async () => {
        throw new ApiError(
          'UNAUTHORIZED',
          'เซสชันนักเรียนหมดอายุ กรุณาเข้าสู่ระบบใหม่',
        );
      },
    };

    render(<StudentPortalApp api={expiredViewApi} />);

    expect(
      await screen.findByRole('heading', { name: 'พอร์ทัลนักเรียน' }),
    ).toBeInTheDocument();
    expect(
      window.localStorage.getItem('score_system_student_session_token'),
    ).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'เซสชันนักเรียนหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    );
  });
});
