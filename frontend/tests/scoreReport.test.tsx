import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';
import {
  resolveStudentReportDensity,
  StudentScoreReportPage,
} from '../src/app/reports/StudentScoreReportPage.js';

describe('Printable Score Reports UI', () => {
  it('renders all-subjects Student Score Reports for any Teacher and Admin with 4 signatures, advisor persistence, student filter, and unsubmitted warnings', async () => {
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
        id: 'u-teacher-a',
        username: 'teacherA',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี วิทย์',
        role: 'teacher',
      },
      {
        id: 'u-teacher-b',
        username: 'teacherB',
        password: 'Teacher123!',
        fullName: 'ครูสมชาย คณิต',
        role: 'teacher',
      },
      {
        id: 'u-advisor',
        username: 'advisor1',
        password: 'Teacher123!',
        fullName: 'ครูที่ปรึกษา ห้อง 1',
        role: 'teacher',
      },
    ]);

    const adminAuth = await api.login({ username: 'admin', password: 'Password123!' });
    await api.updateSchoolProfile({
      token: adminAuth.token,
      schoolName: 'โรงเรียนตัวอย่างวิทยา',
      logoDataUrl: null,
      directorName: 'นายประสิทธิ์ ผอ.',
      directorTitle: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา',
    });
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
    const s2 = await api.upsertStudent({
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

    // Teacher A creates ว21101 (25/20/25/30) and enters 0 for s1 (Draft)
    const authA = await api.login({ username: 'teacherA', password: 'Teacher123!' });
    const sci = await api.createTeachingAssignment({
      token: authA.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    await api.saveScoreBatch({
      token: authA.token,
      assignmentId: sci.id,
      updates: [
        { studentId: s1.id, periodKey: 'pre_midterm', value: 0 },
        { studentId: s2.id, periodKey: 'pre_midterm', value: 12.5 },
      ],
    });
    await api.logout(authA.token);

    // Teacher B creates ค21101 (30/0/40/30 -> midterm maxScore = 0!) and submits pre_midterm
    const authB = await api.login({ username: 'teacherB', password: 'Teacher123!' });
    const math = await api.createTeachingAssignment({
      token: authB.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 30, midterm: 0, post_midterm: 40, final: 30 },
    });
    await api.saveScoreBatch({
      token: authB.token,
      assignmentId: math.id,
      updates: [
        { studentId: s1.id, periodKey: 'pre_midterm', value: 28 },
        { studentId: s2.id, periodKey: 'pre_midterm', value: 24 },
      ],
    });
    await api.submitGradingPeriod({
      token: authB.token,
      assignmentId: math.id,
      periodKey: 'pre_midterm',
    });
    await api.logout(authB.token);

    // Advisor (who teaches ZERO subjects) logs in and opens พิมพ์รายงานคะแนน
    const roomReportSpy = vi.spyOn(api, 'getRoomScoreReport');
    const signatureDirSpy = vi.spyOn(api, 'getSignatureDirectory');

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'advisor1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }));

    // Opening the report view must NOT auto-load getRoomScoreReport or getSignatureDirectory until a room is chosen
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    expect(roomReportSpy).not.toHaveBeenCalled();
    expect(signatureDirSpy).not.toHaveBeenCalled();
    expect(
      screen.getByText('กรุณาเลือกห้องเรียนเพื่อดูตัวอย่างใบแจ้งผลคะแนน'),
    ).toBeInTheDocument();

    // Selecting ม.1/1 loads the 2 student A4 pages on demand
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );
    const pages = await screen.findAllByRole('heading', {
      name: 'ใบแจ้งผลคะแนนรายบุคคล',
    });
    expect(pages).toHaveLength(2);
    expect(roomReportSpy).toHaveBeenCalledTimes(1);
    expect(signatureDirSpy).toHaveBeenCalledTimes(1);

    // Hidden periods are never shown
    expect(screen.queryByText(/หลังกลางภาค/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ปลายภาค/)).not.toBeInTheDocument();

    // Warning banner shows unsubmitted subjects
    expect(screen.getByText(/แจ้งเตือนก่อนพิมพ์:/)).toBeInTheDocument();

    // Check student 1 page: stacked logo/school banner, "รวม" header, sorted subjects, and below-half red highlight
    const firstPage = pages[0]!.closest('article')!;
    expect(
      firstPage.querySelector('.student-report-school-banner'),
    ).toBeInTheDocument();
    const rows = within(firstPage).getAllByRole('row');
    // Header + 2 subjects
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('รวม');
    expect(rows[0]).not.toHaveTextContent('รวมช่วงที่แสดง');

    // Math: 28/30 (above half -> not red), midterm max=0 ("-" -> not red), total 28/30 (not red)
    expect(rows[1]).toHaveTextContent('ค21101');
    expect(rows[1]).toHaveTextContent('ครูสมชาย คณิต');
    expect(rows[1]).toHaveTextContent('28 / 30');
    const mathCells = within(rows[1]!).getAllByRole('cell');
    expect(mathCells[3]).not.toHaveClass('score-below-half');
    expect(mathCells[4]).not.toHaveClass('score-below-half');
    expect(mathCells[5]).not.toHaveClass('score-below-half');

    // Science: 0/25 (below half -> red), midterm blank "- / 20" (not red), total 0/45 (entered 0 < 25/2 -> red)
    expect(rows[2]).toHaveTextContent('ว21101');
    expect(rows[2]).toHaveTextContent('ครูสมศรี วิทย์');
    expect(rows[2]).toHaveTextContent('0 / 25');
    expect(rows[2]).toHaveTextContent('- / 20');
    expect(rows[2]).toHaveTextContent('0 / 45');
    const sciCells = within(rows[2]!).getAllByRole('cell');
    expect(sciCells[3]).toHaveClass('score-below-half');
    expect(sciCells[4]).not.toHaveClass('score-below-half');
    expect(sciCells[5]).toHaveClass('score-below-half');

    // Check student 2 page: Science 12.5/25 (exact half -> NOT red) and total 12.5/45 (entered 12.5/25 -> NOT falsely red!)
    const secondPage = pages[1]!.closest('article')!;
    const s2Rows = within(secondPage).getAllByRole('row');
    const s2SciCells = within(s2Rows[2]!).getAllByRole('cell');
    expect(s2SciCells[3]).toHaveTextContent('12.5 / 25');
    expect(s2SciCells[3]).not.toHaveClass('score-below-half');
    expect(s2SciCells[5]).toHaveTextContent('12.5 / 45');
    expect(s2SciCells[5]).not.toHaveClass('score-below-half');

    // Fill 2 homeroom advisor names and verify all 4 signature blocks
    await user.type(
      screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 1)'),
      'ครูที่ปรึกษา หนึ่ง',
    );
    await user.type(
      screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 2)'),
      'ครูที่ปรึกษา สอง',
    );
    await user.click(
      screen.getByRole('button', { name: 'บันทึกครูที่ปรึกษาห้องนี้' }),
    );
    expect(
      (await screen.findAllByText('บันทึกครูที่ปรึกษาประจำห้องเรียบร้อยแล้ว'))
        .length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(firstPage).getByText('(ครูที่ปรึกษา หนึ่ง)')).toBeInTheDocument();
    expect(within(firstPage).getByText('(ครูที่ปรึกษา สอง)')).toBeInTheDocument();
    expect(within(firstPage).getByText('(นายประสิทธิ์ ผอ.)')).toBeInTheDocument();
    expect(
      within(firstPage).getByText('ผู้อำนวยการโรงเรียนตัวอย่างวิทยา'),
    ).toBeInTheDocument();
    expect(within(firstPage).getByText('ผู้ปกครองนักเรียน')).toBeInTheDocument();
    expect(within(firstPage).getByText(/วันที่รับทราบ/)).toBeInTheDocument();
    expect(
      within(firstPage).getByText(/ไม่ใช่เอกสารแสดงผลการเรียน \(ปพ\.1\)/),
    ).toBeInTheDocument();

    // Filter down to a single student
    await user.selectOptions(
      screen.getByLabelText('นักเรียนที่ต้องการพิมพ์'),
      s2.id,
    );
    const filteredPages = screen.getAllByRole('heading', {
      name: 'ใบแจ้งผลคะแนนรายบุคคล',
    });
    expect(filteredPages).toHaveLength(1);
    expect(filteredPages[0]!.closest('article')).toHaveTextContent('เด็กหญิงมานี');

    // Switching to Below-Half Follow-Up Report while a single passing student is selected
    // still summarizes the entire room (2 students, 1 flagged: เด็กชายกิตติ) and disables single-student select
    await user.click(
      screen.getByRole('button', { name: 'รายงานติดตามคะแนนไม่ผ่านครึ่ง' }),
    );
    expect(screen.getByLabelText('นักเรียนที่ต้องการพิมพ์')).toBeDisabled();
    expect(
      screen.getByTestId('follow-up-summary-strip'),
    ).toHaveTextContent(/นักเรียนทั้งหมด 2 คน/);
    expect(
      screen.getByTestId('follow-up-summary-strip'),
    ).toHaveTextContent(/ต้องติดตาม 1 คน/);
    await user.click(
      screen.getByRole('button', { name: 'ใบแจ้งผลคะแนนรายบุคคล (A4 รายคน)' }),
    );

    // Logout -> Admin logs in and can also open พิมพ์รายงานคะแนน directly
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }));

    // Admin view also waits for explicit room selection before fetching
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    expect(roomReportSpy).toHaveBeenCalledTimes(1);
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );

    expect(
      await screen.findAllByRole('heading', { name: 'ใบแจ้งผลคะแนนรายบุคคล' }),
    ).toHaveLength(2);
    // Persisted advisor names from server (RoomAdvisors) are remembered for ม.1/1
    expect(screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 1)')).toHaveValue(
      'ครูที่ปรึกษา หนึ่ง',
    );

    // Switch to Below-Half Follow-Up Report without triggering any extra getRoomScoreReport fetch
    const callsBeforeFollowUp = roomReportSpy.mock.calls.length;
    await user.click(
      screen.getByRole('button', { name: 'รายงานติดตามคะแนนไม่ผ่านครึ่ง' }),
    );
    expect(roomReportSpy).toHaveBeenCalledTimes(callsBeforeFollowUp);

    const followUpArticle = screen
      .getByRole('heading', { name: 'รายงานติดตามนักเรียนคะแนนไม่ผ่านครึ่ง' })
      .closest('article')!;
    // Student 1 (0/25 in Science) is flagged; Student 2 (12.5/25 exact half) passed all!
    expect(within(followUpArticle).getByText('เด็กชายกิตติ')).toBeInTheDocument();
    expect(
      within(followUpArticle).queryByText('เด็กหญิงมานี'),
    ).not.toBeInTheDocument();
    expect(
      within(followUpArticle).getByText('ก่อนกลางภาค: 0 / 25'),
    ).toBeInTheDocument();
    expect(
      within(followUpArticle).getByTestId('follow-up-summary-strip'),
    ).toHaveTextContent(/ต้องติดตาม 1 คน/);
    // 3 school signatures (Advisor 1, Advisor 2, Director — no Parent slot)
    expect(
      within(followUpArticle).queryByText('ผู้ปกครองนักเรียน'),
    ).not.toBeInTheDocument();
    expect(
      within(followUpArticle).getByText('(นายประสิทธิ์ ผอ.)'),
    ).toBeInTheDocument();

    // Toggling "include missing" flags Science midterm blank (20 max) for both students while still skipping Math midterm (0 max)
    await user.click(screen.getByLabelText('รวมช่องที่ยังไม่กรอกคะแนนด้วย'));
    expect(
      within(followUpArticle).getAllByText('กลางภาค: ยังไม่กรอก / 20'),
    ).toHaveLength(2);
    expect(
      within(followUpArticle).queryByText(/ค21101/),
    ).not.toBeInTheDocument();

    // Switching to Subject-First view groups flagged students under ว21101
    await user.click(screen.getByRole('button', { name: 'เรียงตามรายวิชา' }));
    expect(
      within(followUpArticle).getByText(/เรียงตามรายวิชา/),
    ).toBeInTheDocument();
    expect(within(followUpArticle).getByText('เด็กชายกิตติ')).toBeInTheDocument();
  });

  it('keeps Subject Score Report (Class Summary and Individual Slips) accessible in the second tab and from Teaching Assignments', async () => {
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

    // Opening พิมพ์รายงานคะแนน -> Subject tab directly does NOT auto-load detail until a subject is selected
    const detailSpy = vi.spyOn(api, 'getTeachingAssignmentDetail');
    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }));
    await user.click(
      await screen.findByRole('tab', { name: 'รายงานคะแนนรายวิชาที่สอน' }),
    );
    await screen.findByRole('option', { name: /ว21101/ });
    expect(
      screen.getByText('กรุณาเลือกรายวิชาที่สอนเพื่อโหลดรายงานคะแนน'),
    ).toBeInTheDocument();

    // Clicking พิมพ์รายงาน from Teaching Assignments still jumps directly & loads that specific assignment
    detailSpy.mockClear();
    await user.click(await screen.findByRole('button', { name: 'รายวิชาที่สอน' }));
    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงาน' }));

    expect(await screen.findByText(/รายงานผลคะแนนทั้งห้อง/)).toBeInTheDocument();
    expect(screen.queryByText(/หลังกลางภาค/)).not.toBeInTheDocument();

    const row1 = screen.getByText('เด็กชายกิตติ').closest('tr')!;
    expect(within(row1).getAllByText('0').length).toBeGreaterThanOrEqual(1);

    const row2 = screen.getByText('เด็กหญิงมานี').closest('tr')!;
    expect(within(row2).getAllByText('-').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'โหมดใบแจ้งรายบุคคล' }));
    expect(await screen.findAllByText(/ลงชื่อผู้ปกครอง/)).toHaveLength(2);
  });

  it('applies auto-compact and auto-dense A4 single-page classes based on subject count (up to 20+ subjects)', () => {
    expect(resolveStudentReportDensity(10)).toBe('normal');
    expect(resolveStudentReportDensity(11)).toBe('compact');
    expect(resolveStudentReportDensity(15)).toBe('compact');
    expect(resolveStudentReportDensity(16)).toBe('dense');
    expect(resolveStudentReportDensity(20)).toBe('dense');

    const makeReport = (count: number) => ({
      term: {
        id: 't1',
        academicYear: '2569',
        termNumber: '1',
        displayLabel: '1/2569',
        isActive: true,
        createdAt: '',
        periodControls: [],
      },
      gradeLevel: 'ม.3',
      room: '1',
      visiblePeriodKeys: [
        'pre_midterm',
        'midterm',
        'post_midterm',
        'final',
      ] as const,
      students: [
        {
          studentId: 's1',
          studentCode: '69001',
          fullName: 'เด็กชายกิตติ ใจดี',
          seatNumber: 1,
        },
      ],
      assignments: Array.from({ length: count }, (_, idx) => ({
        assignmentId: `a-${idx + 1}`,
        subjectCode: `ว231${String(idx + 1).padStart(2, '0')}`,
        subjectName: `รายวิชาทดสอบที่ ${idx + 1}`,
        teacherName: 'ครูสมศรี ใจดี',
        maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
        submissionStatuses: {
          pre_midterm: 'submitted' as const,
          midterm: 'submitted' as const,
          post_midterm: 'submitted' as const,
          final: 'submitted' as const,
        },
        enrolledStudentIds: null,
        scoresByStudentId: {
          s1: { pre_midterm: 20, midterm: 18, post_midterm: 22, final: 25 },
        },
      })),
      advisors: {
        advisor1TeacherId: '',
        advisor1Name: '',
        advisor2TeacherId: '',
        advisor2Name: '',
      },
    });

    const baseProps = {
      activePeriodKeys: [
        'pre_midterm',
        'midterm',
        'post_midterm',
        'final',
      ] as const,
      schoolProfile: {
        schoolName: 'โรงเรียนตัวอย่างวิทยา',
        logoDataUrl: null,
        directorName: 'นายประสิทธิ์ ผอ.',
        directorTitle: 'ผู้อำนวยการโรงเรียน',
      },
      printDateText: '13 ธันวาคม 2569',
      signatureSlots: [
        { displayName: 'ครูที่ปรึกษา 1', roleLabel: 'ครูที่ปรึกษา' },
        { displayName: 'ครูที่ปรึกษา 2', roleLabel: 'ครูที่ปรึกษา' },
        { displayName: 'นายประสิทธิ์ ผอ.', roleLabel: 'ผู้อำนวยการโรงเรียน' },
        {
          displayName: '....................',
          roleLabel: 'ผู้ปกครองนักเรียน',
          dateLine: 'วันที่รับทราบ ........ / ........ / ........',
        },
      ],
    };

    const compactReport = makeReport(14);
    const { rerender } = render(
      <StudentScoreReportPage
        {...baseProps}
        report={{ ...compactReport, visiblePeriodKeys: [...compactReport.visiblePeriodKeys] }}
        student={compactReport.students[0]!}
      />,
    );
    expect(screen.getByRole('article')).toHaveAttribute('data-density', 'compact');
    expect(screen.getByRole('article')).toHaveClass('student-report-compact');

    const denseReport = makeReport(20);
    rerender(
      <StudentScoreReportPage
        {...baseProps}
        report={{ ...denseReport, visiblePeriodKeys: [...denseReport.visiblePeriodKeys] }}
        student={denseReport.students[0]!}
      />,
    );
    expect(screen.getByRole('article')).toHaveAttribute('data-density', 'dense');
    expect(screen.getByRole('article')).toHaveClass('student-report-dense');
    expect(within(screen.getByRole('article')).getAllByRole('row')).toHaveLength(
      21,
    );
  });
});
