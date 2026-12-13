import { describe, expect, it } from 'vitest';
import {
  compareThaiNumeric,
  filterStudentDirectory,
  reconcileGradeRoomFilter,
} from '../src/utils/directoryFilter.js';

describe('directoryFilter (shared cascading grade/room & student search)', () => {
  it('sorts Thai grade levels and room numbers numerically', () => {
    expect(['ม.10', 'ม.2', 'ม.1', 'ป.6'].sort(compareThaiNumeric)).toEqual([
      'ป.6',
      'ม.1',
      'ม.2',
      'ม.10',
    ]);
    expect(['10', '2', '1'].sort(compareThaiNumeric)).toEqual(['1', '2', '10']);
  });

  it('scopes rooms to selected grade and auto-reconciles phantom rooms and stale grades', () => {
    const items = [
      { gradeLevel: 'ม.1', room: '1' },
      { gradeLevel: 'ม.1', room: '2' },
      { gradeLevel: 'ม.1', room: '10' },
      { gradeLevel: 'ม.2', room: '1' },
      { gradeLevel: 'ม.10', room: '3' },
    ];

    // Switching from ม.1 room 10 to ม.2 (which only has room 1) reconciles room -> '' instead of trapping empty
    const switched = reconcileGradeRoomFilter(items, {
      gradeLevel: 'ม.2',
      room: '10',
    });
    expect(switched.grades).toEqual(['ม.1', 'ม.2', 'ม.10']);
    expect(switched.rooms).toEqual(['1']);
    expect(switched.effectiveGrade).toBe('ม.2');
    expect(switched.effectiveRoom).toBe('');

    // Stale grade from another Academic Term resets cleanly to ''
    const stale = reconcileGradeRoomFilter(items, {
      gradeLevel: 'ม.6',
      room: '5',
    });
    expect(stale.effectiveGrade).toBe('');
    expect(stale.effectiveRoom).toBe('');
    expect(stale.rooms).toEqual(['1', '2', '3', '10']);
  });

  it('filters Student directory records by grade, cascaded room, and code/name search', () => {
    const students = [
      {
        gradeLevel: 'ม.1',
        room: '1',
        studentCode: '69001',
        fullName: 'เด็กชายกิตติ ใจดี',
      },
      {
        gradeLevel: 'ม.1',
        room: '2',
        studentCode: '69002',
        fullName: 'เด็กหญิงมานี มีใจ',
      },
      {
        gradeLevel: 'ม.2',
        room: '1',
        studentCode: '69003',
        fullName: 'เด็กชายสมชาย ใจดี',
      },
    ];

    const bySearch = filterStudentDirectory(students, {
      gradeLevel: '',
      room: '',
      search: 'ใจดี',
    });
    expect(bySearch.items.map((s) => s.studentCode)).toEqual(['69001', '69003']);
    expect(bySearch.hasActiveFilter).toBe(true);

    // Switching grade to ม.2 with stale room '2' reconciles room -> '' and shows ม.2/1
    const byGradeAfterSwitch = filterStudentDirectory(students, {
      gradeLevel: 'ม.2',
      room: '2',
      search: '',
    });
    expect(byGradeAfterSwitch.effectiveRoom).toBe('');
    expect(byGradeAfterSwitch.items.map((s) => s.studentCode)).toEqual(['69003']);
  });
});
