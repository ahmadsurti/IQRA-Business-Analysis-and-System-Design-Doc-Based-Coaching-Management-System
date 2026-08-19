# **IQRA** 

## **Coaching / Tuition Management System** 

#### _PROJECT → PRODUCTION ARCHITECTURE BLUEPRINT_ 

Requirements frozen after detailed discovery • Current-state verification: August 13, 2026 

This document converts the user-provided IQRA requirements into a production-minded, free-tier-first architecture for one real coaching institute. It intentionally challenges risky assumptions, keeps the system simple, and reserves complexity for places where it materially improves security, reliability, or user experience. 

Source baseline: the uploaded Project → Production Architecture Master Prompt and the subsequent requirement clarification dialogue. The master prompt defines the requested blueprint structure and explicitly requires current 2026 research for changeable service limits, pricing, policies, and deployment constraints. 

### **Executive Decision** 

The recommended architecture is a single Next.js + TypeScript PWA exported as static assets and deployed to Cloudflare Pages, with Supabase providing PostgreSQL, Authentication, Storage, Realtime, Edge Functions, and Cron. No Express/Django/FastAPI server is required. The application remains one web codebase that can be installed as a Windows PWA and later packaged for Android using a Trusted Web Activity/Bubblewrap-style wrapper. 

The architecture is intentionally a modular monolith: one frontend/application codebase, one managed Postgres backend, a small number of server-side functions for privileged operations, and no microservices, Kubernetes, Redis, Docker-inproduction, or separate API server unless a future requirement proves one necessary. 

The only significant unavoidable future operating cost is likely to be a paid Supabase tier once the institute needs production-grade backups/non-pausing and larger storage. For initial development and low-volume operation, the verified free tiers are sufficient, but Free should be treated as a constrained launch tier rather than an assumption of perpetual zero-cost production. 

### **1. Requirements Freeze** 

##### **1.1 Product boundary** 

IQRA is currently for one coaching institute only. Multi-tenant SaaS is explicitly out of scope. The architecture should avoid tenant abstractions that add no value today, while keeping major domain IDs and boundaries clean enough that a future migration is possible. 

|**Area**|**Final requirement**|
|---|---|
|Users|One GOD account, exactly one Admin, multiple Moderators, multiple<br>Teachers,manyStudents.<br>|
|Students<br>|One student profle/entity; accessed by the student and family<br>members usingthe same student credentials for MVP.|
|Staf login|Phone number +password.|
|Student login|Permanent student UID +password;student’s ownphone is optional.|
|PWA|Canonical application is a responsive PWA installable on Windows<br>and usable on Android/iPhone browsers;Androidpackage later.|
|Academicyear|Class records are separated byacademicyear; promotionspreserve|



IQRA Production Architecture Blueprint • 2026 

||historical enrollment.|
|---|---|
|Fees|Per-student total fee + immutable payment ledger; no online<br>payments;fee access onlyto Admin/GOD.<br>|
|WhatsApp|Manual sharing only: open WhatsApp with pre-flled text or prepared<br>attachment. No WhatsAppBusiness API automation.|
|Attendance|Class-level sessions, optionally subject-tagged, multiple sessions<br>per class/day,editable until 23:59:59 IST,then locked.|
|Exams|Single- or multi-subject exams, marks, totals, competition ranking,<br>published state,uploadedquestionpapers/resources.<br>|
|Notifcations|Push notifcations and in-app contextual alerts without a notifcation<br>inbox;7-daynotifcation retention.<br>|
|Ofline|Read cache plus safe queued ofline attendance work; sensitive<br>writes require connectivity;conficts reject for review.<br>|
||Fees, contact details, birthdate and administrative felds are|
|Privacy|protected. Student classmate views expose only deliberate<br>academic/public felds.<br>|
|Storage|Profle photos and diary media compressed/converted; generated<br>PDFsprimarily generated on demand.|
|Language|English only;timezone Asia/Kolkata;currencyINR.|
|Production|Real client production use, optimized for fastest path to a working<br>system.|



##### **1.2 Explicit architectural challenges to the original idea** 

- Permanent shared default password for every student is rejected as a production security boundary. Use a generated temporary password, display it during onboarding, force a change at first successful login, and never store/display the permanent password in plaintext. 

- The staff secret is only a bootstrap gate for staff onboarding. It is not an authorization mechanism. Actual role is stored server-side and enforced by RLS and privileged server-side operations. 

- UID generation must never depend on frontend “max + 1” logic. The database must atomically allocate roll numbers and enforce a unique UID constraint. 

- The student UID remains permanent for the lifetime of the profile. Academic promotion changes enrollment, class, batch, and academic year; it does not rewrite the student identity. 

- Academic records should not be deleted every two months. Generated artifacts can expire; canonical attendance, marks, fee transactions, and enrollment history should remain until the student is deliberately archived/deleted according to the retention policy. 

- Offline support should be selective. Making fees, role changes, password operations, and academic promotions fully offline would create unnecessary conflict complexity and security risk. 

- Vercel Hobby should not be the production recommendation for this commercial client application because Vercel’s current Hobby terms restrict it to personal/non-commercial use. 

### **2. Project Category** 

Primary category: full-stack PWA / SaaS-style coaching management application implemented as a modular monolith. Secondary categories are dashboard, automation, notification system, document generation system, offline-capable client, and role-based data system. 

This is not an ML, AI, data-engineering, e-commerce, payment-processing, or WhatsApp-API automation project. No AI/ML infrastructure is justified by the current requirements. 

### **3. Architecture Options Considered** 

|**Option**|**Verdict**|**Reason**|
|---|---|---|
|||Technically elegant, but current Hobby terms|
|Next.js + Supabase + Vercel|Rejected for production Hobby|are personal/non-commercial; commercial<br>use would require an appropriatepaidplan.|



IQRA Production Architecture Blueprint • 2026 

|Next.js + Supabase + Cloudfare Pages static<br>export|RECOMMENDED|Supabase becomes the application backend;<br>Cloudfare serves static assets globally;<br>avoids maintaining a Node server and avoids<br>Vercel Hobby commercial-use issue.<br>Cloudfare documents static Next.js export<br>to Pages.|
|---|---|---|
|Next.js + Express + Supabase + Render|Not recommended|Adds a server that mostly duplicates<br>Supabase capabilities; more deployment,<br>CORS, logging, scaling and security surface<br>for no current business beneft.|
|Next.js full server deployment + managed<br>backend|Possible, not necessary|Could be useful later for server-heavy<br>features, but current workfows ft a static<br>clientplus Supabase Edge Functions.|
|React/Vite + Supabase|Viable alternative|Very simple for a pure SPA, but Next.js<br>provides a strong structured application<br>framework and future expansion path while<br>still supportingstatic export.|



Final architectural choice: Next.js static export + Supabase + Cloudflare Pages. Cloudflare currently documents static Next.js deployment with `output`/static export to Pages; Cloudflare also recommends Workers for Next.js when server rendering is actually needed, but IQRA deliberately does not require Next.js server rendering. 

### **4. Complete Architecture Diagram** 

USER DEVICE 

- │ 

- ├── Windows installed PWA 

- ├── Android/iPhone browser or installed web app 

- └── Later: Android Trusted Web Activity wrapper 

- │ 

- 

NEXT.JS + TYPESCRIPT PWA (STATIC BUILD) 

│ 

- ├── UI / Routing / Forms / Client Validation 

- ├── PWA Service Worker ├── IndexedDB offline cache + attendance queue 

- ├── Supabase JS client 

- └── Web Push subscription 

│ ├──────────────► SUPABASE AUTH │ ├── Student: UID + password │ └── Staff: phone + password │ ├──────────────► SUPABASE POSTGRES │ ├── RLS │ ├── domain tables │ ├── immutable/audited ledgers │ └── pg_cron schedules │ ├──────────────► SUPABASE STORAGE │ ├── profile photos │ ├── diary media 

IQRA Production Architecture Blueprint • 2026 

│ ├── exam resources │ └── temporary/generated artifacts as needed │ ├──────────────► SUPABASE REALTIME │ └── relevant profile/academic changes 

│ 

└──────────────► SUPABASE EDGE FUNCTIONS 

├── atomic student onboarding/UID allocation ├── privileged role operations ├── promotion transaction ├── fee correction/reset operations ├── push notification sender ├── PDF/image generation orchestration where needed └── scheduled notification processor 

###### SUPABASE CRON 

│ └── periodic due-work processor → Edge Function → Web Push / database updates 

###### CLOUDFlARE PAGES 

└── static PWA hosting + CDN + HTTPS + custom domain 

