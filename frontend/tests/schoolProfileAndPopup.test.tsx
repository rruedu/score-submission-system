import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('School Profile Logo, Placement, and SweetAlert2 Popups', () => {
  it('lets Admin save School Profile (name + logo), shows it on LoginPage, Topbar, and Score Report, and displays SweetAlert2 popups', async () => {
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

    const adminAuth = await api.login({ username: 'admin', password: 'Password123!' });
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

    const teacherAuth = await api.login({ username: 'teacher1', password: 'Teacher123!' });
    await api.createTeachingAssignment({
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
    await api.logout(teacherAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'ตั้งค่าโรงเรียน' }));

    await user.type(screen.getByLabelText('ชื่อโรงเรียน'), 'โรงเรียนรัฐราษฎร์อุปถัมภ์');
    await user.type(screen.getByLabelText('ชื่อผู้อำนวยการโรงเรียน'), 'นายสมชาย ใจดี');
    const titleInput = screen.getByLabelText('ตำแหน่งผู้ลงนาม');
    await user.clear(titleInput);
    await user.type(titleInput, 'ผู้อำนวยการโรงเรียนรัฐราษฎร์อุปถัมภ์');

    const svgLogo =
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="#9333ea"/></svg>';
    await user.upload(
      screen.getByLabelText('อัปโหลดรูปโลโก้โรงเรียน'),
      new File([svgLogo], 'logo.svg', { type: 'image/svg+xml' }),
    );

    await user.click(await screen.findByRole('button', { name: 'บันทึกข้อมูลโรงเรียน' }));

    // SweetAlert2 success toast appears AND Topbar reflects school name + logo
    expect(
      await screen.findByText('บันทึกข้อมูลโรงเรียนเรียบร้อยแล้ว'),
    ).toBeInTheDocument();
    expect(screen.getAllByAltText('โลโก้โรงเรียน').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('โรงเรียนรัฐราษฎร์อุปถัมภ์').length).toBeGreaterThanOrEqual(1);

    // Logout -> Confirm SweetAlert -> LoginPage shows School Profile before login
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    expect(await screen.findByText('ออกจากระบบเรียบร้อยแล้ว')).toBeInTheDocument();
    expect(await screen.findByAltText('โลโก้โรงเรียน')).toBeInTheDocument();
    expect(screen.getByText('โรงเรียนรัฐราษฎร์อุปถัมภ์')).toBeInTheDocument();

    // Teacher logs in -> Default Student Score Report shows logo, school name, and director signature info
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    await user.click(await screen.findByRole('button', { name: 'พิมพ์รายงานคะแนน' }));
    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(
      screen.getByLabelText('ระดับชั้น / ห้องเรียน'),
      'ม.1::1',
    );

    expect(
      await screen.findByRole('heading', { name: 'ใบแจ้งผลคะแนนรายบุคคล' }),
    ).toBeInTheDocument();
    expect(screen.getByText('(นายสมชาย ใจดี)')).toBeInTheDocument();
    expect(
      screen.getByText('ผู้อำนวยการโรงเรียนรัฐราษฎร์อุปถัมภ์'),
    ).toBeInTheDocument();
    expect(screen.getAllByAltText('โลโก้โรงเรียน').length).toBeGreaterThanOrEqual(2);
  });
});
