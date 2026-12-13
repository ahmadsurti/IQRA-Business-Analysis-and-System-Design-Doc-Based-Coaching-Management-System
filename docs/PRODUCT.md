# IQRA — Product Plan

> One app that lets a local tuition centre run fees, attendance, results and announcements from a phone.

## 1. The problem

A neighbourhood coaching centre (100–250 students, one owner, a few teachers) runs on a notebook, paper registers and WhatsApp forwards. In practice that means:

| Pain | What actually happens today |
|---|---|
| **Fees** | Parents pay one month, two or three months together, or the whole year up front. Nobody can say in ten seconds who owes what. Receipts are handwritten and disputes are "he said / she said". **This is the expensive problem.** |
| **Attendance** | Paper register. Parents find out their child bunked only when the owner remembers to call. |
| **Results & notices** | Marks are read out or typed into WhatsApp, one message at a time. Announcements get lost in group chats. |
| **Records** | Student details live in several notebooks. When the person who keeps them is away, nobody can find anything. |

The owner's real question every month is: **"Who has not paid, how much, and how do I ask them nicely without a fight?"** Everything else in IQRA is built around making that question trivial, then removing the other chores.

## 2. Who uses it

| Persona | Device | Job to be done |
|---|---|---|
| **Owner** (also admits students, handles money) | Phone *and* a desktop/laptop at the desk | "Show me who owes what and let me nudge them in one tap. Give every payment an undisputable receipt." |
| **Staff** (one person takes attendance; teachers enter marks) | Phone, standing in the classroom | "Let me mark a batch in under 30 seconds with one hand." |
| **Family** (parent + student share one login) | Phone only | "Tell me if my child attended, what I owe, and how they did — without calling the centre." |

Nobody carries a laptop. **Phone-first is a hard requirement**, not a styling preference.

## 3. Product principles

1. **Money is sacred.** Amounts are integers (paise). Payments and charges are append-only; mistakes are *voided with a reason*, never edited. Every rupee is traceable to a receipt and a person.
2. **Work with WhatsApp, not against it.** That is where parents already are. IQRA prepares the message; a human taps Send. No paid API, no template approvals.
3. **Thirty-second tasks.** Attendance, recording a payment and posting a notice must each be doable in about 30 seconds on a phone.
4. **The server decides.** Permissions are enforced on the server for every request. Hiding a button is cosmetics.
5. **Boring technology.** One deployable, one database. A solo developer must be able to run, back up and fix it at 11 pm.
6. **The data belongs to the institute.** Export everything, any time, in open formats.

## 3.1 The fee model (the key design insight)

The original idea was "one total fee per student + instalments". That does not match how a local centre is paid. IQRA instead models fees like a bank statement:

- Each student has a **monthly fee** for the academic year (defaulting from their batch). IQRA creates one **charge** per month, due on a configurable day.
- A **payment** is just money received: amount, date, mode (cash / UPI / bank / cheque), reference. It is *not* tied to a month by hand.
- IQRA allocates payments to the **oldest unpaid charge first**, automatically. From that it derives what the owner and the parent actually want to read:
  - "**Paid through Oct 2026.**"
  - "**Outstanding ₹3,000 — 2 months overdue (since 5 Sep).**"
  - "**Advance: ₹1,500 (Dec covered).**"
- The same model handles all three real behaviours: pays monthly, pays 2–3 months together, pays the full year at once. No special cases.
- Fee changes mid-year (hike, concession) re-issue the *unpaid future* charges; history stays intact.
- Each receipt stores a snapshot of what it covered, so an old PDF never changes later.

## 4. V1 scope

| In V1 | Why |
|---|---|
| Login for owner, staff, family (ID + password, forced change on first login) | Everything depends on identity. |
| Students: add, edit, batches, **CSV bulk import** | Go-live means loading 100–250 existing students, not typing them. |
| **Fee ledger**, payments, **PDF receipts**, **dues dashboard**, WhatsApp reminder / receipt sharing | The reason the owner will pay for this. |
| **Attendance** per batch per day, absentee WhatsApp messages, family view | Daily habit; drives login frequency. |
| **Exams & marks**, ranking, publish, family result view | Parents' second-favourite screen. |
| **Notices** to everyone or one batch | Replaces WhatsApp forwarding. |
| **Push notifications** (notice, result, absence, receipt) | Brings families back into the app. |
| Installable PWA + landing page with Android APK / iPhone instructions | Families install from a link, no Play Store. |
| Audit log, nightly backups, CSV export | Trust: "what happened to this record?" and "can I get my data out?" |

**Deliberately not in V1** (each is a real feature; each is cut to ship sooner): offline attendance queue (connectivity at the centre is fine and one person marks attendance), academic-year promotion wizard (data model already supports it), student photos, online payments, timetable, homework, diary, social-media result images, realtime sync, multi-language, separate guardian logins, multi-institute SaaS.

## 5. Roadmap

| Release | Theme | Contents |
|---|---|---|
| **V1** | *Replace the notebook* | Everything above. |
| **V1.1** | *Get paid faster* | "Pay via UPI" button (opens GPay/PhonePe with the amount filled in, to the centre's own UPI ID, zero gateway fees) → parent submits the UPI reference → owner confirms → receipt. Reminder history ("nudged 3 days ago"). Year-end **promotion wizard**. Sibling login linking. Student photos. |
| **V1.2** | *Run the week* | Class timetable (auto-creates attendance sessions), homework & study material links, teacher-batch assignment, attendance-percentage alerts. |
| **V2** | *Product, not project* | Admissions enquiry → trial → admitted pipeline, white-label branding, one-click deployment per institute (each centre gets its own isolated database), Hindi/Gujarati labels. |

## 6. Success metrics for the pilot

| Metric | Target after 4 weeks |
|---|---|
| Attendance marked on class days | ≥ 90 % |
| Payments recorded in IQRA (vs paper) | 100 % of new payments |
| Families who logged in at least once | ≥ 60 % |
| Median time to mark a batch | < 45 s |
| Owner can name total outstanding fees without opening a notebook | Yes |

## 7. Rollout plan

1. **Week 0 — Demo** with demo data. Agree the words used on screen (batch names, fee due day, receipt prefix). Collect logo/name.
2. **Week 1 — Load data.** Owner (or we) fill the CSV template; import; print or share credential slips.
3. **Week 2–3 — Pilot with one batch.** Owner + attendance person live; a handful of families installed. Fix what hurts.
4. **Week 4 — Everyone.** Share the install link on the existing parents' WhatsApp group; keep paper as a fallback for two weeks, then retire it.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Parents don't install the app | WhatsApp messages keep working; the link opens a web page; install is optional. |
| Owner doesn't trust the money screens | Immutable receipts, void-with-reason, audit log, export to Excel. |
| Data-entry fatigue | CSV import, defaults from batch, one-tap attendance. |
| Single server / data loss | Nightly snapshots + continuous off-site replication (see Architecture), tested restore. |
| Scope creep from "just one more feature" | The V1 cut list above. Requests go to the roadmap, not the sprint. |
| Student/parent data privacy (minors) | Least-privilege roles, family sees only their own child, no student directory, HTTPS only, data export & deletion on request. |

## 9. Commercial options (for the client conversation)

Not decided — a menu to discuss:

- **Hosted service** — small monthly fee covering hosting (≈ ₹300–500/month), backups, and updates.
- **One-time build + annual support**.
- **Pilot free for the first batch**, paid on full rollout.

Running cost is tiny; the value story is **recovered fees and hours saved**, not infrastructure.
