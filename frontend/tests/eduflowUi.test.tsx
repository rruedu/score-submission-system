import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('EDU FLOW-inspired Shell, Home Overview, and Paper-Canvas Preview', () => {
  it('shows all 4 Grading Periods and camera shortcut for Admin, while hiding Hidden periods for Teacher and supporting shortcut navigation', async () => {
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
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.logout(adminAuth.token);

    render(<App api={api} />);

    // Login card shows SCORE FLOW brand + system heading + developer credit (hidden on print)
    expect(screen.getByText('SCORE FLOW')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ระบบส่งผลคะแนน' })).toBeInTheDocument();
    const loginCredit = screen.getByText('ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ');
    expect(loginCredit).toHaveClass('no-print');

    // Admin login -> Home Overview shows active term + all 4 periods
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('สถานะช่วงคะแนนภาคเรียนปัจจุบัน')).toBeInTheDocument();
    expect(
      screen.getAllByText('ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ').length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      'ผู้พัฒนาระบบ: ครูไตรรัตน์ จันทร์มาศ',
    );
    expect(screen.getByRole('contentinfo')).toHaveClass('no-print');
    expect(await screen.findByText('ก่อนกลางภาค')).toBeInTheDocument();
    expect(screen.getByText('เปิดรับ')).toBeInTheDocument();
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

    // Logout -> cancelling keeps Admin logged in, confirming logs out with toast
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'ต้องการออกจากระบบใช่หรือไม่?',
    );
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.getByRole('heading', { name: 'ตั้งค่าโรงเรียน' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    expect(await screen.findByText('ออกจากระบบเรียบร้อยแล้ว')).toBeInTheDocument();

    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('เข้าสู่ระบบเรียบร้อยแล้ว')).toBeInTheDocument();

    // Teacher sees Open period (pre_midterm), NEVER sees Hidden periods (midterm/post_midterm/final)
    expect(await screen.findByText('ก่อนกลางภาค')).toBeInTheDocument();
    expect(screen.queryByText('กลางภาค')).not.toBeInTheDocument();
    expect(screen.queryByText('หลังกลางภาค')).not.toBeInTheDocument();
    expect(screen.queryByText('ปลายภาค')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เปลี่ยนโลโก้โรงเรียน' })).not.toBeInTheDocument();

    // Teacher shortcut card navigates to Teaching Assignments
    await user.click(
      screen.getByRole('button', { name: /ตั้งค่ารายวิชาที่สอน/ }),
    );
    expect(
      await screen.findByRole('heading', { name: 'รายวิชาที่สอน' }),
    ).toBeInTheDocument();
  });

  it('clears local session and still shows logout toast if backend logout request fails', async () => {
    const user = userEvent.setup();
    const baseApi = createTestApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี',
        role: 'teacher',
      },
    ]);
    const flakyLogoutApi = {
      ...baseApi,
      async logout() {
        throw new Error('Network offline');
      },
    };

    render(<App api={flakyLogoutApi} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );

    expect(await screen.findByText('ออกจากระบบเรียบร้อยแล้ว')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'เข้าสู่ระบบ' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('score_system_session_token')).toBeNull();
  });
});
