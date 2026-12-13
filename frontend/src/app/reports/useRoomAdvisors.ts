import { useEffect, useState } from 'react';
import type {
  RoomAdvisorsRecord,
  TeacherSignatureEntry,
} from '@shared/index.js';

export const BLANK_SIGNATURE_LINE =
  '......................................................';

const ADVISOR_STORAGE_PREFIX = 'score_system_room_advisors';

export interface StoredAdvisors {
  advisor1TeacherId: string;
  advisor1: string;
  advisor2TeacherId: string;
  advisor2: string;
}

const EMPTY_ADVISORS: StoredAdvisors = {
  advisor1TeacherId: '',
  advisor1: '',
  advisor2TeacherId: '',
  advisor2: '',
};

function getAdvisorStorageKey(termId: string, roomKey: string): string {
  return `${ADVISOR_STORAGE_PREFIX}::${termId}::${roomKey}`;
}

export function loadStoredAdvisors(
  termId: string,
  roomKey: string,
): StoredAdvisors {
  if (!termId || !roomKey) {
    return { ...EMPTY_ADVISORS };
  }
  try {
    const raw = window.localStorage.getItem(
      getAdvisorStorageKey(termId, roomKey),
    );
    if (!raw) {
      return { ...EMPTY_ADVISORS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAdvisors>;
    return {
      advisor1TeacherId:
        typeof parsed.advisor1TeacherId === 'string'
          ? parsed.advisor1TeacherId
          : '',
      advisor1: typeof parsed.advisor1 === 'string' ? parsed.advisor1 : '',
      advisor2TeacherId:
        typeof parsed.advisor2TeacherId === 'string'
          ? parsed.advisor2TeacherId
          : '',
      advisor2: typeof parsed.advisor2 === 'string' ? parsed.advisor2 : '',
    };
  } catch {
    return { ...EMPTY_ADVISORS };
  }
}

export function saveStoredAdvisors(
  termId: string,
  roomKey: string,
  advisors: StoredAdvisors,
): void {
  if (!termId || !roomKey) {
    return;
  }
  try {
    window.localStorage.setItem(
      getAdvisorStorageKey(termId, roomKey),
      JSON.stringify(advisors),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function hasAnyServerAdvisor(
  record: RoomAdvisorsRecord | null | undefined,
): record is RoomAdvisorsRecord {
  return Boolean(
    record &&
      (record.advisor1TeacherId ||
        record.advisor1Name ||
        record.advisor2TeacherId ||
        record.advisor2Name),
  );
}

function fromServerRecord(record: RoomAdvisorsRecord): StoredAdvisors {
  return {
    advisor1TeacherId: record.advisor1TeacherId,
    advisor1: record.advisor1Name,
    advisor2TeacherId: record.advisor2TeacherId,
    advisor2: record.advisor2Name,
  };
}

export interface ResolvedAdvisorSlot {
  teacherId: string;
  manualName: string;
  displayName: string;
  signatureDataUrl: string | null;
  hasMissingSignatureWarning: boolean;
}

function resolveAdvisorSlot(
  teacherId: string,
  manualName: string,
  activeTeachers: readonly TeacherSignatureEntry[],
  showElectronicSignatures: boolean,
): ResolvedAdvisorSlot {
  const teacher = activeTeachers.find((t) => t.teacherId === teacherId);
  const displayName =
    teacher?.fullName.trim() || manualName.trim() || BLANK_SIGNATURE_LINE;
  return {
    teacherId,
    manualName,
    displayName,
    signatureDataUrl: showElectronicSignatures
      ? (teacher?.signatureDataUrl ?? null)
      : null,
    hasMissingSignatureWarning: Boolean(
      teacherId && !teacher?.signatureDataUrl,
    ),
  };
}

export function useRoomAdvisors(
  termId: string,
  roomKey: string,
  activeTeachers: readonly TeacherSignatureEntry[],
  showElectronicSignatures: boolean,
  serverAdvisors?: RoomAdvisorsRecord | null,
) {
  const [advisors, setAdvisors] = useState<StoredAdvisors>(() =>
    hasAnyServerAdvisor(serverAdvisors)
      ? fromServerRecord(serverAdvisors)
      : loadStoredAdvisors(termId, roomKey),
  );

  useEffect(() => {
    if (hasAnyServerAdvisor(serverAdvisors)) {
      const synced = fromServerRecord(serverAdvisors);
      setAdvisors(synced);
      saveStoredAdvisors(termId, roomKey, synced);
      return;
    }
    setAdvisors(loadStoredAdvisors(termId, roomKey));
  }, [
    termId,
    roomKey,
    serverAdvisors?.advisor1TeacherId,
    serverAdvisors?.advisor1Name,
    serverAdvisors?.advisor2TeacherId,
    serverAdvisors?.advisor2Name,
  ]);

  const updateAdvisors = (patch: Partial<StoredAdvisors>) => {
    setAdvisors((prev) => {
      const next = { ...prev, ...patch };
      saveStoredAdvisors(termId, roomKey, next);
      return next;
    });
  };

  const advisor1 = resolveAdvisorSlot(
    advisors.advisor1TeacherId,
    advisors.advisor1,
    activeTeachers,
    showElectronicSignatures,
  );
  const advisor2 = resolveAdvisorSlot(
    advisors.advisor2TeacherId,
    advisors.advisor2,
    activeTeachers,
    showElectronicSignatures,
  );

  return {
    advisors,
    advisor1,
    advisor2,
    updateAdvisors,
  };
}