The browser is deliberately trusted only for presentation and ordinary user-scoped operations permitted by RLS. Highimpact operations are routed through protected Edge Functions and/or database functions so a modified browser request cannot simply promote a user, change fees, or create an Admin. 

### **5. Final Recommended Technology Stack** 

|**Layer**|**Chosen technology**|**Why**|
|---|---|---|
|Frontend|Next.js + React + TypeScript|Strong component model, routing, form<br>ecosystem, TypeScript, and static export<br>support. No server renderingrequired.|
|Styling|Tailwind CSS + accessible component<br>primitives|Fast implementation, consistency,<br>responsive mobile-frst UI. Keep component<br>librarysmall.|
|Client data|TanStack Query|Server-state caching, invalidation and<br>controlled synchronization without Redux.|
|Ofline storage|IndexedDB via `idb` or equivalent small<br>wrapper|Stores cached data and the attendance<br>mutationqueue.|
|Backend|Supabase platform|Postgres + Auth + Storage + Realtime + Edge<br>Functions + Cron eliminate the need for<br>Express.|
|Database|Supabase PostgreSQL|Relational model is clearly superior for<br>students, enrollments, classes, subjects,<br>attendance, exams, payments and audit<br>trails.|
|Authentication|Supabase Auth|Password authentication supports phone-<br>based staf login and can support student<br>UID login by mapping UID to an internal auth<br>identityor controlled credential lookupfow.|
|Authorization|Postgres RLS + server-side role checks|Authorization must be enforced in the data<br>layer, not merely hidden in UI. Supabase<br>explicitly recommends RLS for exposed<br>tables.|
|Storage|Supabase Storage|Co-located with the database/backend;<br>suficient for the expected modest media|



IQRA Production Architecture Blueprint • 2026 

|||volume initially.|
|---|---|---|
|Realtime|Supabase Realtime|Direct database changes can update<br>multiple logged-in devices; Supabase<br>provides Postgres Changes and Broadcast.|
|Server-side functions|Supabase Edge Functions (TypeScript/Deno)|Privileged operations without deploying a<br>separate server. Free plan currently includes<br>500,000 invocations; free runtime max is<br>150s.|
|Scheduling|Supabase Cron|Postgres-native scheduler can invoke Edge<br>Functions; appropriate for daily/monthly<br>notifcation checks.<br>|
|Push notifcations|Native Web Push + VAPID + service worker|Avoids a third-party notifcation SaaS for<br>current scale. iOS/iPadOS Home Screen web<br>apps support Web Push from iOS/iPadOS<br>16.4 onward.|
|WhatsApp|`wa.me` / WhatsApp Web deep links +<br>generated text/PDF|Manual sending exactly as required; no Meta<br>Business API costs or templategovernance.|
|PDF generation|Browser/client or Edge Function using a<br>deterministic PDF library|Prefer deterministic template generation<br>over server-side HTML renderingcomplexity.|
|Image processing|Client-side preprocessing for profle/diary<br>uploads; convert to WebP before storage|Keeps originals out of Storage and avoids<br>relying on paid Supabase image<br>transformations, which are currently<br>unavailable on Free.|
|Hosting|Cloudfare Pages Free for static frontend<br>|Static asset requests are free/unlimited;<br>custom domains supported; Workers Free<br>limits are ample for ancillary functions if later<br>required.|
|CI/CD|GitHub Actions + Cloudfare Pages Git<br>integration<br>|Push/PR build checks and automatic<br>production deployment.|
|Monitoring|Supabase dashboard + Cloudfare<br>analytics/logs;optional Sentrylater<br>|Do not add multiple SaaS monitoring<br>products at MVP.|
|Analytics|Cloudfare Web Analytics, privacy-conscious<br>and optional|No product analytics vendor is required for<br>frst release.|
|API testing|Bruno or Postman/Insomnia locally|Use whichever is already comfortable; no<br>hosted API-testingsubscription required.|
|Testing|Vitest + React Testing Library + Playwright|Unit/component + browser end-to-end<br>coverage around the highest-risk workfows.|
|Documentation|Markdown in repository + architecture<br>document|Simple, version-controlled, easy to maintain.|



### **6. Core Domain Model** 

|**Entity**|**Purpose**|**Important notes**|
|---|---|---|
|auth users|Authentication identity|Supabase Auth owns password<br>hashes/tokens; application profle tables<br>hold business data.|
|people/staf profles|Staf identity|Role, phone, active/inactive state, display<br>name,audit actor snapshot.|
|student profles|Permanent student entity|Stable UUID primary key + unique human<br>UID.|
|guardians|Father, mother, up to two additional<br>guardians|Contact information; fee sharing buttons<br>onlyfor father/mother.|
|academicyears|2026–27,2027–28,etc.|One normalized recordper academicyear.|
|classes|1–12|Keep simple; no arbitrary class names in<br>MVP.|
|batches|Batch 1, Batch 2, etc.|Per academic year/class; manually<br>manageable.|
|enrollments|Student ↔ academic year ↔ class ↔ batch|This is the key historical model. Promotion<br>creates a new enrollment rather than<br>changinghistorical records.<br>|
|subjects|Subject catalog|Subjects can difer completelybyclass.|
|class subjects|Subjects available for a class/year|Supports teacher assignment.<br>|
|teacher assignments|Teacher ↔ class ↔ subject|Defnes teacher scope.|
|fees|Current fnancial plan per student|Total fee and current status; Admin/GOD<br>only.|



IQRA Production Architecture Blueprint • 2026 

|fee transactions|Immutable payment ledger|Installment number, amount, payment date,<br>receipt number,correction/reversal records.|
|---|---|---|
|attendance sessions|One class/date/subject/teacher<br>lecture/session|Optional start/end time; multiple per day<br>allowed.|
|attendance records|One student statusper session|Present,Absent,Late,Excused/Leave.|
|exams|Assessment defnition|Draft/published; can contain one or multiple<br>subjects.|
|exam components|Exam ↔ subject and total marks|Supports multi-subject exams.|
|exam marks|Student scoreper component|Rank calculated from marks;auditable edits.<br>|
|exam resources|Questionpapers/supportingcontent|Staf upload;students read/download.<br>|
|notices|Announcements|Audience flters:<br>everyone/class/role/class+role; default<br>expiry24h,custom optional.|
|diaryentries|Institute-wide memory/journal|Everyone can see;Admin/GOD CRUD.|
|media assets|Storage metadata|Bucket/path, MIME, size, checksum, owner,<br>created time.|
|change requests<br>|Field-level student profle change workfow|5 total requests/7 days; one active request<br>per feld.<br>|
|notifcations|Event deliveryrecord<br>|7-dayretention;no full notifcation inbox UX.<br>|
|push subscriptions|Device/browser notifcation endpoints|Manydevicesper student/staf account.|
|audit log|Security/business audit trail<br>|Actor, action, target, old/new values where<br>appropriate;never secrets.|
|system settings|Staf secret, templates,<br>retention/confguration|Admin/GOD scoped; sensitive values<br>protected.|
|generated artifacts|Optional generated PDF/image metadata|Use sparingly; canonical data remains<br>authoritative.|



### **7. Database Schema** 

The following is the recommended relational shape. Primary keys are internal UUIDs unless explicitly noted. Humanreadable UID is a separate immutable unique business identifier. 

##### **Identity & staff** 

profiles(id uuid pk, auth_user_id uuid unique, profile_type enum, display_name, active, created_at, updated_at) 

student_profiles(id uuid pk, profile_uuid unique, student_uid text unique not null, first_name, last_name, father_name, mother_name, birth_date, gender, student_phone nullable, photo_asset_id nullable, status enum active/inactive/deleted, created_at, updated_at) 

staff_profiles(id uuid pk, profile_id fk, phone unique not null, role enum god/admin/moderator/teacher, active, created_at, updated_at) 

guardians(id uuid pk, student_id fk, relationship enum father/mother/guardian, name, phone, emergency_contact bool, slot smallint, active, created_at, updated_at) 

academic_years(id uuid pk, label text unique, start_date date, end_date date, is_current bool) 

classes(id smallint pk, name text unique) 

batches(id uuid pk, academic_year_id fk, class_id fk, batch_number int, label, promotion_badge_until timestamptz nullable, unique(academic_year_id,class_id,batch_number)) 

enrollments(id uuid pk, student_id fk, academic_year_id fk, class_id fk, batch_id fk, roll_number int, enrolled_at, status enum active/completed/withdrawn, unique(academic_year_id,class_id,roll_number), unique(student_id,academic_year_id)) 

IQRA Production Architecture Blueprint • 2026 

##### **Academics** 

subjects(id uuid pk, name, active) 

class_subjects(id uuid pk, academic_year_id fk, class_id fk, subject_id fk, unique(academic_year_id,class_id,subject_id)) 

