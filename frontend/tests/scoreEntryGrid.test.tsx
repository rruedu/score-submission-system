import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createInMemoryApiClient } from '../src/api/inMemoryApiClient.js';
import { App } from '../src/app/App.js';

describe('Spreadsheet-Style Score Entry Grid UI', () => {
  it('renders only Open and Locked periods, tracks unsaved changes, batch-saves 0 vs blank, and allows explicit Submit when complete', async () => {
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
    await api.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 2,
      status: 'active',
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    await api.setGradingPeriodStatus({
      token: adminAuth.token,
      termId: term.id,
      periodKey: 'midterm',
      status: 'locked',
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
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'teacher1');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Teacher123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'กรอกและนำเข้าคะแนน' }),
    );

    expect(await screen.findByText('เด็กชายกิตติ')).toBeInTheDocument();
    expect(screen.queryByText(/หลังกลางภาค/)).not.toBeInTheDocument();

    const input1 = screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กชายกิตติ');
    const input2 = screen.getByLabelText('คะแนน ก่อนกลางภาค ของ เด็กหญิงมานี');
    const lockedInput = screen.getByLabelText('คะแนน กลางภาค ของ เด็กชายกิตติ');
    expect(lockedInput).toBeDisabled();

    await user.type(input1, '0');
    expect(screen.getByText('มีการแก้ไขที่ยังไม่บันทึก')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'บันทึกคะแนน' }));
    expect(await screen.findByRole('status')).toHaveTextContent('บันทึกคะแนนเรียบร้อยแล้ว');
    expect(input1).toHaveValue('0');
    expect(input2).toHaveValue('');

    const submitBtn = screen.getByRole('button', {
      name: 'ยืนยันส่งคะแนน ก่อนกลางภาค',
    });
    expect(submitBtn).toBeDisabled();

    await user.type(input2, '22.5');
    await user.click(screen.getByRole('button', { name: 'บันทึกคะแนน' }));
    expect(await screen.findByRole('status')).toHaveTextContent('บันทึกคะแนนเรียบร้อยแล้ว');

    await user.click(
      screen.getByRole('button', { name: 'ยืนยันส่งคะแนน ก่อนกลางภาค' }),
    );
    await user.click(await screen.findByRole('button', { name: 'ยืนยันส่งคะแนน' }));
    expect(await screen.findByText(/ส่งแล้ว/)).toBeInTheDocument();
  });
});
