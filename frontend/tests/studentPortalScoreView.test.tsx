import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StudentPortalApp } from '../src/student/StudentPortalApp.js';
import { createTestApiClient } from './testApiClient.js';

async function seedMultiTermStudentPortal() {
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
  const teacherToken = (
    await api.login({ username: 'teacher1', password: 'TeacherPassword1!' })
  ).token;

  await api.updateSchoolProfile({
    token: adminToken,
    schoolName: 'โรงเรียนตัวอย่างวิทยา',
    logoDataUrl: null,
  });

  // Past Academic Term 1/2568 (released)
  const term1 = await api.createTerm({
    token: adminToken,
    academicYear: '2568',
    termNumber: '1',
    displayLabel: '1/2568',
    activate: true,
  });
  await api.setGradingPeriodStatus({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });
  await api.setGradingPeriodStatus({
    token: adminToken,
    termId: term1.id,
    periodKey: 'midterm',
    status: 'open',
  });
  const s1 = await api.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 5,
    status: 'active',
  });
  const pastMath = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term1.id,
    gradeLevel: 'ม.1',
    room: '1',
    subjectCode: 'ค21101',
    subjectName: 'คณิตศาสตร์ 1',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: pastMath.id,
    updates: [
      { studentId: s1.id, periodKey: 'pre_midterm', value: 21 },
      { studentId: s1.id, periodKey: 'midterm', value: 16 },
    ],
  });
  await api.submitGradingPeriod({
    token: teacherToken,
    assignmentId: pastMath.id,
    periodKey: 'pre_midterm',
  });
  await api.submitGradingPeriod({
    token: teacherToken,
    assignmentId: pastMath.id,
    periodKey: 'midterm',
  });
  await api.setGradingPeriodRelease({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    released: true,
  });
  await api.setGradingPeriodRelease({
    token: adminToken,
    termId: term1.id,
    periodKey: 'midterm',
    released: true,
  });

  // Current Active Academic Term 1/2569 (unreleased initially)
  const term2 = await api.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  for (const periodKey of ['pre_midterm', 'midterm', 'post_midterm'] as const) {
    await api.setGradingPeriodStatus({
      token: adminToken,
      termId: term2.id,
      periodKey,
      status: 'open',
    });
  }

  const classmate = await api.upsertStudent({
    token: adminToken,
    termId: term2.id,
    studentCode: '69005',
    fullName: 'เด็กหญิงสมใจ เพื่อนร่วมห้อง',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 1,
    status: 'active',
  });

  const eng = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'อ22101',
    subjectName: 'ภาษาอังกฤษ 3',
    maxScores: { pre_midterm: 20, midterm: 20, post_midterm: 30, final: 30 },
  });
  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: eng.id,
    updates: [{ studentId: classmate.id, periodKey: 'midterm', value: 18 }],
  });
  await api.submitGradingPeriod({
    token: teacherToken,
    assignmentId: eng.id,
    periodKey: 'midterm',
  });

  const s2 = await api.upsertStudent({
    token: adminToken,
    termId: term2.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 2,
    status: 'active',
  });

  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: eng.id,
    updates: [
      { studentId: classmate.id, periodKey: 'pre_midterm', value: 16 },
      { studentId: s2.id, periodKey: 'pre_midterm', value: 0 },
    ],
  });
  await api.submitGradingPeriod({
    token: teacherToken,
    assignmentId: eng.id,
    periodKey: 'pre_midterm',
  });

  const thai = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ท22101',
    subjectName: 'ภาษาไทย 3',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: thai.id,
    updates: [
      { studentId: classmate.id, periodKey: 'pre_midterm', value: 20 },
      { studentId: classmate.id, periodKey: 'midterm', value: 15 },
      { studentId: classmate.id, periodKey: 'post_midterm', value: 20 },
      { studentId: s2.id, periodKey: 'pre_midterm', value: 12.5 },
      { studentId: s2.id, periodKey: 'midterm', value: 9.5 },
      { studentId: s2.id, periodKey: 'post_midterm', value: 24 },
    ],
  });
  for (const periodKey of ['pre_midterm', 'midterm', 'post_midterm'] as const) {
    await api.submitGradingPeriod({
      token: teacherToken,
      assignmentId: thai.id,
      periodKey,
    });
  }

  const sci = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ว22101',
    subjectName: 'วิทยาศาสตร์ 3',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: sci.id,
    updates: [{ studentId: s2.id, periodKey: 'pre_midterm', value: 19 }],
  });

  // Activate student 69001 account so login lands directly in active portal
  const firstLogin = await api.studentLogin({
    studentCode: '69001',
    password: '69001',
  });
  await api.studentChangePassword({
    token: firstLogin.token,
    newPassword: 'StudentPass1',
  });

  return { api, adminToken, term1, term2 };
}

