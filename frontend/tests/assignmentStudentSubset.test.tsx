import type { RoomScoreReportData } from '@shared/index.js';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App.js';
import { StudentScoreReportPage } from '../src/app/reports/StudentScoreReportPage.js';
import { buildRoomFollowUpSummary } from '../src/utils/followUpReport.js';
import { createTestApiClient } from './testApiClient.js';

describe('Optional Teaching Assignment Student Subset UI & Reports', () => {
  it('lets Teacher create a single-room subset assignment, edit enrolled students with scored-student warning, and switch back to whole room', async () => {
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

    const adminAuth = await api.login({
      username: 'admin',
      password: 'Password123!',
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
    const s1 = await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ หนึ่ง',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี สอง',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 2,
      status: 'active',
    });
    await api.logout(adminAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'รายวิชาที่สอน' }),
    );

    // Fill subject and select 1 room -> opt into เลือกนักเรียนเฉพาะกลุ่ม and pick only 69001
    await user.type(await screen.findByLabelText('รหัสวิชา'), 'ว21201');
    await user.type(screen.getByLabelText('ชื่อวิชา'), 'โครงงานวิทย์');
    await user.click(screen.getByLabelText(/ม\.1\/1/));

    await user.click(
      await screen.findByLabelText('เลือกนักเรียนเฉพาะกลุ่ม'),
    );
    await user.click(await screen.findByLabelText(/69001/));
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน (1 ห้อง)' }),
    );

    // Card shows subset badge "เลือกเรียน 1/2 คน"
    expect(await screen.findByText('เลือกเรียน 1/2 คน')).toBeInTheDocument();

    // Save a score for 69001 so unchecking 69001 later triggers non-destructive warning
    const teacherAuth = await api.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });
    const created = (
      await api.listTeachingAssignments(teacherAuth.token, term.id)
    )[0]!;
    await api.saveScoreBatch({
      token: teacherAuth.token,
      assignmentId: created.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 21 }],
    });

    // Open จัดการนักเรียน -> 69001 displays "มีคะแนนแล้ว" badge; switch to only 69002 -> confirm warning -> saved!
    await user.click(screen.getByRole('button', { name: 'จัดการนักเรียน' }));
    expect(await screen.findByText('มีคะแนนแล้ว')).toBeInTheDocument();

    await user.click(screen.getByLabelText(/69002/));
    await user.click(screen.getByLabelText(/69001/));
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายชื่อนักเรียน' }),
    );

    expect(
      await screen.findByText(/ยืนยันเอาชื่อนักเรียนที่มีคะแนนแล้วออก/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ยืนยันบันทึก' }));

    expect(
      await screen.findByText('อัปเดตรายชื่อนักเรียนในรายวิชาเรียบร้อยแล้ว'),
    ).toBeInTheDocument();

    // Re-open จัดการนักเรียน and switch back to เรียนทั้งห้อง -> badge disappears, shows (2 คน)
    await user.click(screen.getByRole('button', { name: 'จัดการนักเรียน' }));
    await user.click(
      await screen.findByLabelText(/เรียนทั้งห้อง/),
    );
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายชื่อนักเรียน' }),
    );
    expect(await screen.findByText('(2 คน)')).toBeInTheDocument();
  });

  it('omits non-enrolled elective assignments from StudentScoreReportPage and Below-Half Follow-Up Report', () => {
    const report: RoomScoreReportData = {
      term: {
        id: 't1',
        academicYear: '2569',
        termNumber: '1',
        displayLabel: '1/2569',
        isActive: true,
        createdAt: '',
        periodControls: [],
      },
      gradeLevel: 'ม.1',
      room: '1',
      visiblePeriodKeys: ['pre_midterm'] as ('pre_midterm')[],
      students: [
        {
          studentId: 's1',
          studentCode: '69001',
          fullName: 'นักเรียน หนึ่ง',
          seatNumber: 1,
        },
        {
          studentId: 's2',
          studentCode: '69002',
          fullName: 'นักเรียน สอง',
          seatNumber: 2,
        },
      ],
      assignments: [
        {
          assignmentId: 'a-core',
          subjectCode: 'ค21101',
          subjectName: 'คณิตศาสตร์ 1',
          teacherName: 'ครูสมชาย',
          maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
          submissionStatuses: {
            pre_midterm: 'submitted' as const,
            midterm: 'not_started' as const,
            post_midterm: 'not_started' as const,
            final: 'not_started' as const,
          },
          enrolledStudentIds: null,
          scoresByStudentId: {
            s1: { pre_midterm: 20 },
            s2: { pre_midterm: 18 },
          },
        },
        {
          assignmentId: 'a-elective',
          subjectCode: 'ว21201',
          subjectName: 'วิทย์เพิ่มเติม',
          teacherName: 'ครูสมศรี',
          maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
          submissionStatuses: {
            pre_midterm: 'submitted' as const,
            midterm: 'not_started' as const,
            post_midterm: 'not_started' as const,
            final: 'not_started' as const,
          },
          enrolledStudentIds: ['s1'],
          scoresByStudentId: {
            s1: { pre_midterm: 10 }, // below half for s1
          },
        },
      ],
      advisors: {
        advisor1TeacherId: '',
        advisor1Name: '',
        advisor2TeacherId: '',
        advisor2Name: '',
      },
    };

    // Follow-up summary with includeMissing=true must NOT flag non-enrolled s2 on ว21201!
    const followUp = buildRoomFollowUpSummary(
      report,
      report.students,
      ['pre_midterm'],
      { includeMissing: true },
    );
    expect(followUp.flaggedStudentCount).toBe(1);
    expect(followUp.byStudent.map((row) => row.student.studentId)).toEqual(['s1']);

    // StudentScoreReportPage for s2 only shows ค21101 (never ว21201)
    const { rerender } = render(
      <StudentScoreReportPage
        report={report}
        student={report.students[1]!}
        activePeriodKeys={['pre_midterm']}
        schoolProfile={{
          schoolName: 'โรงเรียนตัวอย่าง',
          logoDataUrl: null,
          directorName: 'ผอ.',
          directorTitle: 'ผู้อำนวยการ',
        }}
        printDateText="13 ธันวาคม 2569"
        signatureSlots={[]}
      />,
    );
    const s2Page = screen.getByRole('article');
    expect(within(s2Page).getByText('ค21101')).toBeInTheDocument();
    expect(within(s2Page).queryByText('ว21201')).not.toBeInTheDocument();

    // StudentScoreReportPage for s1 shows BOTH ค21101 and ว21201
    rerender(
      <StudentScoreReportPage
        report={report}
        student={report.students[0]!}
        activePeriodKeys={['pre_midterm']}
        schoolProfile={{
          schoolName: 'โรงเรียนตัวอย่าง',
          logoDataUrl: null,
          directorName: 'ผอ.',
          directorTitle: 'ผู้อำนวยการ',
        }}
        printDateText="13 ธันวาคม 2569"
        signatureSlots={[]}
      />,
    );
    const s1Page = screen.getByRole('article');
    expect(within(s1Page).getByText('ค21101')).toBeInTheDocument();
    expect(within(s1Page).getByText('ว21201')).toBeInTheDocument();
  });
});
