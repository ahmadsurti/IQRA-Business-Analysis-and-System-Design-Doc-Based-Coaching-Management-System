# IQRA API

JSON over HTTPS, cookie session (`iqra_session`). Types for every response live in `packages/shared/src/types.ts`; request bodies are the Zod schemas in `packages/shared/src/schemas.ts`. All paths are under `/api`. Errors: `{ error: { code, message, fields? } }` (422 = validation, 401 = signed out, 403 = not allowed, 404 = missing **or not yours**).

Legend — **who**: `O` owner · `S` staff · `F` family (own child only). `perm` = permission from `packages/shared/src/permissions.ts`.

## Auth (done)
| | | |
|---|---|---|
| `POST /auth/login` | `{loginId,password}` → `{user}` | public; rate-limited; 5 failures lock 15 min |
| `POST /auth/logout` | → `{ok}` | |
| `GET /auth/me` | → `MeResponse` | any signed-in, even with temp password |
| `POST /auth/change-password` | `{currentPassword,newPassword}` → `{ok}` | revokes other sessions; clears `mustChangePassword` |

## Institute & academics — `settings:manage` to write
| | | who |
|---|---|---|
| `GET /institute/public` | → `{name, tagline}` | **public** (landing page) |
| `GET /institute` | → `InstituteInfo` | any signed-in |
| `PUT /institute` | `instituteSchema` → `InstituteInfo` | O (audited) |
| `GET /academic-years` | → `{items: AcademicYear[]}` newest first | any |
| `POST /academic-years` | `{startsOn,endsOn}` → `AcademicYear`; label derived (`2026-27`) | O |
| `POST /academic-years/:id/set-current` | → `AcademicYear`; exactly one current | O |
| `GET /batches?yearId&active` | → `{items: Batch[]}`; default = current year | O, S |
| `POST /batches` | `batchSchema` → `Batch` | O |
| `PATCH /batches/:id` | `batchUpdateSchema` → `Batch` | O |

## Users — `users:manage` (O)
| | | |
|---|---|---|
| `GET /users?role&q` | → `{items: UserListItem[]}` | |
| `POST /users/staff` | `{name,phone}` → `{user: UserListItem, credentials}`; login id = phone | |
| `PATCH /users/:id` | `{name?,active?,role?}` → `UserListItem` | cannot deactivate/demote yourself; **at least one active owner must always remain** |
| `POST /users/:id/reset-password` | → `{credentials}`; sets temp password, `mustChangePassword`, revokes all sessions | audited |

## Students
| | | who |
|---|---|---|
| `GET /students?q&batchId&status&limit&offset` | → `{items: StudentListItem[], total}`; `q` matches name / admissionNo / any phone; `outstanding` only for O | O, S (`students:read`) |
| `POST /students` | `studentCreateSchema` → `StudentCreated` (201). One transaction: allocate admission no (`nextSequence('admission')`), insert student, family user (login = admission no, temp password), `student_access`, enrollment in `batchId`, **fee plan + charges** via `setFeePlan` | O (`students:write`) |
| `GET /students/:id` | → `StudentDetail` (`loginId` only for O/S) | O, S, F(own) |
| `PATCH /students/:id` | `studentUpdateSchema` → `StudentDetail`; audited | O |
| `POST /students/:id/enrollments` | `{batchId}` → `StudentDetail` (add to another batch / re-activate) | O |
| `DELETE /students/:id/enrollments/:batchId` | → `StudentDetail` (status `withdrawn`, `leftOn` today) | O |
| `POST /students/:id/reset-password` | → `{credentials}` (family login) | O |
| `POST /students/import/preview` | `{rows}` (raw objects from CSV) → `ImportPreview`; validates each with `importRowSchema`, resolves `batch` by name (current year), flags duplicates (same name + same phone → warning) | O |
| `POST /students/import/commit` | `{rows}` → `ImportResult`; re-validates; **all-or-nothing** | O |
| `GET /students/import/template` | → `text/csv` header + 1 example row | O |

Import CSV columns: `name, batch, father_name, father_phone, mother_name, mother_phone, alt_phone, monthly_fee, joined_on, gender, school, dob, address` (the web app maps these to `importRowSchema`; `monthly_fee` is rupees, converted to paise client-side).

## Fees — all `fees:manage` (O) unless noted
**Model:** one charge per month (`fee_charges`) due on `feeDueDay`; payments are free-form money; allocation is oldest-charge-first, computed on read by `settle()` (see `modules/fees/ledger.ts`). Charges/payments are append-only: **void with a reason, never edit**. Receipt numbers: `formatReceiptNo(institute.receiptPrefix, nextSequence('receipt'))`.

| | | who |
|---|---|---|
| `GET /students/:id/fees` | → `FeeStatement` | O, F(own) |
| `PUT /students/:id/fee-plan` | `feePlanSchema` → `FeeStatement`. Creates/updates the plan; **voids unpaid-or-partial future charges from `effectiveFrom`** and re-issues them at the new amount; charges before `effectiveFrom` are untouched | O |
| `POST /students/:id/charges` | `chargeSchema` → `FeeStatement` (one-off: admission fee, books…) | O |
| `POST /charges/:id/void` | `voidSchema` → `FeeStatement` | O |
| `POST /payments` | `paymentSchema` → `PaymentCreated` (201). Single transaction: receipt no, **allocation snapshot** (`settle` before vs after), audit. `paidOn` ≤ today. Push to family: "Payment received ₹X · Receipt …" | O |
| `GET /payments?from&to&studentId&limit&offset` | → `{items: PaymentRecord[], total}` newest first | O |
| `GET /payments/:id` | → `PaymentRecord` | O, F(own) |
| `POST /payments/:id/void` | `voidSchema` → `PaymentRecord`; audited; cannot void twice | O |
| `GET /fees/dues?batchId&minMonths&q` | → `DuesResponse`, sorted by `outstanding` desc; only students with `outstanding > 0` | O |
| `GET /fees/dashboard` | → `FeeDashboard` | O |