teacher_assignments(id uuid pk, teacher_id fk, academic_year_id fk, class_id fk, subject_id fk, active) 

exams(id uuid pk, academic_year_id fk, class_id fk, title, exam_date, status draft/published, created_by, published_at) 

exam_components(id uuid pk, exam_id fk, subject_id fk, total_marks numeric, order_index) 

exam_marks(id uuid pk, exam_component_id fk, student_id fk, marks numeric, entered_by, updated_by, unique(exam_component_id,student_id)) 

exam_resources(id uuid pk, exam_id fk, storage_path, filename, mime_type, uploaded_by, created_at) 

ranks_view or computed_rankings(...) 

##### **Attendance** 

attendance_sessions(id uuid pk, academic_year_id fk, class_id fk, subject_id fk nullable, teacher_id fk, session_date date, start_time time nullable, end_time time nullable, status open/locked, created_at, locked_at) 

attendance_records(id uuid pk, session_id fk, student_id fk, status enum present/absent/late/excused, updated_at, unique(session_id,student_id)) 

##### **Finance** 

fee_plans(id uuid pk, student_id fk unique, total_fee numeric(12,2), active, updated_by, updated_at) 

fee_transactions(id uuid pk, student_id fk, installment_number int, amount numeric(12,2), paid_on date, receipt_number text unique, transaction_type payment/correction/reversal, correction_of uuid nullable, note nullable, created_by, created_at, immutable) 

fee_summary_view(student_id,total_fee,total_paid,remaining_fee) 

##### **Governance** 

profile_change_requests(id uuid pk, student_id fk, field_name, old_value_snapshot, requested_value, note, status pending/approved/rejected/cancelled, requested_at, reviewed_by, reviewed_at, unique active request per student+field) 

audit_logs(id uuid pk, actor_id nullable, actor_role_snapshot, action, target_type, target_id, old_value_jsonb nullable, new_value_jsonb nullable, metadata_jsonb, created_at) 

system_settings(key pk, value_jsonb/secret storage reference, updated_by, updated_at) 

notifications(id uuid pk, recipient_profile_id fk, event_type, title, body, target_path, created_at, expires_at, delivered_push bool) 

push_subscriptions(id uuid pk, profile_id fk, endpoint unique, p256dh, auth, user_agent, active, created_at, last_seen_at) 

notice_entries(id uuid pk, title, body/rich_content, created_by, created_at, expires_at, audience_type, audience_filter_jsonb, media) 

diary_entries(id uuid pk, entry_date, title, body, created_by, created_at, updated_at, deleted_at) 

media_assets(id uuid pk, bucket, path, mime_type, size_bytes, checksum, owner_profile_id, created_at, deleted_at) 

IQRA Production Architecture Blueprint • 2026 

##### **7.1 Critical constraints and indexes** 

- UNIQUE student_uid: absolute collision prevention at the database level. 

- UNIQUE (academic_year_id, class_id, roll_number): prevents duplicate roll allocation inside a class/year. 

- UNIQUE (student_id, academic_year_id): one current/historical enrollment record per student per academic year. 

- UNIQUE (academic_year_id, class_id, batch_number): batch numbering is deterministic. 

- UNIQUE (session_id, student_id): one status per student per attendance session. 

- UNIQUE (exam_component_id, student_id): one score per student/component. 

- UNIQUE receipt_number: receipt IDs can never collide. 

- Indexes on student_uid, staff phone, enrollment class/year/batch, attendance session date/class, exam date/class, fee transactions student/date, and notification recipient/expiry. 

- Use CHECK constraints for marks >= 0 and <= total marks, money >= 0, valid class 1–12, valid roll > 0, and valid status enums. 

- Use UTC timestamptz for system timestamps and Asia/Kolkata for business-date/time interpretation. 

##### **7.2 UID generation algorithm** 

UID generation is an atomic database operation, never a frontend calculation. The intended format is class + original academic-year digits + roll number with no artificial two-digit roll ceiling. Therefore 01–99 remain two digits for readability, while 100+ naturally expands to three or more digits. 

Example: 

Class 6 + academic year 2026-27 + roll 01 

- => 06 202627 01 

- => 0620262701 

Class 6 + academic year 2026-27 + roll 100 

- => 06 202627 100 

- => 06202627100 

Recommended transaction flow: lock the relevant class/year allocation row; obtain the next roll number; insert enrollment with the roll; construct the UID from the immutable class/year/roll values; insert the student with the UID; rely on the UNIQUE constraint as the final safety net; commit. If any uniqueness/conflict check fails, the whole transaction rolls back and retries with a new allocation. 

At 50–60 simultaneous onboarding submissions, this avoids the classic “two clients both read roll 49 and both create roll 50” race condition. 

### **8. Authentication & Authorization** 

##### **8.1 Student authentication** 

Students authenticate with permanent UID + password. The UID is not the PostgreSQL primary key; it is a unique login/business identifier associated with the student profile. A controlled server-side lookup can map the supplied UID to the Auth identity without exposing a directory of other students. 

The student receives a generated temporary password at onboarding. They may view it immediately. The first successful login forces a permanent password change. After the permanent password exists, the application never shows the stored password. A password reset generates a new temporary password and invalidates sessions. 

##### **8.2 Staff authentication** 

Staff authenticate using phone number + password. The staff phone must be unique. Student phone numbers have no authentication role and may be null. 

IQRA Production Architecture Blueprint • 2026 

Supabase Auth supports password authentication using a phone number as an identifier. Supabase also warns that phone-number identifiers can be risky because numbers may be recycled; in IQRA, staff accounts are manually provisioned by staff and do not rely on SMS verification. The trade-off should be documented and monitored. 

##### **8.3 Role model** 

|**Role**|**Primary permissions**|
|---|---|
|GOD|All operations and system recovery. Cannot be deleted by normal<br>application fows.|
|ADMIN|<br>All ordinary institute operations except GOD-only operations. Exactly<br>one Admin at a time. Cannot self-delete.|
|MODERATOR|Student/class/attendance/exam/notice/diary operations as<br>permitted,but absolutelyno fee visibilityor fee operations.|
|TEACHER|Only assigned classes/subjects. Can conduct attendance and<br>exams, upload exam content and produce resources. No student<br>CRUD. No fees.|
|STUDENT|Own profle, permitted class academic information, marks,<br>attendance,exams/resources,notices and diary. No CRUD.|



Role checks exist in three layers: UI availability, Edge Function/server checks for privileged operations, and PostgreSQL RLS. Hiding a button is never the security mechanism. Supabase explicitly states that RLS should be enabled on exposed tables and that authorization claims should not be placed in user-editable metadata. 

##### **8.4 Staff onboarding secret** 

The shared staff secret proves that a person may attempt staff onboarding. It does not grant a role and does not determine permissions. The secret is stored/configured as a privileged system setting and can be changed only by Admin/GOD. Changing it does not modify existing staff sessions. Future staff onboarding attempts use the new value. 

Public onboarding should present “New Student” prominently and a separate “Staff Onboarding” path. This is less confusing for children/parents and avoids exposing staff registration as an ordinary student option. 

##### **8.5 Sessions** 

Supabase Auth defaults to long-lived sessions until sign-out or security-sensitive actions such as password change; users can have multiple sessions across devices. That matches IQRA’s requirement for father, mother and student devices sharing the same student profile. Password changes should terminate existing sessions, as required by your business rule. 

### **9. RLS Security Model** 

RLS is a hard requirement. The database must protect fee rows, private contact details, change requests and rolesensitive records even if a user manually crafts API requests. Supabase describes RLS policies as database-level authorization rules and specifically warns that service-role keys bypass RLS and must never be exposed to customers. 

Use small security helper functions such as `is_god()`, `is_admin()`, `is_moderator()`, `is_teacher_for_class(class_id)`, and `can_view_student(student_id)` rather than duplicating long role expressions everywhere. Keep those helpers indexed and inexpensive. 

|**Data**|**Student**|**Teacher**|**Moderator**|**Admin**|**GOD**|
|---|---|---|---|---|---|
|Private student<br>profle|own only|assigned class read,<br>limited felds|all non-fee student<br>felds|all|all|
|Fees|own read-only|no|NO|CRUD|CRUD|
|Fee transactions|own summary/read<br>as designed|NO|NO|CRUD/correction|CRUD/correction|
|Attendance|own + permitted<br>classmate academic<br>view|assigned classes|all classes|all|all|
|Exam marks|own + permitted<br>class rankingview|assigned<br>classes/subjects|all|all|all|



IQRA Production Architecture Blueprint • 2026 

