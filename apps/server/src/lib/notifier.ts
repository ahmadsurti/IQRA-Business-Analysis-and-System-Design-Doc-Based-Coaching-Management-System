export interface PushMessage {
  title: string;
  body: string;
  /** In-app path to open when tapped, e.g. '/fees'. */
  url?: string;
  /** Messages with the same tag replace each other on the device. */
  tag?: string;
}

/**
 * Fire-and-forget push notifications. Implementations must NEVER throw or reject:
 * a failed notification must not fail the request that caused it.
 */
export interface Notifier {
  toUsers(userIds: string[], message: PushMessage): Promise<void>;
  /** Every family login linked (student_access) to any of these students. */
  toStudentFamilies(studentIds: string[], message: PushMessage): Promise<void>;
  /** Every active user holding one of these roles. */
  toRoles(roles: ('owner' | 'staff' | 'family')[], message: PushMessage): Promise<void>;
}

export const noopNotifier: Notifier = {
  async toUsers() {},
  async toStudentFamilies() {},
  async toRoles() {},
};
