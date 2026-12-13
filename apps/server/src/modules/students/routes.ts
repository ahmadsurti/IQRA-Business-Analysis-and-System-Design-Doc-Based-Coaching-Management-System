import { Hono } from 'hono';
import type { AppEnv } from '../../lib/context';

// Owned by the "students" module. Define full paths here (e.g. '/students/:id/fees') and chain
// handlers so the typed Hono client can infer them: new Hono<AppEnv>().get(...).post(...)
export const studentsRoutes = new Hono<AppEnv>();
