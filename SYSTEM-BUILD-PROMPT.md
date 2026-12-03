# Build Prompt — Student Information and Records Management with Requirements Validation System (CHMSU)

Copy everything below the line and paste it as your prompt to the AI that will build the system.

---

You are a senior full-stack developer. Build a **complete, fully working, production-ready web application** called the **Student Information and Records Management with Requirements Validation System** for **Carlos Hilado Memorial State University (CHMSU), Talisay City, Negros Occidental, Philippines**. Do not produce a partial scaffold, mockup, or pseudo-code — every feature below must be implemented, wired to the database, and runnable end to end. When you finish, the system must run locally with one documented setup procedure and all features must work on first run using the seeded data.

## 1. Purpose

The system centralizes student information and records for the CHMSU Registrar's Office, automatically **validates records against documented admission and enrollment requirements**, explains every flagged problem, tracks record status, sends notifications, provides a student portal for viewing pending requirements, and generates decision-support reports for administrators.

## 2. Technology Stack (use exactly this unless told otherwise)

- **Backend:** Node.js 20+ with **Express** (REST API), organized as a clean monorepo: `server/` (API) and `client/` (React app)
- **Database:** **SQLite** via **Prisma ORM** (schema + migrations + seed script). Keep all database access behind Prisma so the project can later switch to MySQL/PostgreSQL by changing only the datasource in `schema.prisma` and the connection string — write no SQLite-only raw SQL.
- **Frontend:** **React 18 + Vite**, React Router for navigation, Bootstrap 5 for UI, **Chart.js** (react-chartjs-2) for dashboards
- **Auth:** JWT in httpOnly cookies, bcrypt password hashing, role checks in Express middleware on every protected route
- **File uploads:** multer, stored in a non-public `uploads/` directory and served only through an authorization-checked endpoint
- **Email:** nodemailer (SMTP configurable via `.env`, with a console/log transport fallback so the app works without SMTP)
- **PDF export:** pdfkit (or puppeteer) for printable reports; CSV export via a standard library
- **Testing:** Vitest or Jest + supertest for API/validation-engine tests
- Must run on Windows with only Node.js installed: `npm install`, `npm run seed`, `npm run dev` (starts API and client together, e.g., with concurrently). Provide a `README.md` with exact step-by-step setup, the `.env` template, and all default login credentials.

## 3. User Roles and Access (role-based access control, enforced server-side)

1. **System Administrator** — full access: user management, role assignment, validation rule management, requirement checklist management, system settings, audit logs, backups, all reports.
2. **Registrar Staff** — manage student records and documents, run validation, resolve flags, verify submitted requirements, change record statuses, generate reports, send notifications.
3. **Faculty** — read-only access to student information they are authorized to view (students in their assigned programs/sections); no access to sensitive documents or editing.
4. **Student** — personal portal only: view own profile, record status, submitted vs. pending requirements, notifications, and the reason for any flag on their record. Can upload requirement documents (PDF/JPG/PNG, max 5 MB) for registrar verification.

Every route must check the role server-side (middleware/guards). Unauthorized access returns 403, never exposed data.

## 4. Core Modules (all must be fully implemented)

### 4.1 Student Records Management
- Full CRUD for student records: student number (auto-generated, format `CHMSU-YYYY-NNNNN`), name (last, first, middle, suffix), birthdate, sex, civil status, contact number, email, address (province, city/municipality, barangay), guardian info, program/course, year level, section, campus (Talisay, Binalbagan, Fortune Towne, Alijis), academic year, semester, enrollment type (new, transferee, returnee, continuing), and enrollment status.
- Soft delete with restore; full change history (who changed what, when — audit trail table).
- Search, filter (program, year level, campus, status), sort, and pagination.
- CSV import of student records with per-row validation feedback, and CSV export.
- Document management per student: upload, view, replace, and verify requirement documents.

### 4.2 Requirements Checklist Management
- Admin/registrar-maintained catalogue of **admission and enrollment requirements** per enrollment type (e.g., Form 138 / SHS report card, PSA birth certificate, Certificate of Good Moral Character, 2x2 photos, Transcript of Records + Honorable Dismissal for transferees, medical certificate, enrollment form).
- Each requirement is marked **Required** or **Optional**, and can be scoped by enrollment type and program.
- Per-student checklist auto-generated from the catalogue; each item tracked as Submitted / Verified / Pending / Rejected (with rejection reason).

### 4.3 Requirements Validation Engine (the heart of the system)
- A **configurable, rule-based validation engine**. Rules are stored in the database and manageable from the admin UI (create, edit, enable/disable, severity level), not hard-coded.
- Ship with a **seeded catalogue of at least 20 working validation rules**, covering three categories:
  - **Completeness:** required field missing (name, birthdate, program, contact, etc.); required document not submitted or not verified.
  - **Duplicates:** exact duplicate student number; probable duplicate person (same last name + first name + birthdate; fuzzy match on name similarity + same birthdate).
  - **Format and consistency:** invalid email format; invalid PH mobile number (09XXXXXXXXX); birthdate implying age < 15 or > 80; year level inconsistent with enrollment type (e.g., "new" student in 4th year); invalid/unknown program code; future-dated birthdate; academic year format `YYYY-YYYY`; section assigned without program; inconsistent campus/program combination; missing guardian for minor students.
