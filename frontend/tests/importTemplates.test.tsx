import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createTestApiClient } from './testApiClient.js';
import { App } from '../src/app/App.js';
import {
  STUDENT_IMPORT_TEMPLATE_ROWS,
  TEACHER_IMPORT_TEMPLATE_ROWS,
  validateStudentImportRows,
  validateTeacherImportRows,
} from '../src/utils/importTemplates.js';
import {
  createCsvWithBom,
  createXlsxBytes,
  parseSpreadsheetFile,
  sanitizeFilenameSegment,
} from '../src/utils/spreadsheet.js';

describe('Admin Import Templates (Teachers & Students)', () => {
  it('generates valid Teacher and Student .xlsx/.csv templates that round-trip cleanly through spreadsheet parsing', async () => {
    const teacherXlsx = createXlsxBytes([
      { name: 'Teachers', rows: TEACHER_IMPORT_TEMPLATE_ROWS },
    ]);
    const parsedTeacherXlsx = await parseSpreadsheetFile(
      new File([teacherXlsx as BlobPart], 'teacher-import-template.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    expect(parsedTeacherXlsx.headers).toEqual([
      'username',
      'fullName',
      'password',
    ]);
    expect(parsedTeacherXlsx.rows).toHaveLength(2);
    expect(parsedTeacherXlsx.rows[0]?.cells.username).toBe('teacher01');

    const studentCsv = createCsvWithBom(STUDENT_IMPORT_TEMPLATE_ROWS);
    const parsedStudentCsv = await parseSpreadsheetFile(
      new File([studentCsv], 'student-import-template.csv', {
        type: 'text/csv;charset=utf-8',
      }),
    );
    expect(parsedStudentCsv.headers).toEqual([
      'studentCode',
      'fullName',
      'gradeLevel',
      'room',
      'seatNumber',
    ]);
    expect(parsedStudentCsv.rows).toHaveLength(3);
    expect(parsedStudentCsv.rows[0]?.cells.studentCode).toBe('69001');
  });

  it('validates teacher and student bulk-import rows and sanitizes export filename segments', () => {
    expect(sanitizeFilenameSegment('ว21101/A *1')).toBe('ว21101_A__1');

    const teacherPreview = validateTeacherImportRows(
      [
        {
          rowNumber: 2,
          cells: {
            username: 'existing1',
            fullName: 'ครูซ้ำ',
            password: 'Password1!',
          },
        },
        {
          rowNumber: 3,
          cells: {
            username: 'new1',
            fullName: 'ครูใหม่ 1',
            password: '123',
          },
        },
        {
          rowNumber: 4,
          cells: {
            'ชื่อผู้ใช้': 'new2',
            'ชื่อ-นามสกุล': 'ครูใหม่ 2',
            'รหัสผ่าน': 'Password1!',
            status: 'disabled',
          },
        },
        {
          rowNumber: 5,
          cells: {
            username: 'new2',
            fullName: 'ครูซ้ำในไฟล์',
            password: 'Password1!',
          },
        },
      ],
      new Set(['existing1']),
    );
    expect(teacherPreview[0]?.error).toContain('ซ้ำกับบัญชีที่มีอยู่');
    expect(teacherPreview[1]?.error).toContain('รหัสผ่านต้องมีอย่างน้อย');
    expect(teacherPreview[2]).toMatchObject({
      username: 'new2',
      status: 'disabled',
      error: null,
    });
    expect(teacherPreview[3]?.error).toContain('ซ้ำกันในไฟล์');

    const studentPreview = validateStudentImportRows(
      [
        {
          rowNumber: 2,
          cells: {
            studentCode: '69001',
            fullName: 'ซ้ำภาคเรียน',
            gradeLevel: 'ม.1',
            room: '1',
            seatNumber: '1',
          },
        },
        {
          rowNumber: 3,
          cells: {
            'รหัสนักเรียน': '69002',
            'ชื่อ-นามสกุล': 'นักเรียนใหม่',
            'ระดับชั้น': 'ม.1',
            'ห้อง': '1',
            'เลขที่': '-5',
          },
        },
        {
          rowNumber: 4,
          cells: {
            'รหัสนักเรียน': '69003',
            'ชื่อ-นามสกุล': 'นักเรียนปกติ',
            'ระดับชั้น': 'ม.1',
            'ห้อง': '1',
            'เลขที่': '3',
          },
        },
      ],
      new Set(['69001']),
    );
    expect(studentPreview[0]?.error).toContain('ซ้ำในภาคเรียนนี้');
    expect(studentPreview[1]?.error).toContain('เลขที่ไม่ถูกต้อง');
    expect(studentPreview[2]).toMatchObject({
      studentCode: '69003',
      seatNumber: 3,
      status: 'active',
      error: null,
    });
  });

  it('exposes .xlsx and .csv sample download buttons in Teacher Accounts and Student Roster views', async () => {
    const user = userEvent.setup();
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlMock = vi.fn().mockReturnValue('blob:mock-template');
    const revokeObjectUrlMock = vi.fn();
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      const api = createTestApiClient([
        {
          id: 'u-admin',
          username: 'admin',
          password: 'Password123!',
          fullName: 'ฝ่ายวิชาการ',
          role: 'admin',
        },
      ]);
      const auth = await api.login({
        username: 'admin',
        password: 'Password123!',
      });
      await api.createTerm({
        token: auth.token,
        academicYear: '2569',
        termNumber: '1',
        displayLabel: '1/2569',
        activate: true,
      });
      await api.logout(auth.token);

      render(<App api={api} />);
      await user.type(screen.getByLabelText('ชื่อผู้ใช้'), 'admin');
      await user.type(screen.getByLabelText('รหัสผ่าน'), 'Password123!');
      await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

      // Teacher Accounts view sample downloads
      await user.click(
        await screen.findByRole('button', { name: 'จัดการบัญชีครู' }),
      );
      await user.click(
        await screen.findByRole('button', {
          name: 'ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)',
        }),
      );
      expect(
        await screen.findByText('ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx) เรียบร้อยแล้ว'),
      ).toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'ดาวน์โหลดไฟล์ตัวอย่าง (.csv)' }),
      );
      expect(
        await screen.findByText('ดาวน์โหลดไฟล์ตัวอย่าง (.csv) เรียบร้อยแล้ว'),
      ).toBeInTheDocument();

      // Student Roster view sample downloads
      await user.click(
        screen.getByRole('button', { name: 'ทะเบียนนักเรียนกลาง' }),
      );
      await user.click(
        await screen.findByRole('button', {
          name: 'ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)',
        }),
      );
      await user.click(
        screen.getByRole('button', { name: 'ดาวน์โหลดไฟล์ตัวอย่าง (.csv)' }),
      );

      expect(createObjectUrlMock).toHaveBeenCalledTimes(4);
      expect(anchorClickSpy).toHaveBeenCalledTimes(4);
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      anchorClickSpy.mockRestore();
    }
  });
});
