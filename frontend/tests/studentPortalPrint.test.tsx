import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentPortalApp } from '../src/student/StudentPortalApp.js';
import { createTestApiClient } from './testApiClient.js';

const SAMPLE_LOGO_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SAMPLE_SIG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function seedSchoolForStudentPrint() {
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

  // Set School Profile with logo + director and electronic signatures to verify ZERO signatures leak into student print
  await api.updateSchoolProfile({
    token: adminToken,
    schoolName: 'โรงเรียนตัวอย่างวิทยา',
    logoDataUrl: SAMPLE_LOGO_DATA_URL,
    directorName: 'นายสมชาย ผู้อำนวยการ',
    directorTitle: 'ผู้อำนวยการโรงเรียน',
  });
  await api.updateDirectorSignature({
    token: adminToken,
    signatureDataUrl: SAMPLE_SIG_DATA_URL,
  });
  await api.updateMySignature({
    token: teacherToken,
    signatureDataUrl: SAMPLE_SIG_DATA_URL,
  });

  const term = await api.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  await api.setGradingPeriodStatus({
    token: adminToken,
    termId: term.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });
  await api.setGradingPeriodStatus({
    token: adminToken,
    termId: term.id,
    periodKey: 'midterm',
    status: 'open',
  });

  const classmate = await api.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69005',
    fullName: 'เด็กหญิงสมใจ เพื่อนร่วมห้อง',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 1,
    status: 'active',
  });

  // English submitted for midterm before 69001 joins -> 69001 has blank cell '-'
  const eng = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term.id,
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

  const student = await api.upsertStudent({
    token: adminToken,
    termId: term.id,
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
      { studentId: classmate.id, periodKey: 'pre_midterm', value: 15 },
      { studentId: student.id, periodKey: 'pre_midterm', value: 8 },
    ],
  });
  await api.submitGradingPeriod({
    token: teacherToken,
    assignmentId: eng.id,
    periodKey: 'pre_midterm',
  });

  // Science remains unsubmitted (draft) -> รอครูส่งคะแนน
  const sci = await api.createTeachingAssignment({
    token: teacherToken,
    termId: term.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ว22101',
    subjectName: 'วิทยาศาสตร์ 3',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  await api.saveScoreBatch({
    token: teacherToken,
    assignmentId: sci.id,
    updates: [{ studentId: student.id, periodKey: 'pre_midterm', value: 21 }],
  });

  // Activate 69001
  const initLogin = await api.studentLogin({
    studentCode: '69001',
    password: '69001',
  });
  await api.studentChangePassword({
    token: initLogin.token,
    newPassword: 'StudentPass1',
  });

  return { api, adminToken, term };
}

async function loginAsStudent(
  user: ReturnType<typeof userEvent.setup>,
  studentCode: string,
  password: string,
) {
  await user.type(screen.getByLabelText('รหัสนักเรียน'), studentCode);
  await user.type(screen.getByLabelText('รหัสผ่าน'), password);
  await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
}

describe('Student Portal unofficial print / Save-PDF score summary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides the print button when no Grading Period is released for the selected Academic Term', async () => {
    const user = userEvent.setup();
    const { api } = await seedSchoolForStudentPrint();

    render(<StudentPortalApp api={api} />);
    expect(
      screen.getByText('ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ'),
    ).toHaveClass('no-print');
    await loginAsStudent(user, '69001', 'StudentPass1');

    expect(
      await screen.findByText('ยังไม่มีการประกาศผลคะแนนในภาคเรียนนี้'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /พิมพ์|PDF/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('เอกสารตรวจสอบผลคะแนนออนไลน์ (ไม่เป็นทางการ)'),
    ).not.toBeInTheDocument();
  });

  it('shows Print / Save PDF trigger when periods are released, renders complete unofficial summary without electronic signatures, and marks interactive chrome no-print', async () => {
    const user = userEvent.setup();
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { api, adminToken, term } = await seedSchoolForStudentPrint();

    await api.setGradingPeriodRelease({
      token: adminToken,
      termId: term.id,
      periodKey: 'pre_midterm',
      released: true,
    });
    await api.setGradingPeriodRelease({
      token: adminToken,
      termId: term.id,
      periodKey: 'midterm',
      released: true,
    });

    render(<StudentPortalApp api={api} />);
    expect(
      screen.getByText('ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ'),
    ).toHaveClass('no-print');
    await loginAsStudent(user, '69001', 'StudentPass1');

    expect(await screen.findByText('ภาษาอังกฤษ 3')).toBeInTheDocument();

    // Released Grading Period columns shown; unreleased columns omitted
    expect(
      screen.getByRole('columnheader', { name: 'ก่อนกลางภาค' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'กลางภาค' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'หลังกลางภาค' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'ปลายภาค' }),
    ).not.toBeInTheDocument();

    // Print / Save PDF button is available and triggers window.print()
    const printButton = screen.getByRole('button', {
      name: /พิมพ์ \/ บันทึก PDF/,
    });
    expect(printButton).toBeEnabled();
    await user.click(printButton);
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Interactive chrome and developer credit footer are marked no-print for clean A4 print output
    expect(screen.getByRole('banner')).toHaveClass('no-print');
    expect(screen.getByLabelText('เลือกภาคเรียน').closest('.no-print')).toBeTruthy();
    expect(printButton.closest('.no-print')).toBeTruthy();
    const portalFooter = screen.getByText('ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ');
    expect(portalFooter).toHaveClass('no-print');
    expect(portalFooter.closest('.student-score-document')).toBeNull();

    // Printable header includes School Profile logo + name, term, and student identity
    const printHeader = screen.getByLabelText('หัวเอกสารสรุปผลคะแนน');
    expect(
      within(printHeader).getByText('โรงเรียนตัวอย่างวิทยา'),
    ).toBeInTheDocument();
    expect(
      within(printHeader).getByAltText('โลโก้โรงเรียน'),
    ).toHaveAttribute('src', SAMPLE_LOGO_DATA_URL);
    expect(within(printHeader).getByText(/1\/2569/)).toBeInTheDocument();

    // Student identity & released scores accuracy (below-half, blank '-', pending 'รอครูส่งคะแนน', released total)
    expect(screen.getByText('เด็กชายกิตติ ใจดี')).toBeInTheDocument();
    expect(screen.getByText(/69001/)).toBeInTheDocument();
    expect(screen.getByText(/ม\.2\/3/)).toBeInTheDocument();
    expect(screen.getByText(/เลขที่ 2/)).toBeInTheDocument();

    const engRow = screen.getByText('ภาษาอังกฤษ 3').closest('tr')!;
    const engPreCell = within(engRow).getByText('8 / 20').closest('td')!;
    expect(engPreCell).toHaveAttribute('data-below-half', 'true');
    expect(within(engPreCell).getByText('ต่ำกว่าครึ่ง')).toBeInTheDocument();
    expect(within(engRow).getByText('-')).toBeInTheDocument();
    expect(within(engRow).getByText('8 / 40')).toBeInTheDocument();

    const sciRow = screen.getByText('วิทยาศาสตร์ 3').closest('tr')!;
    expect(within(sciRow).getAllByText('รอครูส่งคะแนน')).toHaveLength(2);
    expect(within(sciRow).getByText('- / 45')).toBeInTheDocument();

    // Explicit unofficial disclaimer footer
    expect(
      screen.getByText('เอกสารตรวจสอบผลคะแนนออนไลน์ (ไม่เป็นทางการ)'),
    ).toBeInTheDocument();

    // Zero electronic signatures, signature lines, or director signature blocks
    expect(screen.queryByText(/ลงชื่อ/)).not.toBeInTheDocument();
    expect(screen.queryByAltText(/ลายเซ็น/)).not.toBeInTheDocument();
    expect(screen.queryByText('นายสมชาย ผู้อำนวยการ')).not.toBeInTheDocument();
    expect(screen.queryByText(/เกรด/)).not.toBeInTheDocument();
  });
});
