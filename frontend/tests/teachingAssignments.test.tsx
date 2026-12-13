import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('Teacher Teaching Assignment Setup UI', () => {
  it('validates 100-point sum, creates multi-room Teaching Assignments from grade-grouped checkboxes, prevents duplicates, and supports adding more rooms to an existing subject', async () => {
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
        fullName: 'ครูสมศรี',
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
    await api.upsertStudent({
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
      room: '2',
      seatNumber: 1,
      status: 'active',
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69003',
      fullName: 'เด็กชายปิติ',
      gradeLevel: 'ม.2',
      room: '1',
      seatNumber: 1,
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

    // Rooms start unchecked by default so teacher cannot accidentally submit wrong room
    const m1r1Checkbox = await screen.findByRole('checkbox', {
      name: /ม\.1\/1/,
    });
    expect(m1r1Checkbox).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: /บันทึกรายวิชาที่สอน/ }),
    ).toBeDisabled();

    // Fill subject code & name first, then select entire grade ม.1 in 1 click
    await user.type(screen.getByLabelText('รหัสวิชา'), 'ว21101');
    await user.type(screen.getByLabelText('ชื่อวิชา'), 'วิทยาศาสตร์ 1');
    await user.click(screen.getByRole('button', { name: 'เลือกทั้งชั้น ม.1' }));

    expect(m1r1Checkbox).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /ม\.1\/2/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /ม\.2\/1/ })).not.toBeChecked();

    // Validate 100-point sum
    await user.clear(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'));
    await user.type(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'), '10');
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน (2 ห้อง)' }),
    );

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      /ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100/,
    );
    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100/,
    );

    // Fix score sum (30/20/20/30 = 100) and create both ม.1/1 and ม.1/2 at once
    await user.clear(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'));
    await user.type(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'), '30');
    await user.clear(screen.getByLabelText('คะแนนเต็ม หลังกลางภาค'));
    await user.type(screen.getByLabelText('คะแนนเต็ม หลังกลางภาค'), '20');
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน (2 ห้อง)' }),
    );

    // Subject group shows 2 rooms and form resets cleanly
    const subjectHeading = await screen.findByText(/ว21101 วิทยาศาสตร์ 1/);
    const groupCardBefore = subjectHeading.closest('.subject-group-card')!;
    expect(
      within(groupCardBefore as HTMLElement).getByText('2 ห้อง'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('รหัสวิชา')).toHaveValue('');
    expect(screen.getByLabelText('ชื่อวิชา')).toHaveValue('');

    // Clicking "+ เพิ่มห้องในรายวิชานี้" pre-fills subjectCode, subjectName, and maxScores (30/20/20/30)
    // and marks existing rooms ม.1/1 & ม.1/2 as "(มีรายวิชานี้แล้ว)" and disabled
    await user.click(
      screen.getByRole('button', { name: '+ เพิ่มห้องในรายวิชานี้' }),
    );
    expect(screen.getAllByText('มีรายวิชานี้แล้ว')).toHaveLength(2);
    expect(screen.getByLabelText('รหัสวิชา')).toHaveValue('ว21101');
    expect(screen.getByLabelText('ชื่อวิชา')).toHaveValue('วิทยาศาสตร์ 1');
    expect(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค')).toHaveValue(30);
    expect(screen.getByLabelText('คะแนนเต็ม หลังกลางภาค')).toHaveValue(20);
    expect(screen.getByRole('checkbox', { name: /ม\.1\/1/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /ม\.1\/2/ })).toBeDisabled();

    // Tick ม.2/1 and submit -> now 3 rooms in group
    const m2r1Checkbox = screen.getByRole('checkbox', { name: /ม\.2\/1/ });
    expect(m2r1Checkbox).not.toBeDisabled();
    await user.click(m2r1Checkbox);
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน (1 ห้อง)' }),
    );
    expect(await screen.findByText(/3 ห้อง/)).toBeInTheDocument();

    // Viewing synced students for ม.1/1 still works
    const groupCard = screen
      .getByText(/ว21101 วิทยาศาสตร์ 1/)
      .closest('.subject-group-card')!;
    const viewButtons = within(groupCard as HTMLElement).getAllByRole('button', {
      name: 'ดูข้อมูลนักเรียน',
    });
    await user.click(viewButtons[0]!);
    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();
  });
});
