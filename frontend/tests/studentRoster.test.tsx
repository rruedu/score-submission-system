import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';
import { createCsvWithBom } from '../src/utils/spreadsheet.js';

describe('Admin Central Student Roster UI', () => {
  it('lets Admin add, withdraw, filter, and bulk-import Students per Academic Term', async () => {
    const user = userEvent.setup();
    const api = createInMemoryApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
    ]);

    const adminAuth = await api.login({ username: 'admin', password: 'Password123!' });
    await api.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    await api.logout(adminAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'ทะเบียนนักเรียนกลาง' }),
    );

    await user.type(await screen.findByLabelText('รหัสนักเรียน'), '69001');
    await user.type(screen.getByLabelText('ชื่อ-นามสกุลนักเรียน'), 'เด็กชายกิตติ');
    await user.type(screen.getByLabelText('ระดับชั้น'), 'ม.1');
    await user.type(screen.getByLabelText('ห้อง'), '1');
    await user.type(screen.getByLabelText('เลขที่'), '1');
    await user.click(screen.getByRole('button', { name: 'เพิ่มนักเรียน' }));

    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();

    const csv = createCsvWithBom([
      ['studentCode', 'fullName', 'gradeLevel', 'room', 'seatNumber'],
      ['69002', 'เด็กหญิงมานี', 'ม.1', '1', '2'],
      ['69003', 'เด็กชายปิติ', 'ม.1', '2', '1'],
    ]);
    await user.upload(
      screen.getByLabelText('นำเข้าไฟล์ข้อมูลนักเรียน (.xlsx / .csv)'),
      new File([csv], 'students.csv', { type: 'text/csv' }),
    );

    await user.click(await screen.findByRole('button', { name: 'ยืนยันนำเข้านักเรียน' }));
    expect(await screen.findByText('เด็กหญิงมานี')).toBeInTheDocument();
    expect(screen.getByText('เด็กชายปิติ')).toBeInTheDocument();

    // Edit an individual student's name
    await user.click(screen.getAllByRole('button', { name: 'แก้ไข' })[0]!);
    const editNameInput = screen.getByLabelText('แก้ไขชื่อนักเรียน');
    await user.clear(editNameInput);
    await user.type(editNameInput, 'เด็กชายกิตติ แก้ไขแล้ว');
    await user.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText('เด็กชายกิตติ แก้ไขแล้ว')).toBeInTheDocument();

    // Filter by room 1 while keeping room 2 option available in dropdown
    const roomSelect = screen.getByLabelText('กรองห้อง');
    await user.selectOptions(roomSelect, '1');
    expect(screen.queryByText('เด็กชายปิติ')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: '2' })).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'ย้ายออก' })[0]!);
    expect(await screen.findByText('ย้ายออกแล้ว')).toBeInTheDocument();
  });

  it('offers a direct button to go to Terms & Periods when no Academic Term exists yet', async () => {
    const user = userEvent.setup();
    const api = createInMemoryApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
    ]);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'ทะเบียนนักเรียนกลาง' }),
    );

    await user.click(
      await screen.findByRole('button', { name: 'ไปสร้างภาคเรียน' }),
    );

    expect(await screen.findByLabelText('ปีการศึกษา')).toBeInTheDocument();
  });
});