|Exam resources|view relevant|CRUD relevant|CRUD|CRUD|CRUD|
|---|---|---|---|---|---|
|Change requests|create/cancel own|no fee review|review non-fee|review all|review all|
|Staf roles|no|no|no|promote/demote<br>allowed scope|all|
|Audit logs|no|limited/no|limited/no|review|full|
|System<br>secret/settings|no|no|no/limited|allowed operational<br>settings|all|



### **10. Core Workflows** 

##### **10.1 Student onboarding** 

1. Select New Student. 

2. Capture profile details and guardian contacts. Student phone is optional; father/mother contacts are mandatory. 

3. Capture/process profile photo on-device, resize/crop and encode to WebP before upload. 

4. Submit to a protected onboarding operation. 

5. Server allocates roll atomically for the current academic year/class. 

6. Server creates permanent student UID and Auth identity. 

7. Server creates first academic enrollment. 

8. Server generates a random temporary password. 

9. Onboarding result page displays UID and current temporary password once. 

10. User logs in using UID + temporary password. 

11. App forces permanent password creation. 

12. Welcome push/onboarding guidance becomes available. 

##### **10.2 Staff onboarding** 

13. Open Staff Onboarding. 

14. Enter shared staff secret. 

15. If valid, show staff registration fields. 

16. Create phone + password Auth identity. 

17. Create staff profile with the requested initial role subject to system rules. 

18. Role is stored server-side and enforced by RLS/server checks. 

19. Admin/GOD can later promote/demote according to the locked hierarchy. 

##### **10.3 Profile change request** 

Student chooses one field → current value is shown → student enters requested value and optional note → server checks 5 requests/7-day quota → checks one active request for this field → stores snapshot and requested value → reviewer sees old + new → approves/rejects → canonical value changes only on approval → event is audited and notification delivered. 

Approved, rejected, and cancelled requests all count toward the seven-day quota; cancelling returns the quota slot because no active request remains. A field can be requested again after a prior request is resolved. 

##### **10.4 Password change rules** 

Initial temporary password: no quota; forced first-login change. User-requested permanent password changes: maximum 2 per rolling 30 days. A ₹100 warning is displayed after the user has moved from temporary to permanent credentials and requests additional password change/reset. The fine is not recorded as a fee/accounting transaction. 

##### **10.5 Fee workflow** 

Admin/GOD sets a total fee per student. Payment transactions are entered manually. Each transaction receives an automatic installment number and immutable receipt number. Current summary is calculated as total fee, total paid and 

IQRA Production Architecture Blueprint • 2026 

remaining amount. If the fee plan is not yet set, every authorized student/family view shows N/A or a clear pending message instead of breaking. 

Fee WhatsApp controls are specifically Father and Mother. Other guardians can be emergency contacts but are not fee recipients. The system prepares a message and/or PDF, then opens WhatsApp; staff completes sending manually. 

##### **10.6 Attendance workflow** 

Teacher/Moderator/Admin opens the class, chooses the subject being taught, starts a session, and marks Present/Absent/Late/Excused. Start/end times are optional. Multiple sessions can exist on one class/date. The session can be saved partially and edited until 23:59:59 IST. At the end of the India calendar day, the session locks. 

A final PDF can contain every student in the class, their status, session details and counts. A compact text message can list absentees. A later correction updates the same underlying session and allows a new PDF to be generated. 

##### **10.7 Exam workflow** 

Exam can be draft or published. It can have one or multiple subject components. Teachers with relevant class/subject access can create exams; the UI should explicitly warn that publishing makes the exam and its related data visible to authorized faculty/students. Total marks are defined per subject component. Marks are editable, audited, and competition-rankable. Students view published marks and permitted class ranking information. 

##### **10.8 Promotion workflow** 

Promotion is an atomic batch operation. Example: 2026–27 Class 10 → 2027–28 Class 11. Historical Class 10 enrollment remains intact. New Class 11 enrollment is created. If an existing Class 11 group already exists, the promoted students receive the next appropriate batch number and one-week promotion badge. When later promoted, that cohort becomes the default/new batch for the next class according to the Admin-confirmed batch assignment. 

### **11. WhatsApp Architecture** 

IQRA intentionally does not implement the WhatsApp Business Platform/API. This avoids Meta business verification, template governance, API cost and delivery-status complexity. Instead, IQRA prepares content and opens a WhatsApp deep link where practical. 

Example text flow: Admin taps: Send to Father 

↓ 

IQRA generates fee text 

↓ 

https://wa.me/<encoded-phone>?text=<encoded-message> 

↓ 

WhatsApp mobile app / WhatsApp Web 

↓ 

User reviews/edits and presses Send 

PDF flow: IQRA generates/downloads PDF 

↓ 

User taps share/send attachment 

↓ 

WhatsApp share target selected manually 

IQRA Production Architecture Blueprint • 2026 

For group attendance/test posting, use “Open WhatsApp” rather than pretending the system can target a group automatically. The app should provide the generated text/PDF and let the sender choose the destination inside WhatsApp. 

### **12. PWA and Android Strategy** 

The PWA is the canonical product. The Android app is a packaging layer, not a second application. Trusted Web Activity is specifically intended to launch web-app/PWA content from an Android application, and Bubblewrap is an associated build tool. 

Recommended sequence: launch PWA → verify installability and push notifications → generate Android AAB/APK wrapper → test notification/session/file-share behavior → only then consider Play Store distribution. 

Windows: users install the PWA through a supported Chromium-based browser such as Edge/Chrome. iPhone users can add it to the Home Screen; Web Push is supported by Home Screen web apps from iOS/iPadOS 16.4 onward. 

### **13. Offline & Synchronization Strategy** 

IQRA is not a fully offline database. It is an online-first application with offline resilience. 

|**Capability**<br>|**Ofline behavior**|
|---|---|
|Previouslyloadedprofle/academic data|Available from IndexedDB cache wherepractical.|
|Navigation/appshell|Cached byservice worker.|
|Attendance draft|Allowed; queued locallyuntil network returns.<br>|
|Attendance sync|Server validates;if confict detected,reject-and-review.|
|Fees|Requires connectivity.|
|Role changes|Requires connectivity.|
|Password changes/resets|Requires connectivity.|
|Studentpromotion|Requires connectivityandprotected transaction.|
|Exampublishing|Requires connectivity.|
|Notice/diarycreation|Requires connectivity.|
|Realtime update<br>|Primarylive mechanism when connected.|
|Appreopened after oflineperiod|Refresh/synchronize with server beforepresentingcurrent state.|



For realtime, Supabase currently supports Postgres Changes, while its documentation recommends Broadcast for largerscale authorization/throughput patterns. IQRA’s small user count can start with filtered Postgres Changes, using Broadcast later if required. 

### **14. Notifications** 

Use browser-native Web Push rather than a third-party push vendor. Each device registers a PushSubscription. The subscription is associated with the authenticated profile and stored in `push_subscriptions`. A notification event is generated for relevant users only. 

Examples: onboarding welcome, fee plan assigned, notice published, diary entry published, exam published, exam content uploaded, marks published/updated, attendance resource available, upcoming exam reminder, review request decision. 

Notifications have a target route, expiry and event type. The application does not build a separate notification inbox. Tapping the push opens the relevant IQRA screen. Retain notification records for approximately seven days for diagnostics/auditability, then purge them. 

Scheduling uses one or a few Supabase Cron jobs that invoke an Edge Function. Supabase Cron supports SQL, database functions and HTTP/Edge Function invocations and records job run history. 

IQRA Production Architecture Blueprint • 2026 

### **15. Time & Date Handling** 

Store timestamps as `timestamptz` in UTC. Store business dates such as exam date, attendance date, payment date and diary date as date values. Treat Asia/Kolkata as the application’s canonical business timezone. User display preference controls whether the UI shows 24-hour time or 12-hour AM/PM time. 

For 12-hour mode, time pickers show AM/PM. For 24-hour mode, they show 00:00–23:59. The preference affects presentation/input, not database semantics. 

### **16. File & Media Storage** 

Profile photo pipeline: capture/select → client-side crop → resize to a defined maximum dimension → encode WebP → upload only the processed WebP → discard the original from IQRA storage. This directly satisfies the “do not fill the database with hundreds of images” goal. Supabase Storage supports image transformations and WebP delivery, but the transformation service is currently a paid-plan feature; IQRA should therefore do the preprocessing client-side for the Free tier. 

|**Bucket**|**Access**|**Retention**<br>|
|---|---|---|
|profle-photos|Private or controlled authenticated access|While student profle exists; replace in place<br>if changed.|
|diary-media|Authenticated read,institute-wide|While diaryentryexists.|
|exam-resources|Authenticated read by relevant<br>class/academic scope|While exam/resource is retained.|
|generated-artifacts|Prefer temporary/private|Generate on demand; delete old temporary<br>artifacts.|
|exports/backups|Private admin-only|Controlled manual backupretention.|



