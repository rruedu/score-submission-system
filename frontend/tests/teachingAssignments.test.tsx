import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('Teacher Teaching Assignment Setup UI', () => {
  it('validates 100-point sum, creates Teaching Assignment from central rooms, and displays synced Students', async () => {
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
    await api.logout(adminAuth.token);

    render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(await screen.findByRole('button', { name: 'รายวิชาที่สอน' }));

    await screen.findByRole('option', { name: /ม\.1\/1/ });
    await user.selectOptions(screen.getByLabelText('ชั้น / ห้องเรียน'), 'ม.1::1');
    await user.type(screen.getByLabelText('รหัสวิชา'), 'ว21101');
    await user.type(screen.getByLabelText('ชื่อวิชา'), 'วิทยาศาสตร์ 1');

    await user.clear(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'));
    await user.type(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'), '10');
    await user.click(screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      /ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100/,
    );

    await user.click(await screen.findByRole('button', { name: 'ตกลง' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100/,
    );

    await user.clear(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'));
    await user.type(screen.getByLabelText('คะแนนเต็ม ก่อนกลางภาค'), '25');
    await user.click(screen.getByRole('button', { name: 'บันทึกรายวิชาที่สอน' }));

    expect(await screen.findByText(/ว21101/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ดูข้อมูลนักเรียน' }));
    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();
  });
});
