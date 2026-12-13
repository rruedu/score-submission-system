import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('School operational UI improvements (#1-#6)', () => {
  it('supports deleting empty Teaching Assignment, syncing Room Advisors via server, copying Students across terms, searching Teachers/Students, and viewing Dashboard KPI + Audit Logs', async () => {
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
        id: 'u-teacher-1',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี วิทย์',
        role: 'teacher',
      },
      {
        id: 'u-teacher-2',
        username: 'teacher2',
        password: 'Teacher123!',
        fullName: 'ครูสมชาย คณิต',
        role: 'teacher',
      },
    ]);

    const adminAuth = await api.login({
      username: 'admin',
      password: 'Password123!',
    });
    const term1 = await api.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term1.id,
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี',
      gradeLevel: 'ม.1',
      room: '2',
      seatNumber: 1,
      status: 'active',
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term1.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.logout(adminAuth.token);

    // 1. Teacher creates 2 rooms, deletes 1 room cleanly, checks ScoreEntryGrid filled counts, and saves shared Room Advisors
    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'รายวิชาที่สอน' }));
    await user.type(await screen.findByLabelText('รหัสวิชา'), 'ว21101');
    await user.type(screen.getByLabelText('ชื่อวิชา'), 'วิทยาศาสตร์ 1');
    await user.click(screen.getByRole('button', { name: 'เลือกทั้งชั้น ม.1' }));
    await user.click(
      screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน (2 ห้อง)' }),
    );
    await screen.findByText(/ว21101 วิทยาศาสตร์ 1/);

    // Delete ม.1/2 (has zero scores)
    const deleteButtons = screen.getAllByRole('button', { name: 'ลบรายวิชา' });
    expect(deleteButtons).toHaveLength(2);
    await user.click(deleteButtons[1]!);
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันลบรายวิชา' }),
    );
    expect(
      await screen.findByRole('status'),
    ).toHaveTextContent('ลบรายวิชาที่สอนเรียบร้อยแล้ว');
    expect(screen.getAllByRole('button', { name: 'ลบรายวิชา' })).toHaveLength(1);

    // ScoreEntryGrid shows filled count (0/1 คน) and sticky save bar when dirty
    await user.click(screen.getByRole('button', { name: 'กรอกคะแนน' }));
    expect(
      await screen.findByRole('button', {
        name: /ยืนยันส่งคะแนน ก่อนกลางภาค \(0\/1 คน\)/,
      }),
    ).toBeInTheDocument();
    const scoreInput = screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กชายกิตติ');
    await user.type(scoreInput, '20');
    expect(
      screen.getByRole('button', {
        name: /ยืนยันส่งคะแนน ก่อนกลางภาค \(1\/1 คน\)/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('sticky-save-bar')).toBeInTheDocument();
    await user.click(
      within(screen.getByTestId('sticky-save-bar')).getByRole('button', {
        name: 'บันทึกคะแนนทั้งหมด',
      }),
    );
    expect(
      await screen.findByRole('status'),
    ).toHaveTextContent('บันทึกคะแนนเรียบร้อยแล้ว');

    // Teacher saves shared Room Advisors on server
    await user.click(screen.getByRole('button', { name: 'พิมพ์รายงานคะแนน' }));
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );
    await screen.findByRole('heading', { name: 'ใบแจ้งผลคะแนนรายบุคคล' });
    await user.selectOptions(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 1)'),
      'u-teacher-1',
    );
    await user.type(
      screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 2)'),
      'ครูที่ปรึกษา ซิงก์เซิร์ฟเวอร์',
    );
    await user.click(
      screen.getByRole('button', { name: 'บันทึกครูที่ปรึกษาห้องนี้' }),
    );
    expect(
      (await screen.findAllByText('บันทึกครูที่ปรึกษาประจำห้องเรียบร้อยแล้ว'))
        .length,
    ).toBeGreaterThanOrEqual(1);

    // Clear localStorage completely to prove advisors come from server!
    window.localStorage.clear();

    // 2. Logout Teacher -> Admin logs in
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    // Admin sees server-synced Room Advisors immediately after selecting the room
    await user.click(
      await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }),
    );
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );
    await screen.findByRole('heading', { name: 'ใบแจ้งผลคะแนนรายบุคคล' });
    expect(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 1)'),
    ).toHaveValue('u-teacher-1');
    expect(screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 2)')).toHaveValue(
      'ครูที่ปรึกษา ซิงก์เซิร์ฟเวอร์',
    );

    // Clearing Room Advisors and saving syncs empty values cleanly (no stale localStorage fallback)
    await user.selectOptions(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 1)'),
      '',
    );
    await user.clear(screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 2)'));
    await user.click(
      screen.getByRole('button', { name: 'บันทึกครูที่ปรึกษาห้องนี้' }),
    );
    expect(
      (await screen.findAllByText('บันทึกครูที่ปรึกษาประจำห้องเรียบร้อยแล้ว'))
        .length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 1)')).toHaveValue('');
    expect(screen.getByLabelText('ชื่อครูที่ปรึกษา (คนที่ 2)')).toHaveValue('');

    // Admin searches teachers in TeacherAccountsView
    await user.click(screen.getByRole('button', { name: 'จัดการบัญชีครู' }));
    await screen.findByText('ครูสมศรี วิทย์');
    await user.type(screen.getByLabelText('ค้นหาครู'), 'คณิต');
    expect(screen.queryByText('ครูสมศรี วิทย์')).not.toBeInTheDocument();
    expect(screen.getByText('ครูสมชาย คณิต')).toBeInTheDocument();

    // Admin creates term 2/2569 and copies students from 1/2569 + searches students
    await user.click(
      screen.getByRole('button', { name: 'ภาคเรียนและช่วงคะแนน' }),
    );
    await user.type(await screen.findByLabelText('ปีการศึกษา'), '2569');
    await user.type(screen.getByLabelText('ภาคเรียนที่'), '2');
    await user.click(screen.getByRole('button', { name: 'สร้างภาคเรียน' }));
    await screen.findByText('2/2569');

    await user.click(
      screen.getByRole('button', { name: 'ทะเบียนนักเรียนกลาง' }),
    );
    await screen.findByRole('button', { name: 'คัดลอกนักเรียนที่กำลังเรียน' });
    await user.click(
      screen.getByRole('button', { name: 'คัดลอกนักเรียนที่กำลังเรียน' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันคัดลอกนักเรียน' }),
    );
    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();
    expect(screen.getByText('เด็กหญิงมานี')).toBeInTheDocument();

    await user.type(screen.getByLabelText('ค้นหานักเรียน'), 'มานี');
    expect(screen.queryByText('เด็กชายกิตติ')).not.toBeInTheDocument();
    expect(screen.getByText('เด็กหญิงมานี')).toBeInTheDocument();

    // Admin Dashboard shows KPI Summary + Audit Logs tab
    await user.click(
      screen.getByRole('button', { name: 'แดชบอร์ดและส่งออกข้อมูล' }),
    );
    expect(await screen.findByTestId('dashboard-kpi-grid')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'ประวัติการใช้งาน' }));
    expect(
      (await screen.findAllByText('COPY_STUDENTS_FROM_TERM')).length,
    ).toBeGreaterThanOrEqual(2);

    // Past term (1/2569) in Student Score Report disables Room Advisors editing
    await user.click(
      screen.getByRole('button', { name: 'พิมพ์รายงานคะแนน' }),
    );
    await user.selectOptions(
      await screen.findByLabelText('ภาคเรียน'),
      term1.id,
    );
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );
    await screen.findByRole('heading', { name: 'ใบแจ้งผลคะแนนรายบุคคล' });
    expect(screen.getByText('ภาคเรียนเก่า (อ่านอย่างเดียว)')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'บันทึกครูที่ปรึกษาห้องนี้' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 1)'),
    ).toBeDisabled();
  });
});