describe('Student Portal released score view, below-half highlights, and multi-term switching UI', () => {
  it('shows empty-release message on current term and allows switching to a past term with released scores', async () => {
    const user = userEvent.setup();
    const { api, term1 } = await seedMultiTermStudentPortal();

    render(<StudentPortalApp api={api} />);
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'StudentPass1');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    // Current term 1/2569 has no released Grading Periods yet
    expect(
      await screen.findByText('ยังไม่มีการประกาศผลคะแนนในภาคเรียนนี้'),
    ).toBeInTheDocument();
    expect(screen.getByText(/ม\.2\/3/)).toBeInTheDocument();

    // Switch to past Academic Term 1/2568
    const termSelect = screen.getByLabelText('เลือกภาคเรียน');
    await user.selectOptions(termSelect, term1.id);

    expect(await screen.findByText('คณิตศาสตร์ 1')).toBeInTheDocument();
    expect(screen.getByText(/ม\.1\/1/)).toBeInTheDocument();
    expect(screen.getByText(/เลขที่ 5/)).toBeInTheDocument();
    expect(screen.getByText('21 / 25')).toBeInTheDocument();
    expect(screen.getByText('16 / 20')).toBeInTheDocument();
    expect(screen.getByText('37 / 45')).toBeInTheDocument();
  });

  it('displays only released periods, masks draft scores as pending, distinguishes 0 vs blank, highlights below-half scores, and shows released-only totals', async () => {
    const user = userEvent.setup();
    const { api, adminToken, term2 } = await seedMultiTermStudentPortal();

    await api.setGradingPeriodRelease({
      token: adminToken,
      termId: term2.id,
      periodKey: 'pre_midterm',
      released: true,
    });
    await api.setGradingPeriodRelease({
      token: adminToken,
      termId: term2.id,
      periodKey: 'midterm',
      released: true,
    });

    render(<StudentPortalApp api={api} />);
    await user.type(screen.getByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'StudentPass1');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ภาษาไทย 3')).toBeInTheDocument();

    // Unreleased post_midterm is completely absent
    expect(screen.queryByText(/หลังกลางภาค/)).not.toBeInTheDocument();
    expect(screen.queryByText('24 / 25')).not.toBeInTheDocument();

    // Thai row: 12.5/25 (exact half, NOT below half), 9.5/20 (below half), total 22/45
    const thaiRow = screen.getByText('ภาษาไทย 3').closest('tr')!;
    expect(within(thaiRow).getByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    expect(within(thaiRow).getByText('12.5 / 25')).toBeInTheDocument();
    const preMidtermThaiCell = within(thaiRow)
      .getByText('12.5 / 25')
      .closest('td')!;
    expect(preMidtermThaiCell).not.toHaveAttribute('data-below-half', 'true');

    const midtermThaiCell = within(thaiRow)
      .getByText('9.5 / 20')
      .closest('td')!;
    expect(midtermThaiCell).toHaveAttribute('data-below-half', 'true');
    expect(within(midtermThaiCell).getByText('ต่ำกว่าครึ่ง')).toBeInTheDocument();
    expect(within(thaiRow).getByText('22 / 45')).toBeInTheDocument();

    // Science row: draft (19) and not_started show รอครูส่งคะแนน, never leak 19
    const sciRow = screen.getByText('วิทยาศาสตร์ 3').closest('tr')!;
    expect(within(sciRow).getAllByText('รอครูส่งคะแนน')).toHaveLength(2);
    expect(within(sciRow).queryByText(/19/)).not.toBeInTheDocument();
    expect(within(sciRow).getByText('- / 45')).toBeInTheDocument();

    // English row: 0/20 is below half; blank is '-' and NOT below half; total 0/40
    const engRow = screen.getByText('ภาษาอังกฤษ 3').closest('tr')!;
    const preMidtermEngCell = within(engRow)
      .getByText('0 / 20')
      .closest('td')!;
    expect(preMidtermEngCell).toHaveAttribute('data-below-half', 'true');
    expect(within(preMidtermEngCell).getByText('ต่ำกว่าครึ่ง')).toBeInTheDocument();

    const blankEngCell = within(engRow).getByText('-').closest('td')!;
    expect(blankEngCell).not.toHaveAttribute('data-below-half', 'true');
    expect(within(engRow).getByText('0 / 40')).toBeInTheDocument();
  });
});
