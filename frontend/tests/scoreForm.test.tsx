import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';
import { buildScoreFormRows } from '../src/utils/scoreForm.js';
import { createCsvWithBom, createXlsxBytes } from '../src/utils/spreadsheet.js';

describe('Offline Score Form Download and Validated Import', () => {
  it('generates Score Form rows for visible periods, ignores Locked-column edits, highlights errors, and honors blank-preservation toggle', async () => {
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
    await api.saveScoreBatch({
      token: teacherAuth.token,
      assignmentId: assignment.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 18 }],
    });
    const detail = await api.getTeachingAssignmentDetail(
      teacherAuth.token,
      assignment.id,
    );
    await api.logout(teacherAuth.token);

    const exportedRows = buildScoreFormRows(detail);
    expect(exportedRows[2]).toEqual([
      'student_code',
      'seat_number',
      'full_name',
      'pre_midterm (ก่อนกลางภาค เต็ม 25)',
      'midterm (กลางภาค เต็ม 20 - อ่านอย่างเดียว)',
    ]);
    expect(exportedRows[3]).toEqual(['69001', 1, 'เด็กชายกิตติ', 18, '']);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'กรอกและนำเข้าคะแนน' }),
    );
    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();

    // 1. Upload XLSX with an invalid student code & out-of-range score -> error shown
    const badXlsx = createXlsxBytes([
      {
        name: 'ScoreForm',
        rows: [
          ['รหัสวิชา: ว21101'],
          [],
          [
            'student_code',
            'seat_number',
            'full_name',
            'pre_midterm (ก่อนกลางภาค เต็ม 25)',
            'midterm (กลางภาค เต็ม 20 - อ่านอย่างเดียว)',
          ],
          ['69999', 1, 'ไม่พบรหัส', 10, 15],
          ['69002', 2, 'เด็กหญิงมานี', 30, 15],
        ],
      },
    ]);
    const uploadInput = screen.getByLabelText('นำเข้าไฟล์ฟอร์มคะแนน (.xlsx / .csv)');
    await user.upload(
      uploadInput,
      new File([badXlsx as BlobPart], 'bad-form.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );

    expect(await screen.findByText(/ไม่พบรหัสนักเรียน/)).toBeInTheDocument();
    expect(screen.getByText(/ต้องอยู่ระหว่าง 0 ถึง 25/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'ยืนยันนำเข้าคะแนนจากไฟล์' }),
    ).toBeDisabled();

    // 2. Upload CSV where 69001 is blank (preserved by default), 69002 is 21.5, and locked midterm is tampered -> ignored!
    const validCsv = createCsvWithBom([
      [
        'student_code',
        'seat_number',
        'full_name',
        'pre_midterm (ก่อนกลางภาค เต็ม 25)',
        'midterm (กลางภาค เต็ม 20 - อ่านอย่างเดียว)',
      ],
      ['69001', 1, 'เด็กชายกิตติ', '', 19],
      ['69002', 2, 'เด็กหญิงมานี', '21.5', 19],
    ]);
    await user.upload(
      uploadInput,
      new File([validCsv], 'valid-form.csv', { type: 'text/csv' }),
    );

    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันนำเข้าคะแนนจากไฟล์' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'นำเข้าคะแนนจากไฟล์เรียบร้อยแล้ว',
    );
    expect(
      screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กชายกิตติ'),
    ).toHaveValue('18');
    expect(
      screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กหญิงมานี'),
    ).toHaveValue('21.5');
    expect(
      screen.getByLabelText('คะแนน กลางภาค ของ เด็กหญิงมานี'),
    ).toHaveValue('');

    // 3. Re-upload with clear-blanks toggle enabled -> 69001 becomes blank!
    await user.upload(
      uploadInput,
      new File([validCsv], 'clear-form.csv', { type: 'text/csv' }),
    );
    await user.click(await screen.findByLabelText('ล้างค่าเดิมเมื่อช่องในไฟล์ว่าง'));
    await user.click(
      screen.getByRole('button', { name: 'ยืนยันนำเข้าคะแนนจากไฟล์' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'นำเข้าคะแนนจากไฟล์เรียบร้อยแล้ว',
    );
    expect(
      screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กชายกิตติ'),
    ).toHaveValue('');
  });
});
