export const ROLES = ['owner', 'staff', 'family'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Global capabilities. Family users have none of these: they only ever reach
 * data through `student_access` (their own children), enforced on the server.
 */
export const PERMISSIONS = [
  'students:read',
  'students:write',
  'fees:manage',
  'attendance:mark',
  'attendance:override',
  'exams:manage',
  'notices:manage',
  'users:manage',
  'settings:manage',
  'audit:read',
  'export:run',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  staff: ['students:read', 'attendance:mark', 'exams:manage', 'notices:manage'],
  family: [],
};

export const can = (role: Role, permission: Permission): boolean =>
  MATRIX[role].includes(permission);

export const permissionsFor = (role: Role): readonly Permission[] => MATRIX[role];
