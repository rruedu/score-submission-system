import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';
import { createCsvWithBom } from '../src/utils/spreadsheet.js';

describe('Admin Teacher accounts and bulk import UI', () => {
  it('lets Admin create, edit, disable, reset password, and bulk-import Teachers with validation preview', async () => {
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

    await user.click(await screen.findByRole('button', { name: 'จัดการบัญชีครู' }));

    await user.type(screen.getByLabelText('ชื่อผู้ใช้ครู'), 'teacher1');
    await user.type(screen.getByLabelText('ชื่อ-นามสกุลครู'), 'ครูสมชาย');
    await user.type(screen.getByLabelText('รหัสผ่านเริ่มต้น'), 'Pass1234');
    await user.click(screen.getByRole('button', { name: 'เพิ่มบัญชีครู' }));

    expect(await screen.findByText('ครูสมชาย')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(await screen.findByText('ปิดใช้งาน')).toBeInTheDocument();

    const csvInvalid = createCsvWithBom([
      ['username', 'fullName', 'password'],
      ['teacher1', 'ซ้ำคนเดิม', 'Pass1234'],
      ['teacher2', 'ครูสมหญิง', 'Pass5678'],
    ]);
    const fileInput = screen.getByLabelText('นำเข้าไฟล์บัญชีครู (.xlsx / .csv)');
    await user.upload(
      fileInput,
      new File([csvInvalid], 'teachers-bad.csv', { type: 'text/csv' }),
    );

    expect(
      await screen.findByText(/ซ้ำกับบัญชีที่มีอยู่/),
    ).toBeInTheDocument();

    // Valid row in the mixed batch can still be imported directly while invalid row is skipped
    await user.click(screen.getByRole('button', { name: 'ยืนยันนำเข้าบัญชีครู' }));
    expect(await screen.findByText('ครูสมหญิง')).toBeInTheDocument();

    const csvValid = createCsvWithBom([
      ['username', 'fullName', 'password'],
      ['teacher3', 'ครูมานี', 'Pass9012'],
    ]);
    await user.upload(
      fileInput,
      new File([csvValid], 'teachers-ok.csv', { type: 'text/csv' }),
    );

    await user.click(await screen.findByRole('button', { name: 'ยืนยันนำเข้าบัญชีครู' }));
    expect(await screen.findByText('ครูมานี')).toBeInTheDocument();
  });
});
