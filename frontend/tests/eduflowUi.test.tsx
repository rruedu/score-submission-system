import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('EDU FLOW-inspired Shell, Home Overview, and Paper-Canvas Preview', () => {
  it('shows all 4 Grading Periods and camera shortcut for Admin, while hiding Hidden periods for Teacher and supporting shortcut navigation', async () => {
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
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.logout(adminAuth.token);

    render(<App api={api} />);

    // Login card shows SCORE FLOW brand + system heading
    expect(screen.getByText('SCORE FLOW')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ระบบส่งผลคะแนน' })).toBeInTheDocument();

    // Admin login -> Home Overview shows active term + all 4 periods
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('สถานะช่วงคะแนนภาคเรียนปัจจุบัน')).toBeInTheDocument();
    expect(await screen.findByText('ก่อนกลางภาค')).toBeInTheDocument();
    expect(screen.getByText('เปิดให้กรอก')).toBeInTheDocument();
    expect(screen.getByText('ปลายภาค')).toBeInTheDocument();
    expect(screen.getAllByText('ยังไม่เปิด').length).toBe(3);

    // Admin camera icon shortcut navigates directly to School Settings
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนโลโก้โรงเรียน' }));
    expect(
      await screen.findByRole('heading', { name: 'ตั้งค่าโรงเรียน' }),
    ).toBeInTheDocument();

    // Mobile drawer toggle opens sidebar and Escape closes it
    const menuBtn = screen.getByRole('button', { name: 'เปิดเมนู' });
    await user.click(menuBtn);
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');

    // Logout -> Teacher login
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    // Teacher sees Open period (pre_midterm), NEVER sees Hidden periods (midterm/post_midterm/final)
    expect(await screen.findByText('ก่อนกลางภาค')).toBeInTheDocument();
    expect(screen.queryByText('กลางภาค')).not.toBeInTheDocument();
    expect(screen.queryByText('หลังกลางภาค')).not.toBeInTheDocument();
    expect(screen.queryByText('ปลายภาค')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เปลี่ยนโลโก้โรงเรียน' })).not.toBeInTheDocument();

    // Teacher shortcut card navigates to Teaching Assignments
    await user.click(
      screen.getByRole('button', { name: /ตั้งค่ารายวิชาและคะแนนเต็ม/ }),
    );
    expect(
      await screen.findByRole('heading', { name: 'รายวิชาที่สอน' }),
    ).toBeInTheDocument();
  });
});
