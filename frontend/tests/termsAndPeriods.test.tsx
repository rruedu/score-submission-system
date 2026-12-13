import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';

describe('Admin Academic Terms and Grading Period controls UI', () => {
  it('lets Admin create an Academic Term, activate it, and transition Grading Period states', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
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

  it('lets Admin toggle Score Release independently per Grading Period across active and past terms, persists after reload, and records Audit Logs', async () => {
    const user = userEvent.setup();
    const api = createTestApiClient([
      {
        id: 'u-admin',
        username: 'admin',
        password: 'Password123!',
        fullName: 'ฝ่ายวิชาการ',
        role: 'admin',
      },
    ]);

    const { unmount } = render(<App api={api} />);
    await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
    await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await user.click(
      await screen.findByRole('button', { name: 'ภาคเรียนและช่วงคะแนน' }),
    );

    // Create 1/2569 (active)
    await user.type(screen.getByLabelText('ปีการศึกษา'), '2569');
    await user.type(screen.getByLabelText('ภาคเรียนที่'), '1');
    await user.click(screen.getByRole('button', { name: 'สร้างภาคเรียน' }));
    expect(await screen.findByText('1/2569')).toBeInTheDocument();

    // Open pre_midterm for Teachers
    const preMidtermSelect = screen.getByLabelText('สถานะช่วงคะแนน ก่อนกลางภาค');
    await user.selectOptions(preMidtermSelect, 'open');
    expect(preMidtermSelect).toHaveValue('open');

    // Score Release defaults to unreleased (ยังไม่ประกาศ)
    const releasePreMidterm1Btn = screen.getByRole('button', {
      name: 'เปิดประกาศผลคะแนน ก่อนกลางภาค (1/2569)',
    });
    expect(releasePreMidterm1Btn).toHaveAttribute('aria-pressed', 'false');
    const preMidtermRow1 = releasePreMidterm1Btn.closest('tr')!;
    expect(within(preMidtermRow1).getByText('ยังไม่ประกาศ')).toBeInTheDocument();

    // Toggle Score Release ON for pre_midterm in 1/2569 without altering Teacher status
    await user.click(releasePreMidterm1Btn);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'เปิดประกาศผลคะแนนช่วงก่อนกลางภาคให้นักเรียนดูแล้ว',
    );
    expect(
      within(preMidtermRow1).getByText('เปิดประกาศผลให้นักเรียนดู'),
    ).toBeInTheDocument();
    expect(preMidtermSelect).toHaveValue('open');

    // Create 2/2569 (active), making 1/2569 a past Academic Term
    await user.type(screen.getByLabelText('ปีการศึกษา'), '2569');
    await user.type(screen.getByLabelText('ภาคเรียนที่'), '2');
    await user.click(screen.getByRole('button', { name: 'สร้างภาคเรียน' }));
    expect(await screen.findByText('2/2569')).toBeInTheDocument();

    // Toggle Score Release OFF on past term 1/2569 (even though Teacher select is disabled)
    const unreleasePreMidterm1Btn = screen.getByRole('button', {
      name: 'ปิดประกาศผลคะแนน ก่อนกลางภาค (1/2569)',
    });
    expect(unreleasePreMidterm1Btn).toBeEnabled();
    expect(unreleasePreMidterm1Btn).toHaveAttribute('aria-pressed', 'true');
    await user.click(unreleasePreMidterm1Btn);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'ปิดประกาศผลคะแนนช่วงก่อนกลางภาคแล้ว',
    );

    // Toggle Score Release ON for midterm in active term 2/2569
    const releaseMidterm2Btn = screen.getByRole('button', {
      name: 'เปิดประกาศผลคะแนน กลางภาค (2/2569)',
    });
    await user.click(releaseMidterm2Btn);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'เปิดประกาศผลคะแนนช่วงกลางภาคให้นักเรียนดูแล้ว',
    );

    // Reload the app (unmount + remount) and verify persisted Score Release state
    unmount();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole('button', { name: 'ภาคเรียนและช่วงคะแนน' }),
    );

    const persistedMidterm2Btn = await screen.findByRole('button', {
      name: 'ปิดประกาศผลคะแนน กลางภาค (2/2569)',
    });
    expect(persistedMidterm2Btn).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(persistedMidterm2Btn.closest('tr')!).getByText(
        'เปิดประกาศผลให้นักเรียนดู',
      ),
    ).toBeInTheDocument();

    const persistedPreMidterm1Btn = screen.getByRole('button', {
      name: 'เปิดประกาศผลคะแนน ก่อนกลางภาค (1/2569)',
    });
    expect(persistedPreMidterm1Btn).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(persistedPreMidterm1Btn.closest('tr')!).getByText('ยังไม่ประกาศ'),
    ).toBeInTheDocument();

    // Verify SET_SCORE_RELEASE appears in Audit Logs view
    await user.click(
      screen.getByRole('button', { name: 'แดชบอร์ดและส่งออกข้อมูล' }),
    );
    await user.click(
      await screen.findByRole('tab', { name: 'ประวัติการใช้งาน' }),
    );
    expect(
      (await screen.findAllByText('SET_SCORE_RELEASE')).length,
    ).toBeGreaterThanOrEqual(3);
  });
});