Do not store generated PDFs as the system of record. Reconstruct them from canonical database state whenever practical. This makes correction/regeneration possible and prevents storage bloat. 

### **17. PDF & Export Architecture** 

Use predefined templates rather than a Canva-like editor. Templates should support variable data, logo/branding, student photo placeholder, headings and rankings. The output formats are PDF for academic/fee documents and PNG/JPG for social-post templates. 

|**Output**|**Use**|
|---|---|
|Fee statement/receipt|Father/Mother sharing,internal reference.|
|Attendance PDF|Full class session roster + statuses + counts.|
|Performance till now|Selected/current exam or cumulativeperformance snapshot.<br>|
|Exam marks PDF|Exam-specifc result layout with marks/ranks.<br>|
|Exampaper/resource PDF|Uploaded original fle,not regenerated unless necessary.<br>|
|Social result image|Predefned template with selected topstudents andphotos.|



### **18. API / Server-Side Function Architecture** 

A traditional REST backend is not necessary. The application uses Supabase client APIs for ordinary RLS-authorized reads/writes and a small set of Edge Functions for privileged operations. This is effectively a backend, but it is managed rather than a permanently running Express process. 

|**Function**|**Purpose**|
|---|---|
|student-onboard|Validate onboarding, allocate roll/UID, create student identity and<br>enrollment atomically.|



IQRA Production Architecture Blueprint • 2026 

|staf-onboard|Validate staf secret,create staf auth identityand role record.|
|---|---|
|role-management|Admin/GOD role transitions,includingsingle-Admin invariant.|
|admin-replacement|GOD-only Admin deletion request/approval transition while<br>preservingthe single-Admin invariant.|
|password-reset|Generate temporary password and invalidate sessions for authorized<br>reset.|
|promotion|Atomic whole-class academicpromotion/batch creation.|
|fee-correction|Immutablepayment correction/reversal operation.|
|generate-document|Generate signed/private PDFs/images where browser generation is<br>insuficient.|
|send-push<br>|Web Push deliveryto active subscriptions.<br>|
|notifcation-scheduler|Process due notifcations/reminders.<br>|
|cleanup|Purge expired notifcations, temporary artifacts and other explicitly<br>disposable data.|



Each function should be idempotent where practical. Use request IDs/idempotency keys for operations that could be retried because of network failure. 

### **19. Frontend Architecture** 

|**Concern**|**Decision**|
|---|---|
|Routing|Next.js AppRouter,static-compatible routes.|
|State|TanStackQueryfor server state;local React state for UI. No Redux.|
|Forms|React Hook Form + schema validation.|
|Validation|Shared Zod schemas for client-friendly validation; server validates<br>again.|
|Auth state|Supabase Auth listener +protected route/layout logic.<br>|
|Design|Mobile-frst; large touch targets; explicit labels; never require users to<br>infer navigation.|
|Accessibility|Keyboard access where relevant, semantic labels, visible error<br>states,contrast,reduced-motion consideration.|
|Loading|Skeletons or explicit loadingstates;never blank screens.<br>|
|Errors|Human language frst; technical detail available to staf only when<br>useful.|
|SEO<br>|Low priority; authenticated application does not need public SEO<br>beyond a simple landing/login shell.|
|Ofline|Service worker + IndexedDB for shell/cache/safequeued work.|
|Realtime|Subscribe onlyto data relevant to current authenticated scope.|



### **20. UX Rules** 

- Every important action has a clear label and an explicit consequence. 

- Never show a blank fee field; show N/A / Fee pending. 

- Never require users to understand database terminology. 

- Use “Father”, “Mother”, “Guardian 1”, “Guardian 2” rather than cryptic field names. 

- Use confirmation dialogs for destructive actions and bulk promotion. 

- For teachers, show only assigned classes/subjects by default. 

- For students, make private fields visually obvious as private/locked. 

- Use progressive disclosure: simple default screen, advanced controls behind explicit actions. 

- No “guess the icon” navigation for core workflows; icons have labels or tooltips. 

- On mobile, the bottom navigation should prioritize Home, Academics, Attendance/Results, Notices, Profile according to role. 

IQRA Production Architecture Blueprint • 2026 

### **21. Folder Structure** 

iqra/ 

├── app/                         # Next.js routes and layouts │├── (auth)/ │├── (student)/ │├── (staff)/ 

- │├── admin/ │├── moderator/ 

│├── teacher/ │└── god/ ├── components/ │├── ui/ │├── forms/ │├── tables/ │├── documents/ │└── pwa/ ├── features/ │├── students/ │├── academics/ │├── attendance/ │├── exams/ │├── fees/ │├── notices/ │├── diary/ │├── notifications/ │└── governance/ ├── lib/ │├── supabase/ │├── auth/ │├── permissions/ │├── validation/ │├── offline/ │├── pdf/ │├── whatsapp/ │└── time/ ├── public/ │├── icons/ │├── manifest.webmanifest │└── sw.js ├── supabase/ │├── migrations/ │├── functions/ 

- │├── seed.sql │└── config.toml ├── tests/ 

- │├── unit/ 

IQRA Production Architecture Blueprint • 2026 

│├── integration/ │└── e2e/ ├── scripts/ 

│├── db/ 

│├── exports/ 

│└── maintenance/ ├── docs/ │├── architecture/ 

│├── security/ │└── operations/ ├── .github/workflows/ ├── .env.example ├── next.config.ts 

├── package.json └── README.md 

### **22. Environment Variables** 

|**Variable**|**Location**|**Public?**|
|---|---|---|
|NEXT_PUBLIC_SUPABASE_URL|client + build environment|Yes|
|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KE<br>Y|client + build environment|Yes; publishable key only|
|SUPABASE_SERVICE_ROLE_KEY|Edge Functions/secure CI only|NO|
|SUPABASE_DB_URL / protected DB<br>connection|server/secure CI only if needed|NO|
|VAPID_PUBLIC_KEY|client|Yes|
|VAPID_PRIVATE_KEY|Edge Function secret<br>|NO|
|VAPID_SUBJECT|Edge Function secret/confg|Not sensitive byitself;server-sidepreferred|
|STAFF_ONBOARDING_SECRET|<br>Edge Function/secret store|NO|
|CRON_SHARED_SECRET if needed|server secret|NO|
|CLOUDFLARE_ACCOUNT_ID|GitHub Actions only|No reason to expose|
|CLOUDFLARE_API_TOKEN|GitHub Actions secret|NO|



Never place the service-role key, database password, VAPID private key, staff secret, or Cloudflare deploy token into browser bundles or committed source. 

### **23. GitHub & CI/CD** 

Use one repository for the application. Main is production. Feature branches are short-lived. Pull requests are optional for solo work but useful for risky changes. Every PR should run type-check, lint, unit tests and production build. GitHub Actions then deploys the main branch to Cloudflare Pages or relies on Cloudflare Git integration for the final deployment. 

Preferred initial Git sequence: git init git add . git commit -m "Initial commit" git remote add origin <REPO_URL> git branch -M main git push -u origin main 

Never commit `.env.local`, service-role credentials, temporary passwords, VAPID private keys or production database credentials. 

IQRA Production Architecture Blueprint • 2026 

### **24. Cron & Scheduled Jobs** 

Use a small number of recurring jobs instead of many individual schedules. 

|**Job**|**Frequency**<br>|**Purpose**|
|---|---|---|
|notifcation-tick|Every 1–5 minutes depending on fnal push<br>design|Find due date/time events and<br>enqueue/sendpush notifcations.|
|monthly-fee-reminder|Daily check during frst two days of month|Notify Admin that fee statements should be<br>sent; do not automatically include amounts<br>ingroupnotifcations.|
|temporary-cleanup|Daily|Delete expired temporary<br>artifacts/notifcation records according to<br>policy.|
|backup-export|Manual or scheduled external job|Export database using Supabase CLI and<br>store an of-site encrypted copy.|



Supabase Cron can invoke Edge Functions, so a separate cron vendor is unnecessary. 

### **25. Monitoring & Observability** 

At launch, keep monitoring simple. Use Supabase dashboard health/usage, Cloudflare deployment status/analytics, and structured application logs. Add Sentry only if the production application demonstrates a real debugging need. 

Monitor: failed logins, password reset failures, onboarding failures, UID allocation errors, promotion failures, RLS denials that indicate bugs, Edge Function errors, database size, Storage size, Realtime connections, function invocations, notification failure rate, and Cloudflare deployment failures. 