- Required items are assessed separately from optional items; missing data is marked **Unknown**, not silently passed.
- **Every flag must state which rule produced it, in plain language, with guidance on how to fix it** (e.g., "Rule R-07: PSA Birth Certificate is required for New students but has not been verified. Ask the student to submit it or mark the uploaded copy as verified.").
- Validation runs: (a) automatically on record create/update, (b) on demand per record, (c) in batch over all/filtered records with a results summary.
- Record statuses, computed from validation results and requirement checklist: **Complete**, **Incomplete**, **For Verification**, **Flagged**. Status changes are logged.

### 4.4 Alerts and Notifications
- In-app notification center (bell icon with unread count) for all roles.
- Students are notified when: a requirement is verified or rejected, their record is flagged, or their status changes.
- Registrar staff are notified of newly flagged records and new student document uploads.
- Email notifications via SMTP (configurable in .env; log driver fallback so the app works without SMTP).

### 4.5 Student Portal
- Dashboard showing the student's record status badge, progress bar of requirements (e.g., 6 of 9 verified), list of pending/rejected requirements with reasons, upload area, flag explanations, and notifications.

### 4.6 Reports and Decision Support
- **Registrar/admin dashboard** with live counts and Chart.js charts: records by status, flags by rule/category, requirements completion rate by program and campus, trend of flags resolved over time.
- Generated reports (viewable on screen, exportable to PDF and CSV):
  1. Flagged-records report (filterable by rule, program, campus, date range)
  2. Incomplete-requirements report per program/year level
  3. Duplicate-candidates report with side-by-side comparison and a **merge/mark-not-duplicate** action
  4. Validation summary report (counts per rule, detection trends)
  5. Enrollment summary by program, campus, year level, and semester
- Each report has a printable header with the CHMSU name, campus, office ("Office of the University Registrar"), date generated, and generating user.

### 4.7 Administration
- User management (create users for all roles, activate/deactivate, reset password; students linked to their student record).
- Validation rule manager and requirements catalogue manager (see above).
- Audit log viewer (login attempts, record changes, status changes, rule changes).
- One-click database backup (SQL dump download) and documented restore procedure.
- System settings: institution name (default: Carlos Hilado Memorial State University), active academic year and semester, campus list, program list (seed with realistic CHMSU programs, e.g., BS Information Systems, BS Computer Science, BS Education, BS Industrial Technology, BS Fisheries, BS Criminology).

## 5. Security Requirements (all mandatory)

- Passwords hashed with bcrypt; rate-limited login with lockout after 5 failed attempts; session timeout.
- All queries parameterized (no SQL injection); all output escaped (no XSS); CSRF tokens on every form; file-upload validation by MIME type and size; uploaded files stored outside the public web root and served through an authorization check.
- Role checks on every route and every action, server-side.
- No sensitive data in URLs or logs. Comply with the spirit of the Philippine Data Privacy Act (RA 10173): least-privilege access, audit trail, and an admin-visible privacy notice shown to students on first login.

## 6. Seed Data (so the system demonstrably works on first run)

- 1 admin, 2 registrar staff, 3 faculty, and 60 student accounts/records across at least 4 programs, 4 campuses, and all enrollment types.
- The 20+ validation rules and a full requirements catalogue per enrollment type.
- Deliberately seed realistic problem data so validation visibly works out of the box: ~10 records with missing required fields, 3 duplicate pairs, ~8 with format errors, ~15 with pending requirements, and the rest Complete.
- Document all seeded login credentials in the README (e.g., admin@chmsu.edu.ph / password shown in README).

## 7. Quality Bar and Verification (do these before declaring the system done)

1. Run migrations and seeders from scratch and confirm zero errors.
2. Log in as each of the four roles and exercise every module; fix anything broken.
3. Run batch validation and confirm every seeded problem record is flagged by the correct rule with a human-readable explanation, and every clean record is Complete.
4. Confirm a student can upload a document, a registrar can verify it, the checklist and status update, and the student receives the notification.
5. Generate every report and export each to PDF and CSV successfully.
6. Write automated tests for the validation engine (each rule: one passing case, one failing case) and for auth/role enforcement; all tests must pass.
7. Provide: `README.md` (setup + credentials + feature walkthrough), a short **User Manual** (per role), and **Technical Documentation** (architecture, ERD of the database, how to add a new validation rule).

Build the entire system now. Work module by module, but do not stop until every item above is implemented, seeded, tested, and the verification checklist passes.
