import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App.js';
import { StudentPortalApp } from '../src/student/StudentPortalApp.js';
import { createTestApiClient } from './testApiClient.js';

async function seedSchoolWithStudentsAndAccounts() {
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
      password: 'TeacherPassword1!',
      fullName: 'ครูสมศรี ใจดี',
      role: 'teacher',
    },
  ]);

  const adminToken = (
    await api.login({ username: 'admin', password: 'AdminPassword1!' })
  ).token;

  const term = await api.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });

  await api.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  await api.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69002',
    fullName: 'เด็กหญิงมานี ขยัน',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 2,
    status: 'active',
  });

  // Activate 69001 with custom password
  const init1 = await api.studentLogin({
    studentCode: '69001',
    password: '69001',
  });
  const active1 = await api.studentChangePassword({
    token: init1.token,
    newPassword: 'PersonalPass1',
  });

  return {
    api,
    adminToken,
    term,
    student1ActiveToken: active1.token,
  };
}

describe('Teacher & Admin Student Password Reset UI', () => {
  it('lets a cross-room Teacher filter/search students in รีเซ็ตรหัสผ่านนักเรียน, reset password, invalidate prior token, clear lockout, and force password change on next login', async () => {
    const user = userEvent.setup();
    const { api, adminToken, student1ActiveToken } =
      await seedSchoolWithStudentsAndAccounts();

    // Trigger 5-attempt lockout on 69001 before Teacher resets
    for (let i = 0; i < 5; i += 1) {
      await expect(
        api.studentLogin({ studentCode: '69001', password: 'wrong' }),
      ).rejects.toThrow();
    }

    const teacherApp = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'TeacherPassword1!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'รีเซ็ตรหัสผ่านนักเรียน' }),
    );

    expect(await screen.findByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();
    expect(screen.getByText('เด็กหญิงมานี ขยัน')).toBeInTheDocument();

    // Filter by grade level ม.2 and room 3 -> shows only 69002
    await user.selectOptions(screen.getByLabelText('กรองระดับชั้น'), 'ม.2');
    await user.selectOptions(screen.getByLabelText('กรองห้อง'), '3');
    expect(screen.queryByText('เด็กชายกิตติ ใจดี')).not.toBeInTheDocument();
    expect(screen.getByText('เด็กหญิงมานี ขยัน')).toBeInTheDocument();

    // Clear filters and search by name (มานี) then by student code (69001)
    await user.selectOptions(screen.getByLabelText('กรองระดับชั้น'), '');
    await user.type(screen.getByLabelText('ค้นหานักเรียน'), 'มานี');
    expect(screen.getByText('เด็กหญิงมานี ขยัน')).toBeInTheDocument();
    expect(screen.queryByText('เด็กชายกิตติ ใจดี')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('ค้นหานักเรียน'));
    await user.type(screen.getByLabelText('ค้นหานักเรียน'), '69001');
    expect(screen.getByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();
    expect(screen.queryByText('เด็กหญิงมานี ขยัน')).not.toBeInTheDocument();

    const row69001 = screen.getByText('เด็กชายกิตติ ใจดี').closest('tr')!;
    expect(within(row69001).getByText('ตั้งรหัสผ่านแล้ว')).toBeInTheDocument();

    // Reset 69001 password with confirmation
    await user.click(
      within(row69001).getByRole('button', { name: /รีเซ็ตรหัสผ่าน/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันรีเซ็ตรหัสผ่าน' }),
    );

    // Password status immediately refreshes to default
    expect(
      await within(row69001).findByText('รหัสผ่านเริ่มต้น (รหัสนักเรียน)'),
    ).toBeInTheDocument();

    // Prior active token is immediately invalidated
    await expect(api.studentGetSession(student1ActiveToken)).rejects.toThrow();

    // Audit Logs contain RESET_STUDENT_PASSWORD
    const logs = await api.listAuditLogs({ token: adminToken, limit: 50 });
    expect(
      logs.some(
        (l) =>
          l.actionType === 'RESET_STUDENT_PASSWORD' &&
          l.targetEntityId === '69001',
      ),
    ).toBe(true);

    teacherApp.unmount();

    // Lockout cleared & student forced to set a new password when signing in with 69001
    render(<StudentPortalApp api={api} />);
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('รหัสผ่าน'), '69001');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(
      await screen.findByRole('heading', { name: 'ตั้งรหัสผ่านใหม่' }),
    ).toBeInTheDocument();
  });

  it('displays password status badge and inline reset button inside Admin Student Roster view', async () => {
    const user = userEvent.setup();
    const { api } = await seedSchoolWithStudentsAndAccounts();

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'AdminPassword1!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'ทะเบียนนักเรียนกลาง' }),
    );

    const row69001 = (await screen.findByText('เด็กชายกิตติ ใจดี')).closest(
      'tr',
    )!;
    expect(
      await within(row69001).findByText('ตั้งรหัสผ่านแล้ว'),
    ).toBeInTheDocument();

    await user.click(
      within(row69001).getByRole('button', { name: /รีเซ็ตรหัสผ่าน/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันรีเซ็ตรหัสผ่าน' }),
    );

    expect(
      await within(row69001).findByText('รหัสผ่านเริ่มต้น (รหัสนักเรียน)'),
    ).toBeInTheDocument();
  });
});