Free Supabase currently provides only one day of API/database log retention and no platform audit logs; do not mistake dashboard visibility for a full historical observability system. 

### **26. Backup & Recovery** 

Supabase Free does not include automatic backups; Supabase explicitly recommends regular CLI database exports for Free projects. Paid Pro includes daily backups stored for seven days. 

For the initial Free launch, create a scheduled/manual encrypted database dump outside Supabase. Store the dump in a secure location that is not the same live database. Keep at least a recent backup and a known-good pre-release backup. 

The backup strategy should cover: schema/migrations, database rows, storage metadata, important media exports, configuration values (except secrets), and deployment source. Actual secrets should be regenerated/managed separately rather than placed in a plaintext backup. 

### **27. Security Checklist** 

- RLS enabled on every exposed application table. 

- No service-role key in frontend. 

- No database password in frontend. 

- No staff secret in frontend source or logs. 

- No stored plaintext passwords. 

- Use server-side validation for all privileged operations. 

- Use database constraints as final correctness enforcement. 

- Rate-limit staff secret attempts and authentication endpoints through appropriate platform controls. 

- Validate every file type, size and content category before storage. 

IQRA Production Architecture Blueprint • 2026 

- Never trust MIME type supplied by a browser without validation. 

- Use signed/private file access for sensitive storage where necessary. 

- Audit role changes, fee changes, payment corrections, marks changes, attendance edits, password resets, deletion, promotion, and security-sensitive events. 

- Never audit plaintext passwords or secrets. 

- Protect against XSS with framework escaping and safe rich-text handling. 

- Validate all user-controlled text rendered into documents. 

- Use HTTPS only. 

- Keep dependencies patched and run dependency vulnerability checks. 

- Back up production data independently of the primary database. 

- Use explicit confirmation for destructive and bulk actions. 

- Use least privilege for teachers and moderators. 

- Keep the public profile surface intentionally small. 

### **28. Deployment Architecture** 

LOCAL DEVELOPMENT 

↓ 

GitHub repository 

- ↓ 

GitHub Actions: lint + typecheck + unit + build 

- ↓ 

Cloudflare Pages deployment 

- ↓ 

Static PWA served globally over HTTPS 

- ↓ 

Supabase Auth / Postgres / Storage / Realtime / Edge Functions 

- ↓ 

Live IQRA application 

Separate production secrets live in provider secret stores; source code contains only safe configuration placeholders. Cloudflare Pages supports Git-based deployment and static Next.js export. Static asset requests on Pages are free and unlimited according to the current Pages Functions pricing documentation; Pages Functions, if later added, count against Workers Free request quotas. 

Custom domains can be attached through Cloudflare Pages. For apex domains, the domain is managed as a Cloudflare zone; subdomains can use CNAME configuration. 

### **29. Current 2026 Free-Tier Assessment** 

|**Service**|**Status**|**Why**|
|---|---|---|
|Supabase Free|Free but limited<br>🟡|Very usable for initial IQRA scale, but pauses<br>after 7 days of inactivity, lacks automatic<br>backups, has 500 MB DB/1 GB Storage/5 GB<br>egress and 200peak Realtime connections.|
|Cloudfare Pages/Workers Free|Genuinely useful<br>🟢|Static assets are free/unlimited on Pages;<br>Workers Free currently allows 100,000<br>requests/dayand 5 Cron Triggers/account.<br>|
|Native Web Push|Genuinely useful<br>🟢|No mandatory per-notifcation SaaS cost;<br>uses browser/platformpush infrastructure.|
|WhatsApp deep links|Genuinely useful<br>🟢|No API account or message fees; manual<br>sendingexactlymatches requirements.|



IQRA Production Architecture Blueprint • 2026 

|GitHub Actions|Genuinely useful<br>🟢|Good ft for CI and deployment checks at this<br>project scale.|
|---|---|---|
|Vercel Hobby|🔴 Bad ft for client production|Current terms limit Hobby use to<br>personal/non-commercial use.|
|Supabase image transformations on Free|🔴 Bad ft|Current docs say Storage Image<br>Transformations are Pro and above;<br>preprocess images client-side instead.|



### **30. Production Cost Model** 

|**Scenario**|**Expected cost**|**Explanation**<br>|
|---|---|---|
|$0 development|$0/month|Cloudfare static hosting + Supabase Free +<br>GitHub + nativepush + manual WhatsApp.|
|$0 low-volume client launch|$0/month technically possible|Only if Supabase Free operational<br>constraints are acceptable and the project<br>remains within quotas; backups become a<br>manual responsibility and inactivity pausing<br>remains a risk.|
|$5/month scenario|$5+ depending provider choices|Potential lightweight paid infrastructure<br>outside the core stack; no specifc $5 service<br>is required for MVP.|
|$10/month scenario|Typically still below this excluding domain|May cover a small operational add-on; not<br>the recommended Supabaseproduction tier.|
|Recommended reliable production upgrade|Supabase Pro from $25/month|Removes project pausing, includes 100 GB<br>storage and daily backups stored 7 days,<br>plus higher quotas. This is the frst<br>meaningfulproduction upgrade.|
|Domain|External annual cost|Client-branded domain is optional initially,<br>expected later. Cloudfare Pages supports<br>custom domains.|



The most likely cost driver is not user count. It is operational reliability: backups, non-pausing production availability, storage growth, and any later increase in egress or external services. 

### **31. Things That Will Absolutely Bite Me Later** 

|**Risk**|**What happens**|**Prevention**|
|---|---|---|
|UID race condition|Two simultaneous onboardings get same<br>roll/UID|Atomic DB allocation + UNIQUE constraints.|
|Frontend-only RBAC|Moderator manipulates requests and reads<br>fees|RLS + Edge Function authorization + least<br>privilege.<br>|
|Shared passwords|Many accounts vulnerable to guessed<br>default|Random temporary password + forced frst-<br>login change.<br>|
|Vercel Hobbycommercial use|Deployment violates currentplan terms|Cloudfare Pages orpaid Vercelplan.|
|Supabase Free pausing|App may be unavailable after inactivity|Monitor usage; move to Pro for production<br>reliability.<br>|
|No backups on Free|Database failure can cause data loss|Regular `supabase db dump` of-site<br>exports.|
|Storing PDFs forever|Storage quietly flls up|Generate dynamically; store only canonical<br>records and critical source fles.|
|Changing UID on promotion|Historical identifers break|UID permanent; enrollment/year/class are<br>separate.<br>|
|Usingstudentphone as login|Class 1 students lackphones|Student UID login; phone felds independent.|
|Ofline conficts|Old attendance overwrites a newer record|Queued writes carry version/session<br>timestamp;reject confict and ask review.|
|Session privacy leak|Students retrieve another student’s private<br>data|RLS and narrow views; never expose broad<br>tables withoutpolicies.|
|Realtime over-subscription|Every device listens to everything|Subscribe only to relevant records/scopes<br>and select minimalpayload.|
|Browser-only fle assumptions|Generated fles disappear or fail on mobile|Use Blob/download/share APIs and test on<br>Android/iOS/Windows.|



IQRA Production Architecture Blueprint • 2026 

|WhatsApp group automation assumption|Opening a group cannot be fully controlled<br>by a website|Only pre-fll individual messages; for groups<br>open WhatsApp and let sender choose<br>destination.|
|---|---|---|
|Huge RLS policy complexity|Slow or fragile queries|Indexed helper functions, role claims,<br>constrained views and targetedpolicies.|
|One huge Edge Function|Cold starts and hard-to-test logic|Small domain-oriented privileged functions,<br>with combined routing only where it reduces<br>cold starts. Supabase notes cold starts and<br>supports combined routing.|



### **32. Testing Strategy** 

|**Test layer**|**Coverage priority**|
|---|---|
|Unit|UID formatting, fee calculations, ranking, time formatting, quota<br>windows,receipt IDs.|
|Database integration|Constraints, triggers/functions, promotion transaction, immutable<br>fees,RLSpolicies.|
|Auth integration|Student UID login, staf phone login, password reset, frst-login<br>password change,multi-device session behavior.|
|E2E|Onboarding, login, fee fow, attendance, exam publication, change<br>requests,staf role workfows, promotion.|
|PWA|<br>Installability, service-worker cache, ofline attendance, reconnect<br>synchronization.|
|Push|Subscription registration, notifcation delivery, click-through target<br>routing,revoked subscriptions.|
|File|WebP conversion,upload limits,signed/private access,PDF output.|
|Security|Attempt fee access as student/moderator/teacher, forged role<br>requests,invalid IDs,duplicate UID race simulation.|
|Load|Simulate 50–60 concurrent onboarding submissions and high-<br>concurrencyread/update bursts.|
|Recovery|Database export/restore rehearsal and rollbackprocedure.|



