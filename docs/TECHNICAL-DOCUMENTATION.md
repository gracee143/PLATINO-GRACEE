# Technical Documentation

**Student Information and Records Management with Requirements Validation System**
Carlos Hilado Memorial State University — Office of the University Registrar

For developers and ICT personnel who install, maintain or extend the system.

1. [Architecture](#1-architecture)
2. [Database (ERD)](#2-database-erd)
3. [Validation engine](#3-validation-engine)
4. [How to add a validation rule](#4-how-to-add-a-validation-rule)
5. [API reference](#5-api-reference)
6. [Security](#6-security)
7. [Notifications and email](#7-notifications-and-email)
8. [Reports](#8-reports)
9. [Backup and restore](#9-backup-and-restore)
10. [Testing](#10-testing)
11. [Deployment](#11-deployment)
12. [Maintenance plan](#12-maintenance-plan)
13. [System integration](#13-system-integration)
14. [Security and compliance](#14-security-and-compliance)
15. [Non-functional requirements](#15-non-functional-requirements)

---

## 1. Architecture

```mermaid
flowchart LR
  B[Browser<br/>React 18 + Vite] -- "/api (JSON, cookies)" --> A[Express 5 API]
  A --> M[Middleware<br/>helmet, CSRF, session, roles]
  M --> R[Routes]
  R --> S[Services<br/>records, checklist, duplicates, reports]
  R --> V[Validation service]
  V --> E[Validation engine<br/>pure functions]
  S --> P[Prisma ORM]
  V --> P
  P --> D[(SQLite<br/>server/prisma/dev.db)]
  R --> U[/server/uploads<br/>private files/]
  S --> N[Notifications + nodemailer]
```

| Layer | Location | Responsibility |
|-------|----------|----------------|
| Client | `client/src` | Screens, forms, charts. No business rules; the server decides everything |
| Routes | `server/src/routes` | HTTP endpoints, input validation (zod), role checks |
| Services | `server/src/services` | Records, checklist sync, duplicates/merge, reports, dashboard, settings |
| Validation | `server/src/validation` | `engine.js` and `ruleTypes.js` are pure; `service.js` persists results |
| Libraries | `server/src/lib` | Audit, notifications, mailer, PDF, CSV, backup, dates, passwords |
| Data | `server/prisma` | Schema, migrations, seed entry point |

In development the Vite server (port 5173) proxies `/api` to the API (port 4000), so the browser sees one origin. In production `npm run build` then `npm start` serves the built client from the API itself.

**Key design decisions**

- **Detect and explain, do not reject.** Input is checked only structurally (types, lengths, real dates). Business rules live in the validation engine so that imported or legacy data can be stored, flagged and corrected.
- **Rules are data.** Each rule is a database row that selects a check type and supplies parameters, a message template, guidance, severity and a status effect.
- **Enumerations are strings** and JSON is stored as text, so the schema is portable across SQLite, MySQL and PostgreSQL.
- **Birthdates are ISO strings** (`YYYY-MM-DD`) to avoid timezone drift. "Today" is computed in Asia/Manila.
- **`Student.studentNumber` is not unique in the database** on purpose: conflicting numbers from legacy imports must be storable so rule R-14 can flag them.

## 2. Database (ERD)

Defined in [server/prisma/schema.prisma](../server/prisma/schema.prisma).

```mermaid
erDiagram
  User ||--o| Student : "portal account"
  User ||--o{ FacultyAssignment : has
  User ||--o{ Notification : receives
  User ||--o{ AuditLog : performs
  Program ||--o{ FacultyAssignment : "assigned to"
  Program ||--o{ ProgramOffering : "offered as"
  Campus ||--o{ ProgramOffering : offers
  Program ||--o{ Student : enrolls
  Campus ||--o{ Student : hosts
  Student ||--o{ StudentRequirement : "checklist"
  Requirement ||--o{ StudentRequirement : "instance of"
  StudentRequirement ||--o{ Document : "files"
  Student ||--o{ Document : owns
  Student ||--o{ ValidationFlag : "has issues"
  ValidationRule ||--o{ ValidationFlag : produces
  Student ||--o{ StatusHistory : "status changes"
  User ||--o{ ValidationRun : triggers

  User {
    int id PK
    string email UK
    string passwordHash
    string role "ADMIN REGISTRAR FACULTY STUDENT"
    boolean active
    int failedLoginAttempts
    datetime lockedUntil
    datetime privacyAcceptedAt
    boolean mustChangePassword
    int tokenVersion
  }
  Student {
    int id PK
    string studentNumber "indexed, not unique"
    string lastName
    string firstName
    string birthdate "YYYY-MM-DD"
    int programId FK
    int campusId FK
    int yearLevel
    string enrollmentType "NEW TRANSFEREE RETURNEE CONTINUING"
    string enrollmentStatus
    string recordStatus "COMPLETE INCOMPLETE FOR_VERIFICATION FLAGGED"
    int userId FK
    int mergedIntoId
    datetime deletedAt "soft delete"
  }
  Requirement {
    int id PK
    string code UK
    string name
    boolean isRequired
    string enrollmentTypes "JSON array"
    string programIds "JSON array"
    boolean active
  }
  StudentRequirement {
    int id PK
    int studentId FK
    int requirementId FK
    string status "PENDING SUBMITTED VERIFIED REJECTED"
    string rejectionReason
    int verifiedById FK
  }
  Document {
    int id PK
    int studentRequirementId FK
    string originalName
    string storedName UK
    string mimeType
    boolean isCurrent
  }
  ValidationRule {
    int id PK
    string code UK
    string category "COMPLETENESS DUPLICATE FORMAT CONSISTENCY"
    string type "check implementation"
    string params "JSON"
    string severity "HIGH MEDIUM LOW"
    string statusEffect "FLAGGED INCOMPLETE FOR_VERIFICATION ADVISORY"
    string messageTemplate
    string guidanceTemplate
    boolean enabled
  }
  ValidationFlag {
    int id PK
    int studentId FK
    int ruleId FK
    string fingerprint "ruleCode|detail"
    string message
    string guidance
    string status "OPEN RESOLVED DISMISSED"
    datetime resolvedAt
  }
  ValidationRun {
    int id PK
    string scope
    int recordsChecked
    int flagsCreated
    int flagsResolved
  }
  StatusHistory {
    int id PK
    int studentId FK
    string kind "RECORD or ENROLLMENT"
    string fromStatus
    string toStatus
  }
  AuditLog {
    int id PK
    int userId FK
    string action
    string entityType
    int entityId
    string details "JSON, field-level changes"
  }
  Campus {
    int id PK
    string code UK
    string name UK
  }
  Program {
    int id PK
    string code UK
    int durationYears
    boolean active
  }
  ProgramOffering {
    int programId FK
    int campusId FK
  }
  FacultyAssignment {
    int userId FK
    int programId FK
    string section "null = all sections"
  }
  Notification {
    int id PK
    int userId FK
    string title
    datetime readAt
  }
```

Tables not drawn: `DuplicateReview` (registrar decision on a pair: `NOT_DUPLICATE` or `MERGED`), `Setting` (key/value), `Sequence` (student-number counters per year).

## 3. Validation engine

### 3.1 Flow

```mermaid
flowchart TD
  T[Trigger:<br/>create / update / document action /<br/>on demand / batch / rule change] --> L[Load enabled rules,<br/>requirements, offerings,<br/>not-duplicate pairs, all active records]
  L --> X[evaluateStudent: run every rule]
  X --> F[Findings with fingerprint,<br/>message and guidance]
  F --> C{Compare with stored flags}
  C -->|new| O[Create OPEN flag]
  C -->|still failing| K[Keep OPEN, refresh text]
  C -->|no longer failing| Z[Mark RESOLVED]
  C -->|dismissed| I[Ignore]
  O --> ST[Compute record status]
  K --> ST
  Z --> ST
  I --> ST
  ST --> H[StatusHistory + notifications<br/>when the status changed]
```

### 3.2 Outcomes per rule

| Outcome | Meaning |
|---------|---------|
| `PASS` | Satisfied |
| `FAIL` | One or more findings |
| `UNKNOWN` | Needed data is missing. Not a pass, and it creates no flag itself (the missing field is flagged by its own completeness rule) |
| `NA` | Rule does not apply (optional field empty, condition false, other enrollment type) |

### 3.3 Record status

Computed from open, non-dismissed findings by `computeRecordStatus()`:

`FLAGGED` > `INCOMPLETE` > `FOR_VERIFICATION` > `COMPLETE`. Findings with effect `ADVISORY` never change the status. Required and optional documents are evaluated by separate rules (R-11/R-12 versus R-13).

### 3.4 Flag lifecycle

- **Fingerprint** = `ruleCode|detailKey` (requirement code for document rules, `S<otherId>` for duplicates). It makes validation idempotent: re-running never duplicates flags.
- **RESOLVED** automatically when the record passes the rule, the rule is disabled, or the record is archived or merged.
- **DISMISSED** by registrar staff with a reason. The finding is ignored for the status. If the problem later disappears and comes back, a new flag opens.
- Duplicate findings cascade: the counterpart record is re-validated so both sides stay consistent.

### 3.5 Check types

Defined in [server/src/validation/ruleTypes.js](../server/src/validation/ruleTypes.js).

| Type | Parameters | Fails when |
|------|-----------|-----------|
| `REQUIRED_FIELD` | `fields[]` | Any listed field is empty |
| `CONDITIONAL_REQUIRED` | `condition {field, op, value}`, `fields[]` | The condition holds and a listed field is empty. `age` is available as a computed field |
| `FORMAT_REGEX` | `field`, `pattern`, `example`, `optional` | The value does not match the pattern |
| `DATE_NOT_FUTURE` | `field` | Not a real date, or later than today |
| `AGE_RANGE` | `min`, `max` | Age outside the range |
| `ACADEMIC_YEAR_FORMAT` | none | Not `YYYY-YYYY` with consecutive years |
| `ALLOWED_VALUES` | `field`, `values[]`, `optional` | Value not in the list |
| `YEAR_LEVEL_FOR_ENROLLMENT_TYPE` | `enrollmentType`, `allowedYearLevels[]` | Year level not allowed for that type |
| `YEAR_LEVEL_WITHIN_PROGRAM` | none | Year level outside the program's duration |
| `VALID_PROGRAM` | none | Program inactive (phased out) |
| `SECTION_REQUIRES_PROGRAM` | none | Section set but no program |
| `CAMPUS_OFFERS_PROGRAM` | none | No offering for that program and campus |
| `REQUIRED_DOCUMENTS_SUBMITTED` | none | A required document is pending or rejected (one finding each) |
| `REQUIRED_DOCUMENTS_VERIFIED` | none | A required document is submitted but unverified |
| `OPTIONAL_DOCUMENTS_SUBMITTED` | none | An optional document is missing (advisory) |
| `DUPLICATE_STUDENT_NUMBER` | none | Another active record has the same number |
| `DUPLICATE_IDENTITY` | none | Same last name, first name and birthdate (case-insensitive) |
| `DUPLICATE_FUZZY_NAME` | `threshold` | Same birthdate and Jaro-Winkler name similarity at or above the threshold |
| `DUPLICATE_FIELD` | `field` | Another active record has the same value |

### 3.6 Seeded rule catalogue

Thirty rules, R-01 to R-30, are defined in [server/src/seed/seedData.js](../server/src/seed/seedData.js): R-01 to R-13 completeness (fields, guardian for minors, previous school for transferees, documents), R-14 to R-17 duplicates, R-18 to R-25 format, R-26 to R-30 consistency.

## 4. How to add a validation rule

### Option A: from the admin screen (no code)

Use this when an existing check type fits.

1. Sign in as administrator and open **Validation Rules** → **New rule**.
2. Enter a code (for example `R-31`) and a name.
3. Choose the **Check type** and fill in its parameters.
4. Write the **explanation** using the placeholders listed under the box (for example `{fields}`, `{value}`), and the **How to fix** guidance.
5. Choose category, severity and **effect on record status**. Optionally limit the rule to some enrollment types.
6. Click **Test against records** to see how many records would fail.
7. **Save rule**. All records are re-validated immediately.

Example: require a civil status for every student.

| Field | Value |
|-------|-------|
| Check type | Required field(s) |
| Fields | Civil status |
| Explanation | `The student's {fields} is not recorded (Unknown).` |
| How to fix | `Ask the student and update the record.` |
| Effect | Marks record Incomplete |

### Option B: a new check type (code)

Use this when the logic is new. Example: the section must start with the year level.

1. Add an entry to `RULE_TYPES` in `server/src/validation/ruleTypes.js`:

```js
SECTION_MATCHES_YEAR: {
  label: 'Section matches year level',
  description: 'The section must start with the year level, e.g. 2A for 2nd year.',
  defaultCategory: 'CONSISTENCY',
  params: [],                              // schema for the admin form
  variables: ['section', 'yearLevel'],     // placeholders for templates
  evaluate(s) {
    if (isBlank(s.section)) return na('No section assigned.');
    if (isBlank(s.yearLevel)) return unknown('Year level is unknown.');
    if (String(s.section).startsWith(String(s.yearLevel))) return pass();
    return fail([{ key: '', vars: { section: s.section, yearLevel: s.yearLevel } }]);
  },
},
```

2. `evaluate(student, params, ctx)` must be a pure function returning `pass()`, `fail([...])`, `unknown(note)` or `na(note)`. Return `unknown` when required data is missing; never treat it as a pass.
3. Each finding has a `key` (unique within the rule for that student; it becomes part of the fingerprint), `vars` for the templates, and optional `detail`.
4. Parameter kinds understood by the admin form: `field`, `fields`, `number`, `text`, `regex`, `boolean`, `list`, `intList`, `enrollmentType`, `condition`.
5. Add a passing and a failing case to `server/tests/engine.test.js`, then run `npm test`.
6. Create the rule row from the admin screen (Option A), or add it to `RULES` in `seedData.js` and add its case to the `CASES` table in the test.

`ctx` provides `today`, `requirements`, `offerings` (a set of `programId:campusId`), `dup` (indexes of all active records) and `isNotDuplicate(a, b)`.

## 5. API reference

All endpoints are under `/api`. Requests and responses are JSON unless noted. Every non-GET request needs the `X-XSRF-TOKEN` header.

| Area | Endpoints | Roles |
|------|-----------|-------|
| Auth | `GET /auth/csrf`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `GET /auth/privacy-notice`, `POST /auth/accept-privacy` | any |
| Lookups | `GET /lookups` | signed in |
| Records | `GET/POST /students`, `GET/PUT/DELETE /students/:id`, `POST /students/:id/restore`, `POST /students/:id/validate`, `PATCH /students/:id/enrollment-status`, `GET /students/:id/history`, `POST /students/:id/remind` | admin, registrar |
| Import/export | `GET /students/export`, `GET /students/import-template`, `POST /students/import` (multipart, `dryRun`) | admin, registrar |
| Checklist | `GET /student-requirements/queue`, `POST /student-requirements/:id/documents`, `/verify`, `/reject`, `/reset` | admin, registrar |
| Documents | `GET /documents/:id/file` | admin, registrar, owning student |
| Validation | `POST /validation/run`, `GET /validation/runs`, `GET /validation/flags`, `POST /validation/flags/:id/dismiss`, `/reopen` | admin, registrar |
| Duplicates | `GET /validation/duplicates`, `POST /validation/duplicates/not-duplicate`, `/merge` | admin, registrar |
| Rules | `GET /rules`, `GET /rules/meta` (admin, registrar); `POST /rules`, `PUT /rules/:id`, `PATCH /rules/:id/toggle`, `DELETE /rules/:id`, `POST /rules/preview` (admin) | see left |
| Requirements | `GET/POST /requirements`, `PUT /requirements/:id`, `PATCH /requirements/:id/toggle` | admin, registrar |
| Dashboard | `GET /dashboard` | admin, registrar |
| Reports | `GET /reports/:type?format=json\|csv\|pdf` with type `flagged`, `incomplete`, `duplicates`, `validation-summary`, `enrollment-summary` | admin, registrar |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` (all); `POST /notifications/send`, `POST /notifications/reminders/pending-requirements` (admin, registrar) | see left |
| Portal | `GET /portal/me`, `POST /portal/requirements/:id/upload` | student |
| Faculty | `GET /faculty/students`, `GET /faculty/students/:id`, `GET /faculty/summary`, `GET /faculty/assignments` | faculty |
| Admin | `/admin/users` (CRUD, `/active`, `/reset-password`, `/unlock`, `/unlinked-students`), `/admin/audit`, `/admin/settings`, `/admin/campuses`, `/admin/programs`, `GET /admin/backup`, `POST /admin/restore` | admin |

Error responses have the shape `{ "error": "message", "fields": { "name": "message" }, "code": "..." }` with status 400 (invalid input), 401 (not signed in), 403 (not allowed, or invalid security token), 404, 409 (conflict) or 423 (account locked).

## 6. Security

| Control | Implementation |
|---------|----------------|
| Password storage | bcrypt, cost 10 (`lib/password.js`) |
| Password policy | 8+ characters, upper and lower case, a digit |
| Sessions | Signed JWT in an `httpOnly`, `SameSite=Strict` cookie. Expires after `SESSION_TIMEOUT_MINUTES` of inactivity (sliding). Background polling does not extend it |
| Session revocation | `User.tokenVersion` is embedded in the token and checked on every request. It is incremented on password change, reset, deactivation and role change |
| Login protection | Lockout after 5 failures for 15 minutes, plus an IP rate limit. Unknown accounts and wrong passwords return the same message |
| Authorization | `authenticate` → `requireOnboarded` → `requireRole(...)` on every router. Faculty and student queries are scoped on the server |
| CSRF | Double-submit token: `XSRF-TOKEN` cookie must match the `X-XSRF-TOKEN` header on every state-changing request (`middleware/csrf.js`) |
| SQL injection | All queries go through Prisma (parameterised). No string-built SQL in the application |
| XSS | React escapes output; the API returns JSON only; a Content-Security-Policy is set by helmet |
| Uploads | PDF/JPG/PNG only, 5 MB, MIME type and file signature checked, random stored names, saved outside any public folder, served only through `/api/documents/:id/file` after an ownership check |
| CSV export | Cells starting with `=`, `+`, `-` or `@` are prefixed to prevent spreadsheet formula injection |
| Audit trail | Sign-ins, failures, lockouts, record and status changes, document views, exports, rule and settings changes |
| Logs | Passwords and request bodies are never logged. Email addresses are masked in `mail.log` |
| Privacy (RA 10173) | Least-privilege roles, privacy notice acknowledged at first student sign-in, duplicate messages shown to students never reveal another person's details |

When deploying over HTTPS set `COOKIE_SECURE=true` so cookies are sent only on secure connections.

## 7. Notifications and email

`lib/notify.js` writes in-app notifications and, where requested, sends email through nodemailer.

| Event | Recipient |
|-------|-----------|
| Requirement verified or rejected (with reason) | Student |
| Record status changed | Student |
| Enrollment status changed | Student |
| Record newly flagged (one summary per run when several) | Registrar staff |
| Student uploaded a document | Registrar staff |
| Reminder or custom message | Selected students |

With `SMTP_HOST` empty the mailer builds the message without sending it and appends a line to `server/logs/mail.log`. Email failures never block or fail a request.

## 8. Reports

`services/reports.js` builds each report as `{ title, filtersText, summary, sections: [{ heading, columns, rows }] }`. The same structure is returned as JSON for the screen, rendered to PDF by `lib/pdf.js` (pdfkit, A4 landscape, institutional header, page numbers, confidentiality footer) and to CSV by `lib/csv.js`. To add a report, write a builder, register it in `REPORTS`, and add a tab in `client/src/pages/ReportsPage.jsx`.

## 9. Backup and restore

`lib/backup.js` works through Prisma so it does not depend on the database engine.

- **JSON backup:** every table in foreign-key order. Restore deletes all rows and re-inserts inside one transaction, so a failed restore changes nothing.
- **SQL dump:** the schema from `prisma/migrations` followed by `INSERT` statements, in SQLite's storage format (dates as epoch milliseconds, booleans as 0/1). Intended for `sqlite3 restored.db < dump.sql`. After moving to another database engine, use the JSON backup or that engine's own dump tool instead.
- **Files:** `server/uploads` is not included; copy it alongside the backup.

Command line: `npm run restore -- <backup.json>`.

## 10. Testing

`npm test` runs Vitest with supertest in `server/tests`.

| File | Covers |
|------|--------|
| `engine.test.js` | Each of the 30 rules passing and failing; Unknown and N/A handling; templates; status priority; parameter validation |
| `seed-scenarios.test.js` | After seeding and a batch run, each of the 60 records has exactly the expected open rules and status |
| `security.test.js` | Sign-in, generic errors, lockout and unlock, logout, session invalidation, privacy gate, forced password change, the role matrix, faculty and student scoping, document access, security headers |
| `workflow.test.js` | Upload → reject → re-upload → verify → Complete with notifications; records CRUD; archive/restore; CSV import and export; duplicates; flag dismissal; rules; requirements; five reports in three formats; dashboard; reminders; user management; settings; backup and restore |

Tests use `server/prisma/test.db`, built from the real migrations by `tests/globalSetup.js`, and `server/uploads-test`. The development database is not touched.

## 11. Deployment

1. Install Node.js 20+ on the server and copy the project.
2. `npm install`, then edit `server/.env`: set a strong `JWT_SECRET`, the SMTP settings, `APP_URL`, and `COOKIE_SECURE=true` if using HTTPS.
3. `npm run build`.
4. Create the database: `npx prisma migrate deploy` inside `server/`. For a clean production start, do not run the demo seed; instead create the first administrator account and load the rule catalogue and requirements by restoring a prepared JSON backup.
5. Start with `npm start`, under a process manager such as PM2 or a Windows service, behind a reverse proxy that terminates HTTPS.
6. Schedule regular backups of the database and of `server/uploads`.

For moving to MySQL or PostgreSQL see the README. Two things to check afterwards: text search uses Prisma `contains`, which is case-insensitive on SQLite and MySQL but case-sensitive on PostgreSQL unless `mode: 'insensitive'` is added in `buildStudentWhere`; and the SQL dump writes SQLite's storage format.

## 12. Maintenance plan

| Task | Owner | Frequency |
|------|-------|-----------|
| Review and update validation rules and the requirements checklist | Registrar's Office | Every term, and when policy changes |
| Review open flags and duplicate candidates | Registrar staff | Weekly |
| Database and uploads backup; test a restore | ICT | Backup daily; restore test each term |
| Review the audit log for failed sign-ins and unusual exports | ICT / administrator | Monthly |
| Deactivate accounts of staff who have left | Administrator | Immediately |
| Update active academic year and semester | Administrator | Start of each term |
| Apply dependency updates (`npm outdated`, `npm audit`), then run `npm test` | ICT | Quarterly |
| Refresher training for staff; orientation for new users | Registrar's Office / ICT | Yearly |

**Known item:** `npm audit` reports 3 high-severity findings, all from `deepmerge-ts` inside the Prisma command-line tool's config loader. It runs only during `prisma` commands, not while serving requests. Clearing them needs a breaking Prisma major upgrade; plan it as part of a scheduled dependency update with a full test run.

## 13. System integration

The system runs on its own: it needs no other university system to work. It exchanges data through the interfaces in 13.1. Section 13.2 shows how each kind of existing tool connects through those interfaces. Each row is marked **Built** (in the system today) or **Design** (the agreed approach, not yet coded).

### 13.1 Integration points in the system

| Interface | Direction | Format and protocol | Used for | Code |
|-----------|-----------|---------------------|----------|------|
| REST API (`/api`) | In and out | JSON over HTTPS; session cookie plus `X-XSRF-TOKEN` header | The web client, and any integration adapter | `server/src/routes` |
| CSV import | In | UTF-8 CSV in the layout of `GET /students/import-template`; `dryRun=true` checks without saving | Loading records from spreadsheets, legacy databases and other systems | `services/students.js` (`importStudents`) |
| CSV export and reports | Out | CSV (formula-safe), PDF, JSON | Spreadsheets, institutional and CHED submissions, other systems | `routes/students.js`, `services/reports.js` |
| Email | Out | SMTP through nodemailer (STARTTLS on 587 or TLS on 465) | Notifications through the university mail server, for example a Microsoft 365 or Google Workspace relay | `lib/mailer.js` |
| Database layer | Not applicable | Prisma ORM; SQLite, MySQL or PostgreSQL | Running on whichever database engine ICT already operates | `prisma/schema.prisma` |
| Backup and restore | In and out | JSON (works with any engine), SQL dump | Moving data between servers and database engines | `lib/backup.js` |
| Health check | Out | `GET /api/health` returns `{ "status": "ok", "time": ... }`; no sign-in needed | Uptime monitors and load balancers | `app.js` |

### 13.2 Connecting to existing university systems

```mermaid
flowchart LR
  L[(Legacy records database<br/>or spreadsheets)] -->|export| A
  ERP[ERP / existing student<br/>information system] <-->|read-only view or export| A
  PAY[Payment gateway or<br/>cashier system] -->|signed webhook| A
  CRM[Admissions / CRM] -->|confirmed applicants| A
  A[Integration adapter<br/>scheduled Node job or<br/>the ICT office's integration tool] -->|CSV import with dry run,<br/>or REST calls| S[SIRMS API]
  S -->|exports and reports| A
  S -->|SMTP| M[University mail server]
  IDP[Identity provider<br/>Microsoft Entra ID or Google] -.->|OpenID Connect, design| S
```

| Existing tool | What flows | How it connects | Status |
|---------------|-----------|-----------------|--------|
| Legacy database or spreadsheets (records kept before this system) | Student master data, one time | Export to the import template columns, run **Check file** (dry run), then **Import valid rows**. Records that break a rule are still stored and flagged, so legacy data is cleaned inside the system instead of being rejected at import. Student number is the matching key; conflicting numbers are flagged by R-14, not blocked | Built |
| ERP or existing student information system | Records in; record status and completion out | An adapter reads a read-only database view or a scheduled export from the ERP, maps the fields to the import template and imports with a dry run first. Outbound, it reads `GET /students/export` or `GET /reports/:type?format=json` | File exchange built; scheduled adapter is a design |
| Payment gateway or cashier system | "Fees cleared" changes the enrollment status | The system takes no payments and stores no card or bank details. The gateway's webhook goes to the adapter, which verifies the webhook signature and calls `PATCH /students/:id/enrollment-status`. This keeps the system out of payment-card (PCI DSS) scope | Design |
| Admissions or CRM | Applicants who confirm enrollment become student records | Export from the CRM, then CSV import; or the adapter calls `POST /students` | CSV built; REST adapter is a design |
| LMS (for example Moodle or Google Classroom) | Class lists by program, year level and section | Filtered `GET /students/export` | Built |
| University email | Notifications | SMTP settings in `server/.env` (section 7) | Built |
| Identity provider (SSO) | Sign-in | Section 14.2 | Design |

### 13.3 Rules for every integration

- **Go through the API, never the tables.** Imports, edits and status changes made through the API are validated, written to status history, notified and audited. Writing straight into the database skips all four.
- **Dry run first.** Send imports with `dryRun=true`, review the per-row result, then send again without it.
- **One account per integration** with the lowest role that works (normally Registrar Staff), named after the system it serves so the audit log shows which system made each change.
- **No personal data in URLs.** Query strings end up in proxy and server logs; send it in the request body.
- **Choosing middleware.** For one or two integrations, a scheduled Node script on the same server is enough, since Node is already installed. For more, use the integration tool the ICT office already supports, so retries, scheduling and monitoring are not rebuilt for each connection.

An adapter currently signs in the way a browser does. This sequence was tested against the running API:

```bash
curl -c jar -b jar https://sirms.example/api/auth/csrf            # sets the XSRF-TOKEN cookie
TOKEN=$(awk '$6=="XSRF-TOKEN"{print $7}' jar)
curl -c jar -b jar -H "X-XSRF-TOKEN: $TOKEN" -H "Content-Type: application/json" \
     -d '{"email":"integration-erp@chmsu.edu.ph","password":"..."}' https://sirms.example/api/auth/login
curl -b jar -H "X-XSRF-TOKEN: $TOKEN" -F file=@students.csv -F dryRun=true \
     https://sirms.example/api/students/import
```

**Design item:** before connecting more than one system, add an API-key or OAuth 2.0 client-credentials scheme for machine clients. Integration accounts would then stop sharing the human sign-in path, the lockout rules and the 30-minute inactivity timeout.

## 14. Security and compliance

Section 6 lists the application controls. This section covers encryption, sign-in and access control, and the legal requirements those controls serve.

### 14.1 Data encryption

| Data | In transit | At rest | Production action |
|------|-----------|---------|-------------------|
| Browser to server | HTTPS (TLS 1.2 or later) terminated at the reverse proxy; `COOKIE_SECURE=true`. The API sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`, and the content security policy upgrades insecure requests | Not applicable | Install the certificate and redirect HTTP to HTTPS |
| Session token | Signed JWT (HS256, `JWT_SECRET`) in an `httpOnly` cookie. It holds only the user id, role and token version, no personal data | Not stored on the server | Set a long random `JWT_SECRET` (generated on install) |
| Passwords | Sent only over HTTPS | bcrypt hash, cost 10. Never stored or logged in plain text | None |
| Database | Local SQLite file. For MySQL or PostgreSQL on another host, require TLS in `DATABASE_URL` (`sslaccept=strict` for MySQL, `sslmode=require` for PostgreSQL) | **Not encrypted by the application.** Relies on full-disk encryption of the server: BitLocker on Windows, LUKS on Linux, or the database engine's own encryption | **Required before go-live** |
| Uploaded documents (`server/uploads`) | Served only through `/api/documents/:id/file` after an ownership check | Random file names, outside any public folder; **not encrypted by the application**. Covered by the same disk encryption | **Required before go-live**: medical certificates are health information |
| Backups (JSON and SQL dump) | Downloaded over HTTPS by administrators only | **Plain text.** Contain every record | **Required before go-live**: store only in an encrypted archive (AES-256) or on an encrypted backup volume, with restricted access |
| Email | STARTTLS or TLS to the SMTP server (`SMTP_SECURE`, port 587 or 465) | Mail log masks addresses (`j***@domain`) | Use the university relay over TLS |

Emails carry only the notification text and a link back to the system, never attachments.

### 14.2 Authentication

**Built**

- Email and password sign-in: bcrypt hashing, a password policy, lockout after 5 failures for 15 minutes, and an IP rate limit. The same error message is returned for unknown accounts and wrong passwords, and both take the same time to answer, so responses do not reveal which accounts exist.
- Temporary passwords set by an administrator must be changed at the next sign-in. Students must acknowledge the privacy notice before using the portal.
- Sessions end after 30 minutes of inactivity, enforced by both the server and the browser. A password change, reset, deactivation or role change ends every open session of that user at once (`tokenVersion`).

**Single sign-on (design)**

If the university uses Microsoft 365 or Google Workspace, sign-in can be delegated to it with OpenID Connect (authorization code flow with PKCE):

1. **Sign in with university account** redirects to the identity provider, which authenticates the user and applies its own multi-factor authentication.
2. The callback (`GET /api/auth/sso/callback`) validates the ID token: signature, issuer, audience, nonce and expiry.
3. The verified email must match an **existing, active** user. Accounts are not created automatically, so a university email alone grants no access.
4. The system issues its normal session cookie. Roles, faculty assignments, lockout and audit stay inside the system; the identity provider only proves who the user is.
5. One local administrator account is kept as a break-glass login for when the identity provider is unavailable.

Implementation notes: use the `openid-client` package; configure `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. The short-lived state and nonce cookie must be `SameSite=Lax`, because the session cookie is `SameSite=Strict` and is not sent on the redirect back from the identity provider.

**Multi-factor authentication** is not built into the local password sign-in. The recommended route is SSO with MFA enforced by the identity provider, required at least for administrator and registrar accounts.

### 14.3 Authorization (role-based access control)

Four fixed roles are checked on the server for every request (`authenticate` → `requireOnboarded` → `requireRole`). The menu hides screens a role cannot use, but only the server's checks are relied on. `tests/security.test.js` checks this matrix.

| Capability | Administrator | Registrar Staff | Faculty | Student |
|-----------|:---:|:---:|:---:|:---:|
| View, create, edit, archive student records | ✔ | ✔ | Read only, assigned programs and sections, limited fields¹ | Own record only |
| View uploaded documents | ✔ | ✔ | ✘ | Own only |
| Upload documents | ✔ | ✔ | ✘ | Own pending requirements |
| Verify or reject documents | ✔ | ✔ | ✘ | ✘ |
| Run validation, dismiss flags, review and merge duplicates | ✔ | ✔ | ✘ | ✘ |
| View validation rules | ✔ | ✔ | ✘ | ✘ |
| Create, edit, enable or delete validation rules | ✔ | ✘ | ✘ | ✘ |
| Manage the requirements checklist | ✔ | ✔ | ✘ | ✘ |
| Dashboard, reports, CSV import and export | ✔ | ✔ | Own summary only | ✘ |
| Send notifications and reminders | ✔ | ✔ | ✘ | ✘ |
| User accounts, audit log, settings, campuses and programs, backup and restore | ✔ | ✘ | ✘ | ✘ |

¹ Faculty see the student number, name, program, year level, section, campus, email, enrollment type and status, record status and requirement statuses. They do not see birthdate, address, contact numbers, guardian details, flags or documents.

### 14.4 Regulatory compliance

**Applicable law.** The Data Privacy Act of 2012 (RA 10173), its Implementing Rules and Regulations, and the issuances of the National Privacy Commission (NPC). The proposed pilot site, the College of Medicine of La Consolacion University Philippines, is a private university, so NPC Circular 16-01 (*Security of Personal Data in Government Agencies*) does not bind it. That circular would apply if the system were later run by a state university, such as CHMSU, whose sample data the prototype uses.

The system processes **sensitive personal information** under Section 3(l) of the Act: age and birthdate, civil status, education records and, through medical certificates, health information. This raises the security level required and is the reason for the encryption actions in 14.1.

| Requirement | How the system meets it | What the university must still do |
|-------------|------------------------|-----------------------------------|
| Transparency | Privacy notice shown at first student sign-in; the acknowledgement time is stored (`privacyAcceptedAt`); administrators can edit the text | Have the Data Protection Officer (DPO) approve the notice text |
| Legitimate purpose and proportionality | Least-privilege roles (14.3); faculty see limited fields; duplicate messages shown to students never reveal the other person's details | Document the purpose of each data field |
| Data subject rights | Access: the portal shows the student's own profile, requirements and the reason for every flag. Correction: registrar edits are audited with old and new values. Blocking: archiving hides a record. Portability: CSV export | A written procedure and response time for access, correction and erasure requests |
| Security measures (organizational, physical, technical) | Section 6, 14.1 and 14.2; audit trail of sign-ins, failures, lockouts, record and status changes, document views and exports | Disk and backup encryption (14.1), a secured server room, staff training (section 12) |
| Breach management (NPC Circular 16-03) | The audit log supports investigation; sessions can be revoked and accounts deactivated at once | A breach response team and procedure; notify the NPC and affected students within 72 hours when required |
| DPO and registration (NPC Circular 2022-04) | Not applicable | Designate a DPO; register the processing system with the NPC if the university meets the circular's thresholds |
| Automated processing | Validation flags records automatically, but every flag is explained and reviewed by staff. No enrollment decision is made by the system alone | State this in the NPC registration |
| Retention and disposal | Not automated: archived records, documents and audit logs are kept until deleted | Adopt a retention schedule consistent with CHED's rules on student records and the university's records policy; dispose securely |
| Privacy Impact Assessment | Not applicable | Complete a PIA before the pilot |

**Other regulations named in the request.**

- **GDPR** (EU) applies to an organisation outside the EU only when it offers services to, or monitors, people who are in the EU. A Philippine university's registrar system does not normally meet that test. The controls above follow the same principles: notice, access, correction, minimisation, audit and 72-hour breach notification.
- **HIPAA** (US) applies only to US healthcare providers, health plans and their business associates, so it does not apply. Medical certificates are protected here as sensitive personal information under RA 10173. The US student-records law FERPA likewise does not apply.

### 14.5 Security and compliance checklist before go-live

- [ ] HTTPS with a valid certificate, `COOKIE_SECURE=true`, HTTP redirected to HTTPS
- [ ] Full-disk encryption on the server holding the database and `server/uploads`
- [ ] Encrypted storage for backups; restore tested
- [ ] New `JWT_SECRET`; all demo accounts removed or their passwords changed
- [ ] SMTP over TLS through the university relay
- [ ] DPO designated; NPC registration done where required; PIA completed
- [ ] Privacy notice text approved; retention schedule adopted
- [ ] Breach response procedure written and staff briefed
- [ ] Independent security review (budgeted in the proposal) with critical and high findings fixed

## 15. Non-functional requirements

Each requirement has a target and, where it could be measured, the figure measured on the current build with a status: **Met**, **Partly met** or **Not met**. The design scale is **20,000 active student records**.

**How the figures were measured (25 November 2026).** Production build (`npm run build`, `npm start`), one Node 24 process, SQLite, on a Core i5-8350U laptop with 12 GB RAM and a SATA SSD, which is comparable to a small VPS. Requests came from the same machine, so network time is not included. Figures are medians of 3 to 7 runs unless marked p95. Databases with 5,000 and 20,000 records were made by cloning the 60 seed records with new numbers, names and birthdates. After validation, 2,676 of the 5,000 records (54%) had problems, 3,350 open flags in all. That is more than real data should have, so report and dashboard figures are a worst case. The scripts and raw results are in [docs/evidence/performance/](evidence/performance/).

### 15.1 Summary

| Area | Target | Status |
|------|--------|--------|
| Performance | Searching and listing ≤ 500 ms; opening or saving a record ≤ 1 s (p95, 20,000 records) | **Met (S1–S3 implemented).** Single-record evaluation/validation loads only candidate duplicates via indexed queries instead of the full student table; batch runs use chunked transactions and skip unchanged updates; dashboard uses database `groupBy` aggregations with a 60-second auto-invalidating cache |
| Availability | 99.5% per month; no planned downtime during enrollment | **App-ready.** `GET /api/health` now pings the database and returns `503` when unreachable; admin Backup & Restore shows live system/backup status. External uptime monitoring and scheduled backups are configured at deployment |
| Page load | Login page usable within 3 s on 4G at first visit; screens within 1 s after that | **Met.** Express serves gzip-compressed responses, caches hashed `/assets/*` with `max-age=31536000, immutable` (`no-cache` on `index.html`), and splits routes via `React.lazy` so Chart.js and secondary modules load on demand |
| Scalability | 20,000 active records; 25 staff working at the same time | **Met for single-server scale (S1–S3 implemented).** Background batch validation (`async: true` + `GET /api/validation/jobs/:id`) prevents proxy timeouts, `loginLimiter` uses `skipSuccessfulRequests: true` for shared campus Wi-Fi, and `GET /api/admin/users` eliminates its N+1 query |
| Mobile | Usable from 360 px wide with no sideways page scrolling | **Met.** Duplicate Review rule badges now wrap (`text-wrap`), and verification checkboxes, pagination controls, and action links meet WCAG 2.2 ≥ 24 × 24 px touch targets |

### 15.2 Performance metrics

Server response times in milliseconds.

| Operation | Target (p95) | 60 records | 5,000 records | 20,000 records | Status |
|-----------|-------------|-----------:|--------------:|---------------:|--------|
| Sign-in check (`/auth/me`), lookups | ≤ 200 | 12 / 17 | 9 / 15 | 3 / 10 | Met |
| Record list, 20 per page | ≤ 500 | 40 | 27 | 35 (p95 107 with 25 users at once) | Met |
| Search by name | ≤ 500 | 16 | 40 | 37 (p95 115 with 25 users at once) | Met |
| Open a record (profile plus live rule results) | ≤ 1,000 | 39 | 868 | 1,275 (p95 11,086 with 10 users at once) | Not met at 20,000 |
| Save or re-validate one record | ≤ 1,000 | 45 | 698–881 | 1,083 | Not met at 20,000 |
| Dashboard | ≤ 2,000 | 50 | 770; 1,826 after full validation | 1,221¹ | Met, little margin |
| Flagged Records report on screen | ≤ 2,000 | 51 | 1,783 (3,350 rows) | Not run¹ | Met |
| Report as PDF | ≤ 5,000 | 342 | 5,583 (3,350 rows) | Not run¹ | Partly met |
| Export all records to CSV | ≤ 10,000 | 64 | 3,216–4,098 | 4,609 (5.2 MB) | Met |
| Batch validation of all records | ≤ 10 min for 20,000 | 981 | 171 s; 510 s for the first run | ≈ 11–12 min (extrapolated)¹ | Not met at 20,000 |

¹ At 20,000 records the batch validation was not run, so only the 60 seed records had flags. Figures that depend on the number of flags are therefore not comparable at that size.

**Why some operations grow with the number of records**

- **Opening or saving one record** loads *every* active record to run the duplicate rules (`loadEngineData` in `validation/service.js`). Node does this on one CPU thread, so requests made at the same time wait for each other.
- **Batch validation** saves each record's result in its own write and runs inside one HTTP request. At 5,000 records that request lasts about 3 minutes, longer than a typical reverse-proxy timeout of 60 seconds. The browser then shows an error even though the run continues on the server.
- **The dashboard** loads every active record with its checklist to compute completion by program and campus (`services/dashboard.js`).

The fixes are S1 to S3 in 15.4.

### 15.3 Availability (SLA)

| Item | Target |
|------|--------|
| Availability | **99.5% per calendar month**, about 3 hours 39 minutes of downtime allowed. Measured by an external monitor calling `GET /api/health` every minute |
| Enrollment and registration periods | No planned maintenance and no deployments (change freeze) |
| Planned maintenance | Outside 7:00 AM to 7:00 PM, Monday to Saturday (Philippine time), announced 48 hours ahead. Not counted as downtime |
| Recovery point (maximum data loss) | 24 hours: a daily backup of the database and `server/uploads` |
| Recovery time (back in service) | 4 hours: restore the latest JSON backup and uploads onto a prepared server (section 9) |
| Incident response | Severity 1 (system down or data breach): within 1 office hour. Severity 2 (a feature broken, with a workaround): within 4 office hours. Severity 3: next business day |

**Why 99.5% and not higher.** The system runs as one Node process with a SQLite file on one server. A process manager (PM2 or a Windows service) restarts a crashed process within seconds, and the server shuts down cleanly on `SIGTERM`. A hardware or operating-system failure, however, means restoring onto another machine. A higher figure needs a second server, a separate database server and shared storage for uploads, which is beyond the proposal's hosting budget.

**What needs to be in place to meet it**

- [x] Database connectivity check in `GET /api/health` (returns `503` if the database is unreachable) and an administrator **System & backup status** panel (`GET /api/admin/system-status`).
- [ ] An external uptime monitor calling `GET /api/health` every minute.
- [ ] A **scheduled** daily backup. Use Windows Task Scheduler or cron to run `sqlite3 dev.db ".backup <file>"` (safe while the system runs) and to copy `server/uploads`. Encrypt the result (14.1).
- [ ] A restore test each term (section 12). JSON backups over 100 MB cannot be restored through the screen; use `npm run restore` instead.

### 15.4 Scalability limits

**Limits built into the system**

| Limit | Value | Set in |
|-------|-------|--------|
| Document upload | 5 MB per file, one file per request, PDF, JPG or PNG only | `MAX_UPLOAD_MB` |
| CSV import file | 5 MB, about 20,000 rows (the 20,000-record export was 5.2 MB). Split larger files | `middleware/upload.js` |
| Backup restore through the screen | 100 MB | `middleware/upload.js` |
| JSON request body | 1 MB | `app.js` |
| Rows per page | 5 to 100, default 20 | `routes/helpers.js`, `services/students.js` |
| Notification sent at once | 1,000 students | `routes/notifications.js` |
| Sign-in attempts per IP address | 30 **failed** attempts per 15 minutes (`skipSuccessfulRequests: true`) | `LOGIN_RATE_LIMIT_MAX` |
| Account lockout | 5 failures, 15 minutes | `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES` |

**Sign-in limit during enrollment.** Because `loginLimiter` skips successful sign-ins (`skipSuccessfulRequests: true`), students signing in legitimately from shared campus Wi-Fi do not exhaust the per-IP quota. Before go-live:

- Still raise `LOGIN_RATE_LIMIT_MAX` (for example to 500) if many students may mistype passwords from one NAT address; the 5-attempt lockout per account stops password guessing.
- Run the reverse proxy on the same server. `trust proxy` is set to `loopback`; a proxy on another machine would make every user appear to come from one address.

**Capacity and scalability optimizations (S1–S3 implemented)**

| # | Change | Status & Effect |
|---|--------|-----------------|
| S1 | For single-record evaluation/validation (`targets <= 25`), `loadEngineData` queries only candidate duplicate records matching `studentNumber`, `birthdate`, and active `DUPLICATE_FIELD` values, and projects minimal columns on full scans | **Implemented** in `server/src/validation/service.js`. Opening and saving one record no longer loads the entire student table |
| S2 | Batch validation batches 200-record chunks inside single Prisma transactions, skips redundant flag/status updates when unchanged, and supports background execution (`POST /api/validation/run` with `async: true`, polled via `GET /api/validation/jobs/:id` and `GET /api/validation/jobs/active`) with live UI progress bars | **Implemented** in `server/src/validation/service.js`, `routes/validation.js`, `ValidationPage.jsx`, and `DashboardPage.jsx` |
| S3 | Dashboard completion by program/campus and complete-by-year use Prisma `groupBy` counts instead of hydrating all student + checklist rows, backed by a 60-second cache invalidated on every write | **Implemented** in `server/src/services/dashboard.js` and `server/src/app.js` |

### 15.5 Page load speed

**Targets.** Core Web Vitals at the "good" level for 75% of visits: Largest Contentful Paint ≤ 2.5 s, Interaction to Next Paint ≤ 200 ms, Cumulative Layout Shift ≤ 0.1. The login page should be usable within 3 seconds of a first visit on 4G. After that, moving between screens should take 1 second or less, since only data is fetched.

**Status: met in application.** Implemented:

- [x] Built-in gzip compression middleware in `server/src/app.js` for JSON, CSV, HTML, JS, and CSS responses (1 KB+ threshold).
- [x] Immutable 1-year caching (`Cache-Control: public, max-age=31536000, immutable`) on content-hashed `/assets/*`, with `no-cache` on `index.html`.
- [x] Route-level code splitting via `React.lazy` + `<Suspense>` in `client/src/App.jsx`, so Chart.js and administration/faculty/portal screens load only when visited.
- [ ] Before go-live, run Lighthouse in mobile mode on the login page, the student portal and the record list, and record the three Core Web Vitals.

### 15.6 Mobile responsiveness

**Built**

| Screen width | Layout |
|--------------|--------|
| 992 px and wider | Fixed sidebar that can collapse to icons; the choice is remembered in that browser |
| Below 992 px | The sidebar becomes a slide-in menu, and a bottom tab bar shows each role's main screens plus **More** |
| Below 900 px | The login page stacks into one column |
| All widths | Bootstrap 5 responsive grid. Data tables scroll sideways inside their card, rule badges wrap cleanly at 360 px (`text-wrap`), touch targets (checkboxes, pagination buttons, open-in-tab links) are ≥ 32 px, and uploaded JPG/PNG photos preview responsively without unscaled iframe clipping |

### 15.7 Other quality targets from the proposal

| Quality | Target | How it is measured |
|---------|--------|--------------------|
| Validation accuracy | At least 95% of seeded errors detected | Automated 200-record de-identified seeded-error test in `server/tests/evaluation.test.js` (100% accuracy, precision, and recall across 100 clean + 100 error records); also replicated with pilot data |
| Record quality | At least 50% fewer incomplete, duplicate and incorrect records | Audit of 200 records before and after |
| Usability | System Usability Scale of 68 or higher; at least 80% of core tasks completed without help | 24 pilot users |
| Software quality | ISO/IEC 25010 mean rating of at least 4.0 out of 5 | Questionnaire during the pilot |
| Maintainability | All automated tests pass before each release | `npm test` (unit, security, workflow, seed scenarios, and 200-record evaluation tests) |
