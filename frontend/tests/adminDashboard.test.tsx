import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';
import { buildConsolidatedExportSheets } from '../src/utils/adminExport.js';

describe('Admin Submission Dashboard, Override Unlock, and Export UI', () => {
  it('filters Teaching Assignments, toggles per-assignment period override unlock, inspects details, and builds consolidated export sheets', async () => {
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
        fullName: 'ครูสมศรี',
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
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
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
    await api.saveScoreBatch({
      token: teacherAuth.token,
      assignmentId: assignment.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 21 }],
    });
    await api.submitGradingPeriod({
      token: teacherAuth.token,
      assignmentId: assignment.id,
      periodKey: 'pre_midterm',
    });
    await api.logout(teacherAuth.token);

    const adminAuth2 = await api.login({ username: 'admin', password: 'Password123!' });
    await api.setGradingPeriodStatus({
      token: adminAuth2.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'locked',
    });
    const exportData = await api.getConsolidatedExportData({
      token: adminAuth2.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    const sheets = buildConsolidatedExportSheets(exportData);
    expect(sheets.length).toBeGreaterThanOrEqual(2);
    expect(sheets[0]?.rows[1]).toContain(21);
    await api.logout(adminAuth2.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'แดชบอร์ดและส่งออกข้อมูล' }),
    );

    const assignmentRow = (await screen.findByText(/ว21101/)).closest('tr')!;
    expect(within(assignmentRow).getByText('ส่งแล้ว')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'ปลดล็อก ก่อนกลางภาค' }),
    );
    expect(
      await screen.findByRole('button', { name: 'ล็อกคืน ก่อนกลางภาค' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ดูคะแนน' }));
    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();
  });
});
