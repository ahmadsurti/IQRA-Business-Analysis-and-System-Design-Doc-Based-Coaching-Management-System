import {
  CalendarCheck,
  GraduationCap,
  Home,
  type LucideIcon,
  Megaphone,
  Settings,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import type { Role } from '@/lib/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const home: NavItem = { to: '/', label: 'Home', icon: Home };
const students: NavItem = { to: '/students', label: 'Students', icon: Users };
const fees: NavItem = { to: '/fees', label: 'Fees', icon: Wallet };
const attendance: NavItem = { to: '/attendance', label: 'Attendance', icon: CalendarCheck };
const exams: NavItem = { to: '/exams', label: 'Exams', icon: GraduationCap };
const results: NavItem = { to: '/results', label: 'Results', icon: Trophy };
const notices: NavItem = { to: '/notices', label: 'Notices', icon: Megaphone };
const settings: NavItem = { to: '/settings', label: 'Settings', icon: Settings };

/** `primary` fills the phone tab bar (max 5 incl. "More"); `more` appears under the More sheet and in the desktop sidebar. */
export const NAV: Record<Role, { primary: NavItem[]; more: NavItem[] }> = {
  owner: { primary: [home, students, fees, attendance], more: [exams, notices, settings] },
  staff: { primary: [home, attendance, students, exams, notices], more: [] },
  family: { primary: [home, attendance, fees, results, notices], more: [] },
};
