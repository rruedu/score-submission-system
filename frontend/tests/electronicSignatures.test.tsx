import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

const SVG_SIG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><path d="M5 30 Q 40 5, 110 25" stroke="#1d4ed8" fill="none" stroke-width="3"/></svg>';

describe('Electronic Signatures Management and Student Score Report Rendering', () => {
  it('lets Admin set Director & Teacher signatures, lets Teacher set own signature, renders 3 school signatures on Student Score Report, and toggles them off cleanly', async () => {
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
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
      {
        id: 'u-teacher-2',
        username: 'teacher2',
        password: 'Teacher123!',
        fullName: 'ครูสมชาย รักเรียน',
        role: 'teacher',
      },
    ]);

    const adminAuth = await api.login({
      username: 'admin',
      password: 'Password123!',
    });
    await api.updateSchoolProfile({
      token: adminAuth.token,
      schoolName: 'โรงเรียนตัวอย่างวิทยา',
      logoDataUrl: null,
      directorName: 'นายประสิทธิ์ ผอ.',
      directorTitle: 'ผู้อำนวยการโรงเรียน',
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
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.logout(adminAuth.token);

    const t1Auth = await api.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });
    await api.createTeachingAssignment({
      token: t1Auth.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    await api.logout(t1Auth.token);

    // 1. Admin logs in -> uploads Director signature in School Settings
    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'ตั้งค่าโรงเรียน' }));
    await user.click(screen.getByRole('button', { name: 'อัปโหลดไฟล์รูป' }));
    await user.upload(
      screen.getByLabelText('อัปโหลดไฟล์รูปลายเซ็นผู้อำนวยการ'),
      new File([SVG_SIG], 'director-sig.svg', { type: 'image/svg+xml' }),
    );
    await user.click(screen.getByRole('button', { name: 'บันทึกข้อมูลโรงเรียน' }));
    expect(
      await screen.findByText('บันทึกข้อมูลโรงเรียนเรียบร้อยแล้ว'),
    ).toBeInTheDocument();

    // 2. Admin sets Teacher 2 signature in Teacher Accounts
    await user.click(screen.getByRole('button', { name: 'จัดการบัญชีครู' }));
    const teacher2Row = (await screen.findByText('ครูสมชาย รักเรียน')).closest('tr')!;
    await user.click(within(teacher2Row).getByRole('button', { name: 'จัดการลายเซ็น' }));
    await user.click(within(teacher2Row).getByRole('button', { name: 'อัปโหลดไฟล์รูป' }));
    await user.upload(
      within(teacher2Row).getByLabelText('อัปโหลดรูปลายเซ็นของ ครูสมชาย รักเรียน'),
      new File([SVG_SIG], 'teacher2-sig.svg', { type: 'image/svg+xml' }),
    );
    await user.click(within(teacher2Row).getByRole('button', { name: 'บันทึกลายเซ็น' }));
    expect(
      (await screen.findAllByText('บันทึกลายเซ็นครูเรียบร้อยแล้ว')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(teacher2Row).getByText('มีลายเซ็น')).toBeInTheDocument();

    // 3. Logout Admin -> Teacher 1 logs in -> sets own signature in ลายเซ็นของฉัน
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'ลายเซ็นของฉัน' }));
    await user.click(await screen.findByRole('button', { name: 'อัปโหลดไฟล์รูป' }));
    await user.upload(
      screen.getByLabelText('อัปโหลดไฟล์รูปลายเซ็นของฉัน'),
      new File([SVG_SIG], 'teacher1-sig.svg', { type: 'image/svg+xml' }),
    );
    await user.click(screen.getByRole('button', { name: 'บันทึกลายเซ็นของฉัน' }));
    expect(
      await screen.findByText('บันทึกลายเซ็นอิเล็กทรอนิกส์เรียบร้อยแล้ว'),
    ).toBeInTheDocument();

    // 4. Teacher 1 opens พิมพ์รายงานคะแนน -> selects room -> selects Advisor 1 & Advisor 2 from system teachers
    await user.click(screen.getByRole('button', { name: 'พิมพ์รายงานคะแนน' }));
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );
    const heading = await screen.findByRole('heading', {
      name: 'ใบแจ้งผลคะแนนรายบุคคล',
    });
    const reportPage = heading.closest('article')!;

    await user.selectOptions(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 1)'),
      'u-teacher-1',
    );
    await user.selectOptions(
      screen.getByLabelText('เลือกครูที่ปรึกษา (คนที่ 2)'),
      'u-teacher-2',
    );

    // All 3 school electronic signature images render on the A4 page (Advisor 1, Advisor 2, Director)
    expect(
      within(reportPage).getByAltText('ลายเซ็น ครูสมศรี ใจดี'),
    ).toBeInTheDocument();
    expect(
      within(reportPage).getByAltText('ลายเซ็น ครูสมชาย รักเรียน'),
    ).toBeInTheDocument();
    expect(
      within(reportPage).getByAltText('ลายเซ็น นายประสิทธิ์ ผอ.'),
    ).toBeInTheDocument();
    // Parent slot stays manual (only 3 stamp images total)
    expect(reportPage.querySelectorAll('.signature-stamp-img')).toHaveLength(3);

    // 5. Unchecking แสดงลายเซ็นอิเล็กทรอนิกส์ hides all 3 signature images cleanly
    await user.click(
      screen.getByLabelText(
        'แสดงลายเซ็นอิเล็กทรอนิกส์ (ครูที่ปรึกษาและผู้อำนวยการโรงเรียน)',
      ),
    );
    expect(reportPage.querySelectorAll('.signature-stamp-img')).toHaveLength(0);
  });
});
