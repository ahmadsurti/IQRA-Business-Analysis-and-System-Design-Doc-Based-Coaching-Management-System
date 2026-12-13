import type { StudentDetail } from '@iqra/shared';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

type Contacts = Pick<
  StudentDetail,
  'primaryContact' | 'fatherName' | 'fatherPhone' | 'motherName' | 'motherPhone' | 'altPhone'
>;

export interface Guardian {
  name: string | null;
  phone: string | null;
}

/** Who to message about fees: the primary contact if they have a phone, else the other parent, else the alternate number. */
export function guardianOf(s: Contacts): Guardian {
  const father = { name: s.fatherName, phone: s.fatherPhone };
  const mother = { name: s.motherName, phone: s.motherPhone };
  const [first, second] = s.primaryContact === 'mother' ? [mother, father] : [father, mother];
  if (first.phone) return first;
  if (second.phone) return second;
  return { name: first.name ?? second.name, phone: s.altPhone };
}

/**
 * The student's guardian for WhatsApp links. Owner-only screens use it; while it loads or if it
 * fails the caller still gets a working link (WhatsApp opens and the owner picks the chat).
 */
export function useGuardian(studentId: string | undefined, enabled: boolean): Guardian {
  const { data } = useQuery({
    queryKey: ['students', 'detail', studentId],
    queryFn: () => unwrap(api.students[':id'].$get({ param: { id: studentId as string } })),
    enabled: enabled && Boolean(studentId),
  });
  return data ? guardianOf(data) : { name: null, phone: null };
}
