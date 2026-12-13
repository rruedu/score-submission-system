import { useEffect, useState } from 'react';
import {
  EMPTY_ROOM_ADVISORS,
  type RoomAdvisorsRecord,
  type TeacherSignatureEntry,
} from '@shared/index.js';

export const BLANK_SIGNATURE_LINE =
  '......................................................';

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

function serializeRoomAdvisors(record: RoomAdvisorsRecord): string {
  return `${record.advisor1TeacherId}\u0000${record.advisor1Name}\u0000${record.advisor2TeacherId}\u0000${record.advisor2Name}`;
}

export function useRoomAdvisors(
  termId: string,
  roomKey: string,
  activeTeachers: readonly TeacherSignatureEntry[],
  showElectronicSignatures: boolean,
  serverAdvisors?: RoomAdvisorsRecord | null,
) {
  const resolvedServer = serverAdvisors ?? EMPTY_ROOM_ADVISORS;
  const serverSignature = serializeRoomAdvisors(resolvedServer);

  const [advisors, setAdvisors] = useState<RoomAdvisorsRecord>(() => ({
    ...resolvedServer,
  }));

  useEffect(() => {
    setAdvisors({ ...resolvedServer });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termId, roomKey, serverSignature]);

  const updateAdvisors = (patch: Partial<RoomAdvisorsRecord>) => {
    setAdvisors((prev) => ({ ...prev, ...patch }));
  };

  const advisor1 = resolveAdvisorSlot(
    advisors.advisor1TeacherId,
    advisors.advisor1Name,
    activeTeachers,
    showElectronicSignatures,
  );
  const advisor2 = resolveAdvisorSlot(
    advisors.advisor2TeacherId,
    advisors.advisor2Name,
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