### **33. Performance & Scalability** 

The expected population is around 100–250 students, with staff and multiple family devices. This is tiny for PostgreSQL. The main performance goal is not horizontal scale; it is responsive mobile UX, efficient queries, and correct authorization. 

Use pagination/limits for large administrative lists. Avoid selecting entire student records when a page only needs name/photo/class. Store computed summaries in views rather than repeatedly calculating complex joins in React. 

Supabase Free currently includes 200 peak Realtime connections, which should be sufficient for the expected user base if subscriptions are scoped sensibly, but multi-device usage means the connection count should still be monitored. 

### **34. Local Development Setup** 

- Node.js current LTS compatible with the selected Next.js version. 

- Git + GitHub account. 

- VS Code or equivalent. 

- Supabase CLI for migrations/functions and local development. 

- Docker only for local Supabase CLI workflows if required by the chosen setup; do not deploy Docker merely because it is fashionable. 

- Chrome/Edge Android emulation and at least one real Android device for PWA testing. 

- Playwright browsers for E2E. 

- Optional PostgreSQL tooling for inspecting/benchmarking migrations. 

IQRA Production Architecture Blueprint • 2026 

### **35. Development Order** 

|**Phase**|**Build**|**Exit condition**|
|---|---|---|
|Phase 1 — Foundation|Create Next.js/TypeScript project, PWA<br>manifest, design shell, Supabase project,<br>GitHub repo,environment conventions.|Everything else depends on stable identity<br>and deployment.|
|Phase 2 — Database & Security|Create migrations, enums, constraints,<br>helper functions,RLSpolicies and seed data.<br>|Must be stable before feature UI expands.|
|Phase 3 — Authentication & Roles|Student UID login, staf phone login,<br>temporary password fow, role gates, one-<br>Admin invariant.<br>|Identity is the foundation for all permissions.|
|Phase 4 — Student Onboarding|Profle form, guardians, photo processing,<br>atomic UID allocation,enrollment creation.<br>|Validates the hardest concurrency path<br>early.|
|Phase 5 — Student Profles & Change<br>Requests|Read-only profles, feld-level request<br>workfow, approval/rejection/cancel/quota<br>logic.|Provides the shared-profle core.|
|Phase 6 — Fees|Fee plans, immutable payment ledger,<br>receipt numbering, PDFs, WhatsApp<br>preparation,Admin/GOD restrictions.|High-risk privacy/business domain.|
|Phase 7 — Academics|Academic years, classes, subjects, batches,<br>teacher assignments, promotion engine.<br>|Enables attendance/exams.|
|Phase 8 — Attendance|Sessions, statuses, editing lock, PDF, ofline<br>queue and confict handling.|One of the highest-value daily workfows.|
|Phase 9 — Exams & Marks|Exam drafts/publish, multi-subject support,<br>marks, competition ranking, resources,<br>performance PDFs.||
|Phase 10 — Notices, Diary, Push|Audience rules, diary media, Web Push,<br>Cron-driven notifcations.<br>||
|Phase 11 — PWA Ofline & Android|Service worker hardening, IndexedDB, ofline<br>test matrix,Androidpackaging.||
|Phase 12 — Production Hardening|Security review, concurrency tests,<br>backup/restore, monitoring, deployment<br>rehearsal,client acceptance.||



### **36. MVP vs Future** 

|**Priority**|**Features**<br>|
|---|---|
|MUST HAVE|Student/staf auth; onboarding; UID generation; profle/guardians;<br>RBAC/RLS; fees/payment ledger; attendance; exams/marks;<br>class/academic years; promotion; notices; push notifcations; diary;<br>PDFgeneration;WhatsAppmanual fows;audit log;PWA.<br>|
|SHOULD HAVE|Ofline attendance queue; competition ranking; multiple exam<br>templates; social result export; custom notice expiry; class/batch<br>tags;backupscripts;Androidpackaging.|
|NICE TO HAVE|Multiple social templates; advanced performance dashboards; richer<br>search; class-level analytics; additional guardian semantics; more<br>polished document theming.|
|FUTURE|Separate guardian identities; real multi-tenant architecture; online<br>payments; WhatsApp Business API; richer calendar; advanced<br>analytics; App Store/Play Store distribution; institutional branding;<br>automated communication campaigns.|



Do not build multi-tenancy, payroll, accounting, CRM, full calendar, WhatsApp API automation, online payments, or an enterprise notification center now. 

### **37. Deployment Failure Analysis** 

- Environment variables missing on production build. 

- Supabase RLS policy works locally but blocks/permits the wrong role in production. 

- PWA service worker serves stale JavaScript after a deployment; use cache versioning and a controlled update prompt. 

IQRA Production Architecture Blueprint • 2026 

- IndexedDB queue contains an operation against a record that changed; server version/conflict checks must handle it. 

- Browser cannot share/download a PDF as expected on a mobile OS; provide download and system-share fallbacks. 

- WhatsApp is not installed; fall back to web/desktop compose or clearly instruct the user. 

- Cloudflare static routing misses a client-side route; configure SPA/static export behavior and test every deep link. 

- Supabase project is paused due to inactivity on Free; monitor and document the transition to Pro. 

- Free Storage exceeds 1 GB; use compression, retention and a storage usage dashboard. 

- Push subscription becomes invalid; mark it inactive and re-register when the app opens. 

- Supabase Edge Function exceeds 150s or 2s CPU; keep functions small and never generate massive documents synchronously in a single request. 

### **38. Data Retention Policy** 

|**Data**<br>|**Defaultpolicy**|
|---|---|
|Active studentprofle|Retain while enrolled.|
|Withdrawn student|Inactive/archive; retain until Admin/GOD deliberately deletes<br>accordingto institutepolicy.|
|Student UID|Never reuse.|
|Academic enrollment history|Retain with academicyear.|
|Attendance|Retain as canonical history;PDFs are regenerate-able.|
|Marks/exams|Retain as academic history.<br>|
|Fees/payment ledger<br>|Retain as fnancial history;corrections are additive.|
|Notifcations|7 days.|
|Diarymedia|Retain while diaryentryexists.|
|Temporary generated artifacts|Short-lived;clean automatically.<br>|
|Audit logs|Retain signifcantly longer than notifcations; exact policy can be<br>fnalized with client.|
|Backups|At least recent rollingbackups,subject to storage/cost.|



### **39. “Do Not Use” List** 

|**Technology/approach**|**Why it is not selected**|
|---|---|
|Express server|Duplicates Supabase backend capabilities for current requirements.|
|Django/FastAPI|Valid frameworks,but unnecessaryoperational surface for this app.|
|MongoDB|Relational joins, constraints, ledgers and academic history strongly<br>favor PostgreSQL.|
|Redis|No demonstrated caching/queue need beyond what<br>Postgres/Supabase can handle initially.|
|Kubernetes|Massive overkill for one institute and one application.|
|Microservices|Would slow development and multiplyfailure/deployment surfaces.|
|Dockerproduction cluster|Not needed for static hosting+ managed backend.|
|WhatsAppBusiness API|Explicitlyout of scope;manual sendingis the requirement.|
|Email system<br>|Explicitlyavoid email.|
|Third-partynotifcation SaaS|Native Web Push is enough at this scale.|
|Vercel Hobby production|Current Hobbyterms arepersonal/non-commercial.|
|Supabase image transformation on Free<br>|Not available on Free;do client-side WebPpreprocessinginstead.<br>|
|Fullyofline database|Unnecessarycomplexityand confict risk.<br>|
|Canva-like editor<br>|User explicitlywantspredefned templates,not a design application.|
|Automatic fnancial deletion|Destroys auditability;archive instead.|



### **40. Production Readiness Gate** 

- At least 60 simultaneous onboarding submissions tested with no duplicate UIDs. 

- RLS tested by impersonating every role. 

- One-Admin invariant tested under concurrent role changes. 

- Promotion transaction tested with partial failures and rollback. 

IQRA Production Architecture Blueprint • 2026 

- Fee correction workflow tested; original transaction cannot be edited/deleted. 

- Attendance lock verified exactly at midnight IST. 

- Offline attendance conflict verified. 

- Marks revision produces audit entry. 

- Password change invalidates existing sessions. 

- Service-role key not present in production client bundle. 

- Backup export and restore successfully rehearsed. 

- PWA install tested on Windows and Android; iPhone behavior documented. 

- Push notifications tested with app closed. 

- WhatsApp deep links tested on mobile and desktop. 

- Generated PDFs tested on multiple devices. 

- Custom domain and HTTPS verified. 

- Client sign-off on student privacy surface and fee visibility. 

