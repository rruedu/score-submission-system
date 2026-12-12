import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('Admin Academic Terms and Grading Period controls UI', () => {
  it('lets Admin create an Academic Term, activate it, and transition Grading Period states', async () => {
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
      await screen.findByRole('button', { name: 'ภาคเรียนและช่วงคะแนน' }),
    );

    await user.type(screen.getByLabelText('ปีการศึกษา'), '2569');
    await user.type(screen.getByLabelText('ภาคเรียนที่'), '1');
    await user.click(screen.getByRole('button', { name: 'สร้างภาคเรียน' }));

    expect(await screen.findByText('1/2569')).toBeInTheDocument();

    const preMidtermSelect = screen.getByLabelText('สถานะช่วงคะแนน ก่อนกลางภาค');
    expect(preMidtermSelect).toHaveValue('hidden');

    await user.selectOptions(preMidtermSelect, 'open');
    expect(preMidtermSelect).toHaveValue('open');

    await user.selectOptions(preMidtermSelect, 'locked');
    expect(preMidtermSelect).toHaveValue('locked');
  });
});
