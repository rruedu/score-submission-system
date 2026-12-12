import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('Authentication and role navigation UI', () => {
  it('shows Admin navigation after Admin login and Teacher navigation after Teacher login, and shows errors on invalid login', async () => {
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
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    const { unmount } = render(<App api={api} />);

    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    );

    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    );
    await screen.findByRole('button', { name: 'เข้าสู่ระบบ' });

    await user.clear(screen.getByLabelText('รหัสผ่าน'));
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ฝ่ายวิชาการ')).toBeInTheDocument();
    expect(screen.getByText('แอดมิน')).toBeInTheDocument();
    expect(screen.getByText('จัดการบัญชีครู')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    expect(await screen.findByText('ออกจากระบบเรียบร้อยแล้ว')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    expect(screen.getByText('ครู')).toBeInTheDocument();
    expect(screen.getByText('รายวิชาที่สอน')).toBeInTheDocument();
    expect(screen.queryByText('จัดการบัญชีครู')).not.toBeInTheDocument();

    unmount();
  });

  it('persists session across page reloads and returns to login when stored token is invalid', async () => {
    const user = userEvent.setup();
    const api = createInMemoryApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    const firstRender = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    firstRender.unmount();

    const secondRender = render(<App api={api} />);
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    secondRender.unmount();

    window.localStorage.setItem('score_system_session_token', 'stale-bad-token');
    render(<App api={api} />);
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();
  });

  it('returns to login when an in-memory session expires after reload', async () => {
    const user = userEvent.setup();
    let currentMs = Date.parse('2026-12-12T10:00:00.000Z');
    const api = createInMemoryApiClient(
      [
        {
          id: 'u-teacher',
          username: 'teacher1',
          password: 'Teacher123!',
          fullName: 'ครูสมศรี ใจดี',
          role: 'teacher',
        },
      ],
      { now: () => currentMs },
    );

    const firstRender = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
    firstRender.unmount();

    currentMs += 13 * 60 * 60 * 1000;
    render(<App api={api} />);
    expect(await screen.findByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();
  });

  it('allows an authenticated user to change their password and log in with the new password', async () => {
    const user = userEvent.setup();
    const api = createInMemoryApiClient([
      {
        id: 'u-teacher',
        username: 'teacher1',
        password: 'Teacher123!',
        fullName: 'ครูสมศรี ใจดี',
        role: 'teacher',
      },
    ]);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));

    await user.type(screen.getByLabelText('รหัสผ่านปัจจุบัน'), 'Teacher123!');
    await user.type(screen.getByLabelText('รหัสผ่านใหม่'), 'UpdatedPass999!');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'Mismatch999!');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน',
    );

    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน',
    );

    await user.clear(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'));
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), 'UpdatedPass999!');
    await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว',
    );

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(
      await screen.findByRole('button', { name: 'ยืนยันออกจากระบบ' }),
    );
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'UpdatedPass999!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('ครูสมศรี ใจดี')).toBeInTheDocument();
  });
});
