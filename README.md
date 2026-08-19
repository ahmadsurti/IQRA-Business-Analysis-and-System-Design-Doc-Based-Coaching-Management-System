# IQRA-Business-Analysis-and-System-Design-Doc-Based-Coaching-Management-System

![Business Analysis](https://img.shields.io/badge/Domain-Business_Analysis_%26_Systems_Architecture-0284C7?style=flat-square)
![Requirements Engineering](https://img.shields.io/badge/Artifact-BRD_%7C_PRD_%7C_Process_Blueprint-10B981?style=flat-square)
![SDLC](https://img.shields.io/badge/SDLC-Discovery_%E2%84%92_Production_Roadmap-8B5CF6?style=flat-square)
![Data Modeling](https://img.shields.io/badge/Data_Modeling-PostgreSQL_Relational_Schema-3ECF8E?style=flat-square)
![Cost Optimization](https://img.shields.io/badge/Feasibility-Free--Tier_to_Pro_Cost_Model-F59E0B?style=flat-square)
![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=flat-square)

**IQRA** is an exhaustive **Business Analysis (BA), Requirements Engineering (BRD/PRD), and Production Architecture Specification** designed for a single-institute coaching and tuition management platform managing 100–250 active students. This documentation package synthesizes operational discovery, business process re-engineering (BPR), stakeholder role matrices, database schema normalization, transactional business rules, edge-case risk mitigations, and a 2026 cloud-cost feasibility analysis into a single implementation-ready blueprint.

> **Business Analyst Portfolio Context**: This repository serves as a showcase of end-to-end Business Analysis and Systems Architecture capabilities aligned with the **Mekanism Tech Business Analyst** role—demonstrating business requirement elicitation, process flow optimization, cross-functional SDLC planning, data modeling, and data-driven decision making without unnecessary software bloat.

---

## Features

| Domain / Module | Business Analysis & Functional Specification |
|-----------------|----------------------------------------------|
| **Stakeholder & Role Hierarchy** | Defined a 5-tier governance structure (`GOD`, `ADMIN`, `MODERATOR`, `TEACHER`, `STUDENT`) with explicit separation of duties (SoD). Formulated strict boundary rules ensuring moderators/teachers have zero visibility into institute fee data and enforcing a single-active-Admin invariant. |
| **Student Lifecycle & UID Generation** | Re-engineered student onboarding from error-prone manual intake into an atomic multi-step workflow. Replaced race-condition-prone frontend calculations with a deterministic database sequence algorithm generating permanent UIDs (`[Class][YearDigits][Roll]`). |
| **Academic Structure & Promotions** | Architected a normalized academic data model (Years, Classes 1–12, Batches, Subjects, Teacher Allocations) supporting non-destructive whole-class cohort promotions that preserve historical enrollment and performance audit trails. |
| **Classroom Attendance & Operational Lock** | Designed a multi-session daily attendance workflow with status taxonomies (`Present`, `Absent`, `Late`, `Excused`). Established an immutable operational lock rule at 23:59:59 IST of the session date to prevent retrospective record tampering. |
| **Assessment & Dynamic Ranking Engine** | Specified a modular examination lifecycle (Draft $\rightarrow$ Published) supporting single/multi-subject components, audited mark entry, and an automated class competition ranking algorithm. |
| **Financial Governance & Payment Ledger** | Formulated an append-only, immutable financial transaction ledger (`payment`, `correction`, `reversal`) with sequential receipt generation, strictly isolating fee operations to Admin/GOD roles. |
| **Zero-Cost Communication Strategy** | Performed cost-benefit analysis rejecting expensive Meta WhatsApp Business API integrations in favor of zero-cost, client-side WhatsApp Web/app deep links (`wa.me`) paired with deterministic PDF receipts. |
| **Self-Service Governance & Quotas** | Structured a student-initiated profile change request mechanism governed by a rolling 5-request/7-day quota and single-active-request-per-field constraints to eliminate administrative overload. |
| **Selective Offline Continuity** | Conducted business continuity analysis defining exact offline boundaries: allowing classroom attendance capture via local IndexedDB queues with reject-and-review conflict resolution, while strictly requiring live connectivity for financial transactions and credential changes. |
| **Cost & Operational SLA Feasibility** | Researched and benchmarked 2026 cloud vendor quotas (Supabase, Cloudflare Pages, Web Push) to create a verified $0/month launch architecture with a clear $25/month scaling trigger for automated backups. |

---

## Prerequisites

To review, inspect, and evaluate the Business Analysis artifacts and architecture models:

- **Documentation Viewer**: VS Code, Obsidian, or any standard Markdown reader supporting GitHub Flavored Markdown and Mermaid diagrams.
- **Word Processor**: Microsoft Word 2016+ / Office 365 or LibreOffice (for `.docx` review).
- **Diagram Tooling**: Any browser or markdown renderer supporting Mermaid sequence/ER diagrams.
- **Database Analysis (Optional)**: PostgreSQL query tool (DBeaver, pgAdmin) or Supabase CLI to inspect the relational schema specifications.

---

## Setup from scratch

### 1. Clone the repository

```bash
git clone https://github.com/Ahmad/IQRA-Business-Analysis-and-System-Design-Doc-Based-Coaching-Management-System.git
cd IQRA-Business-Analysis-and-System-Design-Doc-Based-Coaching-Management-System
```

### 2. Access the Core Analysis & Architecture Deliverables

The business specifications and system blueprints are organized into the following primary artifacts:

| Deliverable | Format | Purpose |
|-------------|--------|---------|
| [IQRA_Project_Production_Architecture_Blueprint.md](file:///c:/Users/ahmad/Downloads/IQRA/IQRA_Project_Production_Architecture_Blueprint.md) | Markdown | Complete 44-section production blueprint, functional specifications, data dictionary, RLS matrix, and risk analysis. |
| [IQRA_Project_Production_Architecture_Blueprint.docx](file:///c:/Users/ahmad/Downloads/IQRA/IQRA_Project_Production_Architecture_Blueprint.docx) | Word Document | Formal formatted executive architecture and requirements document. |
| [Mekanism Tech — Internship Job Description.md](file:///c:/Users/ahmad/Downloads/IQRA/Mekanism%20Tech%20%E2%80%94%20Internship%20Job%20Description.md) | Markdown | Target job description and role requirement baseline. |

### 3. Review the Process Flows & Data Model

Open `IQRA_Project_Production_Architecture_Blueprint.md` to analyze:
- **Section 1**: Requirements Freeze & Assumptions Challenged
- **Section 6 & 7**: Core Domain Entity Model & Relational Schema
- **Section 8 & 9**: Authentication, RBAC & Row-Level Security Matrix
- **Section 10**: End-to-End Business Workflow Specifications
- **Section 29 & 30**: 2026 Cloud Free-Tier Feasibility & Cost Model
- **Section 31**: Risk Assessment & Edge-Case Failure Matrix
- **Section 35 & 41**: 12-Phase SDLC Roadmap & Production Readiness Gate

---

## Configuration / Environment Variables

The business blueprint defines the following operational parameters, business rules, and infrastructure configuration thresholds:

```env
# Institute Operational Settings
INSTITUTE_TIMEZONE=Asia/Kolkata
ATTENDANCE_LOCK_CUTOFF=23:59:59 IST
STUDENT_MAX_ACTIVE_REQUESTS_PER_FIELD=1
STUDENT_MAX_CHANGE_REQUESTS_7_DAYS=5
PASSWORD_CHANGE_MAX_30_DAYS=2
NOTIFICATION_RETENTION_DAYS=7

# System Access Gate
STAFF_ONBOARDING_SECRET=your_configured_staff_bootstrap_secret

# Target Cloud Environment Configuration (Architecture Reference)
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
NEXT_PUBLIC_VAPID_PUBLIC_KEY=your_web_push_vapid_public_key
VAPID_PRIVATE_KEY=your_web_push_vapid_private_key
```

---

## How to use

The following end-to-end business workflows detail how stakeholders interact with the specified platform:

### 1. Student Onboarding & Identity Provisioning Flow
```
[Parent / Student] ➔ Submits Form & Photos (WebP on-device)
                           │
                           ▼
[Backend Transaction] ➔ Atomic Class/Year Sequence Lock ➔ Allocates Roll Number
                           │
                           ▼
[System Output] ➔ Derives Immutable UID (e.g. 0620262701) + Generates Temp Password
                           │
                           ▼
[First Sign-in] ➔ Enforces Immediate Permanent Password Reset
```

### 2. Daily Classroom Attendance & Operational Lock Flow
```
[Teacher] ➔ Selects Class & Subject ➔ Marks Statuses (Present / Absent / Late / Excused)
                     │
                     ├── [If Offline] ➔ Enqueues mutation locally in IndexedDB
                     └── [If Online]  ➔ Commits to PostgreSQL
                                               │
                                               ▼
                                      [Clock reaches 23:59:59 IST]
                                               │
                                               ▼
                                      [Database Locks Session Permanently]
```

### 3. Examination Lifecycle & Dynamic Ranking Flow
```
[Teacher / Admin] ➔ Creates Exam (Draft) ➔ Defines Subject Components & Max Marks
                             │
                             ▼
[Publish Action] ➔ Publishes Exam ➔ Triggers Native Web Push Alert
                             │
                             ▼
[Grading] ➔ Records Component Marks ➔ System Computes Class Rankings Automatically
```

### 4. Financial Governance & Payment Receipt Flow
```
[Admin / GOD] ➔ Defines Student Total Fee Plan
                         │
                         ▼
[Offline Fee Received] ➔ Records Payment (Amount, Date, Note)
                         │
                         ▼
[Ledger Creation] ➔ Generates Immutable Receipt Number + Appends Transaction
                         │
                         ▼
[Parent Sharing] ➔ Launches WhatsApp ('wa.me') with Pre-filled Statement & PDF
```

### 5. Annual Cohort Promotion Flow
```
[Admin] ➔ Selects Current Class & Academic Year (e.g., Class 10, 2026–27)
                         │
                         ▼
[Atomic Batch Engine] ➔ Closes Active Enrollments ➔ Generates Class 11 (2027–28) Records
                         │
                         ▼
[Data Integrity] ➔ Historical Attendance, Marks & Fees remain preserved under 2026–27
```

---

## Project structure

```
IQRA/
├── IQRA_Project_Production_Architecture_Blueprint.md   # Master Business Analysis, Requirements & Architecture Specification
├── IQRA_Project_Production_Architecture_Blueprint.docx # Formatted Document Artifact for Executive Review
├── Mekanism Tech — Internship Job Description.md       # Target Business Analyst Job Description & Competency Alignment
├── README.md                                           # Repository Overview, BA Methodology & Blueprint Navigation
├── LICENSE                                             # Apache 2.0 Open Source License
└── NOTICE                                              # Legal Attribution and Copyright Notice
```

---

## Configuration reference

| Parameter | Type | Default Value | Business Purpose & Enforcement Level |
|-----------|------|---------------|--------------------------------------|
| `STUDENT_MAX_CHANGE_REQUESTS_7_DAYS` | Integer | `5` | Prevents administrative spam; counts approved, rejected, and cancelled requests over a rolling 7-day window. |
| `STUDENT_MAX_ACTIVE_REQUESTS_PER_FIELD` | Integer | `1` | Enforces single active request per data field to eliminate duplicate review queues. |
| `ATTENDANCE_LOCK_CUTOFF` | Time / TZ | `23:59:59 IST` | Prevents post-facto attendance alterations; enforced by PostgreSQL database triggers. |
| `PASSWORD_CHANGE_MAX_30_DAYS` | Integer | `2` | Limits user password resets to mitigate account takeover and credential thrashing. |
| `NOTIFICATION_RETENTION_DAYS` | Integer | `7` | Purges transient notification delivery logs to maintain low database storage footprint. |
| `STAFF_ONBOARDING_SECRET` | Secret | Configurable | Administrative bootstrap secret gating staff account creation. |

---

## Deployment

### Target Cloud Infrastructure & Feasibility Analysis

The architecture blueprint specifies a serverless, modular architecture that maximizes reliability while minimizing recurring operating costs:

```
[Client Devices: Windows PWA / Android / iOS]
                     │
                     ▼
[Cloudflare Pages Global CDN]
 ├── Statically exported Next.js + TypeScript PWA
 ├── Unlimited free static asset delivery & SSL termination
 └── Service Worker offline application shell caching
                     │
                     ▼
[Managed Supabase Backend (PostgreSQL 15+)]
 ├── Supabase Auth: Phone (Staff) & UID (Student) Providers
 ├── Database Layer: Relational Tables, Constraints, Enums & RLS Policies
 ├── Supabase Storage: Client-processed WebP photos & exam resources
 ├── Supabase Edge Functions: Privileged atomic onboarding & promotion logic
 └── Supabase Cron: Native PostgreSQL scheduled task orchestration
```

### Production Cost Model

| Operational Phase | Estimated Monthly Cost | Architecture Tier & Operational Feasibility |
|-------------------|------------------------|---------------------------------------------|
| **Development & Staging** | **$0 / month** | Cloudflare Pages Free + Supabase Free Tier + Native Web Push + GitHub Actions. |
| **Initial Client Launch** | **$0 / month** | Operates within Supabase Free limits (50k MAU, 500 MB DB). Requires manual database backups via Supabase CLI. |
| **Production Scale Tier** | **$25 / month** | **Recommended Upgrade (Supabase Pro)**: Eliminates 7-day inactivity pausing, enables automated daily backups (7-day retention), and provides 100 GB file storage. |

---

## Troubleshooting

| Risk / Failure Scenario | Business & Operational Impact | Architectural Mitigation Specified in Blueprint |
|-------------------------|-------------------------------|-------------------------------------------------|
| **UID Allocation Collision** | Duplicate student identifiers generated during peak admission rush. | Atomic database-level table locking on `academic_year_id + class_id` paired with a strict `UNIQUE(student_uid)` constraint. |
| **Privilege Escalation & Fee Leakage** | Teachers or moderators viewing confidential institute fee collections. | Database-level PostgreSQL Row Level Security (RLS) policies completely isolating `fee_plans` and `fee_transactions` to Admin/GOD. |
| **Post-Facto Attendance Tampering** | Staff modifying past attendance records to alter performance metrics. | Automatic midnight lock enforced at 23:59:59 IST; administrative overrides require authorized logging in `audit_logs`. |
| **Offline Attendance Sync Conflicts** | Outdated offline attendance draft overwriting newer server entries. | Version-stamped synchronization with a strict **reject-and-review** workflow flagging discrepancies for teacher review. |
| **Storage Quota Depletion** | High-resolution photo uploads exhausting free database/storage limits. | Mandatory client-side image compression, cropping, and WebP encoding prior to upload; dynamic PDF generation on demand. |

---

## What I learned from building this

Authoring the business requirements, domain models, and system architecture for **IQRA** provided invaluable insights into end-to-end Business Analysis, requirements engineering, and technical solution design:

1. **Translating Ambiguous Business Needs into Strict System Invariants**: Discovered that user-facing requirements (e.g., "streamline fee collection and student registration") often contain hidden operational risks (such as concurrent UID collisions or accidental data leaks). Formulating atomic database sequences, strict RLS matrices, and immutable transaction ledgers transformed vague operational ideas into deterministic, audit-proof technical constraints.
2. **Business Process Re-engineering (BPR) & Challenging Flawed Assumptions**: A core duty of a Business Analyst is evaluating proposed operational workflows against security and cost realities. In this project, I explicitly challenged and eliminated risky original proposals:
   - Rejected universal default passwords in favor of randomized temporary credentials with forced first-login changes.
   - Rejected client-side roll number calculations that fail under concurrent onboarding.
   - Rejected expensive Meta WhatsApp API subscriptions in favor of zero-cost, manual deep links (`wa.me`) that perfectly fit the institute's staff workflow.
3. **Data-Driven Cost & Feasibility Modeling**: Rather than assuming cloud infrastructure is either free forever or exorbitantly expensive, I conducted rigorous research into 2026 vendor pricing (Supabase, Cloudflare, Vercel terms). This produced a realistic $0-to-$25/month cost model that gives stakeholders complete financial transparency before a single line of code is written.
4. **Balancing User Experience with Data Integrity**: Designed a selective offline architecture that prioritizes teacher convenience in the classroom (offline attendance capture via IndexedDB) while strictly enforcing live connectivity for sensitive financial and governance operations to protect ledger integrity.

> **Key Takeaway**: High-impact Business Analysis is not merely transcribing stakeholder wishes—it is bridging the gap between business objectives, operational realities, and technical feasibility to produce clear, risk-mitigated, and cost-effective system blueprints.

---

## License

This project is licensed under the **Apache License 2.0**. See the [LICENSE](file:///c:/Users/ahmad/Downloads/IQRA/LICENSE) file for details.