### **41. Final Start-Here Checklist** 

- ☐ Create GitHub repository and branch protection conventions. 

- ☐ Create Supabase project. 

- ☐ Create Cloudflare Pages project. 

- ☐ Initialize Next.js + TypeScript + static export. 

- ☐ Create PWA manifest/icons/service worker skeleton. 

- ☐ Set environment variables safely. 

- ☐ Create initial database migration. 

- ☐ Implement enums, constraints and indexes. 

- ☐ Implement RLS helper functions and policies. 

- ☐ Seed GOD account safely. 

- ☐ Implement staff/student authentication flows. 

- ☐ Implement atomic onboarding + UID generator. 

- ☐ Implement student profile and guardian model. 

- ☐ Implement change request quota engine. 

- ☐ Implement Admin/GOD fee system + immutable ledger. 

- ☐ Implement receipt numbering and PDF templates. 

- ☐ Implement WhatsApp message generation/opening. 

- ☐ Implement academic years/classes/batches/enrollments. 

- ☐ Implement atomic whole-class promotion. 

- ☐ Implement attendance sessions + same-day editing lock. 

- ☐ Implement offline attendance queue + conflict rejection. 

- ☐ Implement exams + multi-subject marks + ranking. 

- ☐ Implement question-paper/resource uploads. 

- ☐ Implement notices and audience filters. 

- ☐ Implement diary + media storage. 

- ☐ Implement Web Push subscriptions and notification events. 

- ☐ Implement Cron notification processor. 

- ☐ Implement audit log. 

- ☐ Implement backup/export scripts. 

- ☐ Run role/RLS/security tests. 

- ☐ Run concurrent onboarding test. 

- ☐ Run production build and PWA installation tests. 

- ☐ Deploy to production. 

- ☐ Run client acceptance test with real workflows. 

- ☐ Document Free-tier limitations and upgrade triggers. 

IQRA Production Architecture Blueprint • 2026 

### **42. Final Master Stack** 

|**Component**|**Final choice**|
|---|---|
|PROJECT|IQRA — Coaching/ Tuition Management System<br>|
|ARCHITECTURE|Static Next.js PWA + Supabase modular backend + Cloudfare Pages|
|FRONTEND|Next.js + React + TypeScript|
|UI|Tailwind CSS + small accessible componentprimitives|
|DATA FETCHING|TanStackQuery|
|LOCAL OFFLINE|IndexedDB + service worker|
|BACKEND|Supabaseplatform + Edge Functions|
|DATABASE|Supabase PostgreSQL<br>|
|AUTH|Supabase Auth — Student UID/password;Stafphone/password|
|AUTHORIZATION|PostgreSQL RLS +protected Edge Functions|
|STORAGE|Supabase Storage|
|IMAGE FORMAT|Client-side WebPpreprocessing|
|REALTIME|Supabase Realtime|
|PUSH|Native Web Push + VAPID|
|WHATSAPP|wa.me / WhatsAppWeb manual compose +generated PDFs<br>|
|HOSTING|Cloudfare Pages|
|CRON|Supabase Cron + Edge Function<br>|
|MONITORING|Supabase dashboard + Cloudfare analytics/logs; Sentry later if<br>needed<br>|
|ANALYTICS|Cloudfare Web Analytics,optional<br>|
|CI/CD|GitHub + GitHub Actions/Cloudfare Git deployment|
|TESTING|Vitest + React Testing Library + Playwright + database/RLS integration<br>tests|
|DOCUMENTS|Deterministic PDF templates + PNG/JPG export templates|
|ML|Not applicable|
|AI|Not applicable|
|DATASETS|Not applicable|
|PAYMENTS|Not applicable — manualpayment recordingonly|
|ANDROID|Later TWA/Bubblewrap package from the same PWA<br>|
|ESTIMATED INITIAL COST|$0/month target; Supabase Pro $25/month is the frst recommended<br>reliabilityupgrade.|



### **43. Research Notes & Sources** 

Current-state service facts were checked against official provider documentation on August 13, 2026. The most important findings are below. 

|**Source**|**URL**|**Relevant fnding**|
|---|---|---|
|Supabase Pricing & Fees|https://supabase.com/pricing|Free plan: $0; 50k MAU; 500 MB DB; 1 GB<br>storage; 5 GB egress; 2 active projects; 200<br>peak realtime connections; 2M realtime<br>messages; 500k Edge Function invocations;<br>no automatic backups; pauses after 1 week<br>inactivity.|
|Supabase Free Project Pausing|https://supabase.com/docs/guides/<br>platform/free-project-pausing|Free projects can pause after low activity<br>over seven days; a few daily database<br>requests typically preventpausing.|
|Supabase Backups|https://supabase.com/docs/guides/<br>platform/backups|Free projects lack automatic backups; CLI<br>exports recommended. Pro daily backups<br>retained seven days.|
|Supabase RLS|https://supabase.com/docs/guides/<br>database/postgres/row-level-security|RLS should protect exposed tables; service-<br>role keys bypass RLS and must remain<br>server-side.|
|Supabase Sessions|https://supabase.com/docs/guides/auth/<br>sessions|Multiple active sessions/devices are<br>supported; password/security-sensitive<br>operations can terminate sessions.|
|Supabase Password Auth|https://supabase.com/docs/guides/auth/<br>passwords|Password authentication supports email or<br>phone identifers; phone identifers have<br>number-recyclingsecurityconsiderations.|
|Supabase Realtime|https://supabase.com/docs/guides/|Postgres Changes and Broadcast are|



IQRA Production Architecture Blueprint • 2026 

||realtime/subscribing-to-database-changes|available; Broadcast is the scalable/security-<br>oriented option while Postgres Changes is<br>simpler.|
|---|---|---|
|Supabase Edge Functions Limits|https://supabase.com/docs/guides/<br>functions/limits|Free function duration 150s; 256 MB<br>memory;2s CPU;100 functions.|
|Supabase Cron|https://supabase.com/docs/guides/cron|Postgres-native recurring jobs; can execute<br>SQL/functions or invoke Edge Functions.|
|Supabase Storage Image Transformations|https://supabase.com/docs/guides/<br>storage/serving/image-transformations<br>|Transformations currently Pro+; supports<br>WebP optimization when transformations are<br>used.|
|Cloudfare Pages Static Next.js|https://developers.cloudfare.com/pages/<br>framework-guides/nextjs/deploy-a-static-<br>nextjs-site/|Static Next.js export can be deployed to<br>Pages.|
|Cloudfare Pages Function Pricing|https://developers.cloudfare.com/pages/<br>functions/pricing/|Static asset requests are free/unlimited;<br>Pages Functions count against Workers<br>quota.|
|Cloudfare Workers Limits|https://developers.cloudfare.com/<br>workers/platform/limits/|Workers Free: 100k requests/day, 5 Cron<br>Triggers/account, 100 Workers, 20k static<br>asset flesper Worker version.|
|Cloudfare Pages Custom Domains|https://developers.cloudfare.com/pages/<br>confguration/custom-domains/|Custom domains supported; apex domains<br>require Cloudfare zone/name server<br>confguration.|
|Vercel Terms|https://vercel.com/legal/terms|Hobby plan restricted to personal/non-<br>commercial use.|
|Chrome Trusted Web Activity|https://developer.chrome.com/docs/<br>android/trusted-web-activity|TWA lets Android apps launch web/PWA<br>content;Bubblewraptoolingavailable.|
|WebKit Web Push|https://webkit.org/blog/13878/web-push-for-<br>web-apps-on-ios-and-ipados/|Home Screen web apps support Web Push<br>on iOS/iPadOS 16.4+.|



### **44. Final Architecture Verdict** 

Build IQRA as a serious but deliberately small modular monolith. The winning architecture is not the one with the most services; it is the one that makes the requested workflows boringly reliable: atomic UID creation, strict RLS, clear role boundaries, immutable financial history, historical academic enrollments, same-day attendance editing, secure password lifecycle, controlled offline attendance, realtime multi-device updates, and simple manual WhatsApp sharing. 

The central engineering principle is: let the database be the source of truth for business invariants, let Supabase handle managed backend primitives, let the PWA handle UX/offline ergonomics, and keep privileged logic behind server-side functions. That gives IQRA enough production architecture for a real 100–250-student coaching institute without turning a solo/AI-assisted build into a cloud-infrastructure project. 

Recommended launch posture: start at $0 where practical, but treat Supabase Pro as the first operational upgrade when the institute depends on the system daily. The Free tier is excellent for building and controlled initial use, but the absence of automatic backups and the seven-day pause behavior are real production considerations, not footnotes. 

IQRA Production Architecture Blueprint • 2026 