`setFeePlan(tx, {studentId, academicYearId, monthlyFee, effectiveFrom, actorId})` is exported from `modules/fees/plan.ts` and is what student creation/import call. `lastPeriod` = the academic year's end month; `firstPeriod` = `effectiveFrom` for a new plan. Charge label = `periodLabel(period)` ("Oct 2026"), `dueOn = dueDateFor(period, institute.feeDueDay)`.

## Attendance
| | | who |
|---|---|---|
| `GET /attendance/roster?batchId&date&slot=1` | → `RosterResponse`: batch's active enrollments + existing marks; `editable` false when caller may not edit | O, S (`students:read`) |
| `PUT /attendance/session` | `attendanceSaveSchema` → `RosterResponse`. Upserts the session `(batch,date,slot)` and replaces its marks. **Rules:** date must not be in the future; staff may only edit `date == today (IST)` (else 403 `ATTENDANCE_LOCKED`); owner may edit any past date (audited `attendance.overridden`); every mark's student must be actively enrolled in the batch. Push to families of students marked `A`: "{name} was marked absent today" (only when date is today) | O, S (`attendance:mark`) |
| `GET /attendance/overview?date` | → `AttendanceOverview` (default today) | O, S |
| `GET /students/:id/attendance?month=YYYY-MM` | → `StudentAttendance`; `percent` = (P+L)/(P+A+L) ×100, excused excluded, null if no days | O, S, F(own) |

## Exams
| | | who |
|---|---|---|
| `GET /exams?batchId&status` | → `{items: ExamListItem[]}` newest first | O, S (`exams:manage`) |
| `POST /exams` | `examSchema` → `ExamDetail` (201), status `draft` | O, S |
| `GET /exams/:id` | → `ExamDetail` (roster × subjects) | O, S |
| `PATCH /exams/:id` | `{title?,heldOn?}` → `ExamDetail` | O, S |
| `PUT /exams/:id/marks` | `marksSaveSchema` → `ExamDetail`. Each mark ≤ subject `maxMarks`; student must be enrolled in the exam's batch; `absent` ⇒ marks null. Audited (`marks.updated`) with old→new when the exam is published. If published, push families of changed students "Marks updated" | O, S |
| `POST /exams/:id/publish` | → `ExamDetail`; requires ≥1 mark entered; sets `publishedAt`; push families of the batch: "Results published: {title}" | O, S |
| `DELETE /exams/:id` | draft only → `{ok}`; audited | O, S |
| `GET /exams/:id/results` | → `ExamResults` ranked (standard competition ranking on total, ties share rank; students with nothing entered/absent everywhere are unranked and last) | O, S |
| `GET /students/:id/results` | → `{items: StudentResult[]}` **published exams only**, newest first | O, S, F(own) |

## Notices
| | | who |
|---|---|---|
| `GET /notices` | → `{items: Notice[]}`; pinned first then newest. Family: audience `all` + batches the child is actively enrolled in, never expired/deleted. O/S: all non-deleted, `expired` flagged | any |
| `POST /notices` | `noticeSchema` → `Notice` (201); push to audience families (`audience=all` ⇒ all family users; `batch` ⇒ families of enrolled students) | O, S (`notices:manage`) |
| `DELETE /notices/:id` | soft delete → `{ok}` | O, S |

## Push
| | | |
|---|---|---|
| `GET /push/config` | → `{publicKey: string \| null}` | any signed-in |
| `POST /push/subscribe` | `pushSubscribeSchema` → `{ok}`; upsert by endpoint (moves to the current user) | any signed-in |
| `POST /push/unsubscribe` | `{endpoint}` → `{ok}` | any signed-in |

The notifier (`lib/notifier.ts`) sends Web Push with VAPID; dead subscriptions (404/410) are deleted. Without VAPID keys it is a no-op and `publicKey` is null.

## Export & audit — `export:run`, `audit:read` (O)
| | |
|---|---|
| `GET /export/students.csv` · `/export/payments.csv?from&to` · `/export/attendance.csv?from&to&batchId` | `text/csv` with `Content-Disposition: attachment`; UTF-8 BOM so Excel opens ₹ and names correctly; formula-injection safe (prefix cells starting with `= + - @` with `'`) |
| `GET /export/backup.db` | A fresh, consistent copy of the whole database (SQLite `VACUUM INTO`), `Content-Disposition: attachment; filename="iqra-backup-YYYY-MM-DD.db"`, `Cache-Control: no-store`; audited as `backup.downloaded`. The owner's off-site backup: download it monthly and keep it somewhere safe (it contains personal data). |
| `GET /audit?limit&before` | → `{items: AuditEntry[]}` newest first |

## System
`GET /healthz` · `GET /.well-known/assetlinks.json` (from `ANDROID_PACKAGE`/`ANDROID_SHA256`; 404 when unset) · everything else non-`/api` serves the built web app with SPA fallback and long-cache for hashed assets, `no-cache` for `index.html` and `sw.js`.
