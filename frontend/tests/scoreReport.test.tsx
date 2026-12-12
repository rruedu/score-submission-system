import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('Printable Score Reports UI', () => {
  it('renders Class Summary and Individual Slips for Draft/Open/Locked visible periods while hiding Hidden periods and distinguishing 0 from blank', async () => {
    const user = userEvent.setup();
    const api = createInMemoryApiClient([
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

    const adminAuth = await api.login({ username: 'admin', password: 'Password123!' });
    const term = await api.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    const s1 = await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 2,
      status: 'active',
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'midterm',
      status: 'locked',
    });
    await api.logout(adminAuth.token);

    const teacherAuth = await api.login({ username: 'teacher1', password: 'Teacher123!' });
    const assignment = await api.createTeachingAssignment({
      token: teacherAuth.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์ 1',
      maxScores: {
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 25,
        final: 30,
      },
    });
    // Leave s2 blank and s1 = 0 (Draft status!)
    await api.saveScoreBatch({
      token: teacherAuth.token,
      assignmentId: assignment.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 0 }],
    });
    await api.logout(teacherAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }));

    expect(await screen.findByText(/รายงานผลคะแนนรวมทั้งห้อง/)).toBeInTheDocument();
    expect(screen.queryByText(/หลังกลางภาค/)).not.toBeInTheDocument();

    const row1 = screen.getByText('เด็กชายกิตติ').closest('tr')!;
    expect(within(row1).getAllByText('0').length).toBeGreaterThanOrEqual(1);

    const row2 = screen.getByText('เด็กหญิงมานี').closest('tr')!;
    expect(within(row2).getAllByText('-').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'โหมดใบแจ้งรายบุคคล' }));
    expect(await screen.findAllByText(/ลงชื่อผู้ปกครอง/)).toHaveLength(2);
  });
});
