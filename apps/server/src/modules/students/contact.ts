export interface ContactSource {
  primaryContact: 'father' | 'mother';
  fatherName: string | null;
  fatherPhone: string | null;
  motherName: string | null;
  motherPhone: string | null;
  altPhone: string | null;
}

export interface Contact {
  name: string | null;
  phone: string | null;
}

/**
 * Who to call about a student: the primary-contact parent, else the other parent, else the
 * alternate number (which has no name). A parent without a phone is skipped, not returned.
 */
export function pickContact(student: ContactSource): Contact {
  const father = { name: student.fatherName, phone: student.fatherPhone };
  const mother = { name: student.motherName, phone: student.motherPhone };
  const parents = student.primaryContact === 'mother' ? [mother, father] : [father, mother];
  return parents.find((p) => p.phone) ?? { name: null, phone: student.altPhone };
}
