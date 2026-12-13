import { Hono } from 'hono';
import type { AppEnv } from './lib/context';
import { academicsRoutes } from './modules/academics/routes';
import { attendanceRoutes } from './modules/attendance/routes';
import { authRoutes } from './modules/auth/routes';
import { examsRoutes } from './modules/exams/routes';
import { exportRoutes } from './modules/export/routes';
import { feesRoutes } from './modules/fees/routes';
import { instituteRoutes } from './modules/institute/routes';
import { noticesRoutes } from './modules/notices/routes';
import { pushRoutes } from './modules/push/routes';
import { studentsRoutes } from './modules/students/routes';
import { usersRoutes } from './modules/users/routes';

/**
 * Every module router is mounted at '/' and declares its own full paths, so one module can
 * own cross-cutting URLs (e.g. fees owns /students/:id/fees). Order matters only for
 * overlapping patterns; none exist today.
 */
export const buildApi = () =>
  new Hono<AppEnv>()
    .route('/', authRoutes)
    .route('/', instituteRoutes)
    .route('/', academicsRoutes)
    .route('/', usersRoutes)
    .route('/', studentsRoutes)
    .route('/', feesRoutes)
    .route('/', attendanceRoutes)
    .route('/', examsRoutes)
    .route('/', noticesRoutes)
    .route('/', pushRoutes)
    .route('/', exportRoutes);

/** The web app imports this type for its end-to-end typed API client. */
export type ApiType = ReturnType<typeof buildApi>;
