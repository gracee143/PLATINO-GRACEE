# Student Information and Records Management with Requirements Validation System

**Carlos Hilado Memorial State University (CHMSU)** — Office of the University Registrar

A web-based system that centralizes student records, automatically validates them against documented admission and enrollment requirements, explains every flagged problem in plain language, tracks record status, notifies students and staff, gives students a portal for pending requirements, and produces decision-support reports.

- **Backend:** Node.js + Express REST API, Prisma ORM, SQLite
- **Frontend:** React 18 + Vite, React Router, Bootstrap 5, Chart.js
- **Design:** the interface uses the CHMSU green and gold (deep-green navigation with a gold marker for the current page), the Public Sans typeface, consistent status pills with icons, and accessible focus states, building on the project's original Figma mockup. It includes the mockup's three-step document upload page for students, the tabbed **Access & audit** administration area, a sidebar that collapses to icons, and bottom tabs on phones
- **Docs:** [User Manual](docs/USER-MANUAL.md) · [Technical Documentation](docs/TECHNICAL-DOCUMENTATION.md) · [Integration, Security and Non-Functional Requirements (Word)](docs/SIRMS-Integration-Security-NFR.docx)

---

## 1. Requirements

- **Node.js 20 or newer** (includes npm). Check with `node --version`.
- Windows, macOS or Linux. No database server is needed; SQLite is a file.
- Internet access for the first `npm install`.

## 2. Setup (three commands)

Open a terminal in the project folder and run:

```bash
npm install      # installs everything and creates server/.env automatically
npm run seed     # creates the database and loads the demo data
npm run dev      # starts the API (port 4000) and the web app (port 5173)
```

Then open **http://localhost:5173** in your browser.

`npm run seed` can be run again at any time to reset the database to the demo data. It deletes all current data and the files in `server/uploads`.

### Single-port (production-style) run

```bash
npm run build    # builds the React app into client/dist
npm start        # the API serves the built app at http://localhost:4000
```

## 3. Demo accounts

| Role | Email | Password |
|------|-------|----------|
| System Administrator | `admin@chmsu.edu.ph` | `Admin@2026` |
| Registrar Staff | `registrar@chmsu.edu.ph` | `Registrar@2026` |
| Registrar Staff | `registrar2@chmsu.edu.ph` | `Registrar@2026` |
| Faculty (BSIS, BSCS) | `faculty1@chmsu.edu.ph` | `Faculty@2026` |
| Faculty (BEED, BSED) | `faculty2@chmsu.edu.ph` | `Faculty@2026` |
| Faculty (BSCRIM, BSF section 2A) | `faculty3@chmsu.edu.ph` | `Faculty@2026` |

All 60 seeded students have portal accounts with the password **`Student@2026`**. Four are set up to show each record status:

| Student | Email | Record status | Why |
|---------|-------|---------------|-----|
| Maria Santos | `maria.santos@student.chmsu.edu.ph` | Complete | Everything verified |
| Andrea Ledesma | `andrea.ledesma@student.chmsu.edu.ph` | Incomplete | Form 138 and Medical Certificate not submitted |
| Joshua Gonzaga | `joshua.gonzaga@student.chmsu.edu.ph` | For Verification | Two uploaded documents waiting for the registrar |
| Mark Anthony Tan | `mark.tan@student.chmsu.edu.ph` | Flagged | Email address in an invalid format |

The other student logins are listed in **User Accounts** when signed in as the administrator. Students see the Data Privacy Notice at first sign-in and must acknowledge it.

> These are demo credentials. Change every password (or re-create the accounts) before using the system with real data.

## 4. What the seed data contains

- 4 campuses (Talisay, Alijis, Fortune Towne, Binalbagan), 9 programs (one phased out), 14 requirements, **30 validation rules**
- 60 student records across all four enrollment types, seeded with deliberate problems so validation is visible on first run:

| Group | Records | Result after validation |
|-------|---------|-------------------------|
| Clean records | 18 | Complete |
| Missing required fields (birthdate, contact, email, address, sex, guardian of a minor, previous school, term) | 10 | Incomplete |
| Missing or rejected required documents | 8 | Incomplete |
| Documents uploaded but not yet verified | 7 | For Verification |
| Three duplicate pairs (same student number; same name and birthdate; similar name and same birthdate) | 6 | Flagged |
| Format and consistency errors (invalid email, mobile number, future birthdate, age 13, bad academic year, new student in 4th year, year level beyond program length, phased-out program, section without program, program not offered at campus) | 11 | Flagged |

Uploaded documents in the seed are placeholder PDFs marked "sample document". Campus/program offerings are sample data that the administrator can edit in **System Settings**.

## 5. Feature walkthrough

Try these in order to see every module.

1. **Dashboard** (registrar or admin). Counts by status, open issues by rule and category, required-document completion by program and campus, and the detected-versus-resolved trend. Click **Run batch validation** for a results summary.
2. **Student Records.** Search, filter by program, campus, year level and status, sort and page. Open a record to see four tabs: Profile, Requirements & Documents, Validation, History.
3. **Validation tab.** Each open issue names the rule that produced it, explains the problem and says how to fix it. The right-hand list shows every rule as Pass, Fail, Unknown or N/A. Missing data is shown as **Unknown**, never as a pass.
4. **Fix a flag.** Open Mark Anthony Tan, click **Edit**, correct the email to `mark.tan@gmail.com` and save. The flag resolves by itself, the status becomes Complete, and the change appears in History with the old and new values.
5. **Document workflow.** Sign in as Andrea Ledesma, acknowledge the privacy notice and upload a PDF for each pending requirement. Her status moves to For Verification. Sign in as the registrar: the bell shows the new uploads. Open her record, go to Requirements & Documents and click **Verify** (or **Reject** with a reason). She is notified and her status becomes Complete.
6. **Document verification.** A review queue of every submitted document: pick a submission, read the file beside its details, tick the review checklist, then **Mark verified** or **Reject** with a reason.
7. **Duplicate Review.** Three candidate pairs are shown side by side with differing fields highlighted. Choose **Merge** (keep A or B) or **Not a duplicate**.
8. **Reports.** Five reports, each viewable on screen and exportable to **PDF** and **CSV** with the CHMSU header, office, generation date and user: Flagged Records, Incomplete Requirements, Duplicate Candidates, Validation Summary, Enrollment Summary.
9. **CSV import/export.** In Student Records choose **Import CSV**, download the template, then **Check file** for per-row feedback before **Import valid rows**.
10. **Validation Rules** (admin). Enable or disable a rule, edit its message, or create a new rule from a check type. **Test against records** shows how many records would fail before you save.
11. **Requirements Checklist.** Add a requirement, mark it Required or Optional, and scope it to enrollment types and programs. Student checklists update immediately.
12. **Administration** (admin). User Accounts (create, deactivate, reset password, unlock, link students, assign faculty), Audit Log, System Settings, Backup & Restore.
13. **Faculty.** Sign in as `faculty1` to see the read-only list limited to assigned programs, with no personal details or documents.

## 6. Running the tests

```bash
npm test
```

Automated tests run against a separate throwaway database (`server/prisma/test.db`); your working data is not touched. They cover:

- every one of the 30 validation rules with one passing and one failing case
- every seeded problem record being flagged by the expected rule, and every clean record being Complete
- a 200-record de-identified seeded-error accuracy, precision, and recall evaluation (Proposal Objective 6)
- sign-in, lockout after 5 failed attempts, logout auditing, session invalidation, the CSRF token check, gzip compression, database health check, and role enforcement for all four roles
- the upload → verify → status → notification workflow, background batch validation jobs, filtered verification queue, bulk notifications, CSV import/export (including privacy-safe faculty roster export), duplicates, rules, all five reports in JSON/CSV/PDF, audit log export, system status, and backup/restore

## 7. Configuration

`server/.env` is created from [server/.env.example](server/.env.example) on first install. The main settings:

| Setting | Default | Purpose |
|---------|---------|---------|
| `DATABASE_URL` | `file:./dev.db` | SQLite file inside `server/prisma/` |
| `PORT` | `4000` | API port |
| `JWT_SECRET` | random | Signs session tokens |
| `SESSION_TIMEOUT_MINUTES` | `30` | Sign-out after inactivity |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_LOCK_MINUTES` | `5` / `15` | Account lockout |
| `MAX_UPLOAD_MB` | `5` | Maximum document size |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | empty | Email delivery |
| `COOKIE_SECURE` | not set | Set to `true` when the site is served over HTTPS |

**Email.** While `SMTP_HOST` is empty, emails are not sent; each one is recorded in `server/logs/mail.log` (recipient masked) so the system works without a mail server. Fill in the SMTP settings to send real email.

## 8. Backup and restore

- **Backup:** sign in as administrator → **Backup & Restore** → *Download backup (JSON)* or *Download SQL dump*.
- **Restore in the app:** same page → choose the `.json` file → type `RESTORE` → *Restore database*.
- **Restore from the command line:** `npm run restore -- path/to/chmsu-sirms-backup.json`
- Uploaded documents live in `server/uploads` and are not inside the database backup. Copy that folder together with the backup file.

Restoring replaces all current data. If a restore fails, nothing is changed.

## 9. Moving from SQLite to MySQL or PostgreSQL

All database access goes through Prisma and no SQLite-specific SQL is used, so the switch is small:

1. In [server/prisma/schema.prisma](server/prisma/schema.prisma) change `provider = "sqlite"` to `"mysql"` or `"postgresql"`.
2. Set `DATABASE_URL` in `server/.env`, for example `mysql://user:password@127.0.0.1:3306/sirms`.
3. Delete `server/prisma/migrations` and run `npx prisma migrate dev --name init` inside `server/` to generate migrations for the new database.
4. Run `npm run seed`, or restore a JSON backup taken from the SQLite version.

See the technical documentation for two details to check after switching (case-sensitive search on PostgreSQL, and the SQL dump format).

## 10. Project structure

```
├─ client/                React app (Vite)
│  └─ src/pages/          One file per screen
├─ server/
│  ├─ prisma/             schema.prisma, migrations, seed entry point
│  ├─ src/validation/     Validation engine and rule types
│  ├─ src/routes/         REST API endpoints
│  ├─ src/services/       Records, checklist, duplicates, reports, dashboard
│  ├─ src/seed/           Demo data
│  └─ tests/              Automated tests
└─ docs/                  User manual and technical documentation
```

## 11. Known limitations

- `npm audit` reports 3 high-severity findings, all from one package (`deepmerge-ts`) used by the Prisma command-line tool's config loader. That code runs when you execute `prisma` commands (migrate, generate), not while the application serves requests. Clearing them requires a breaking Prisma major upgrade, so it was left as is. No other dependency is flagged.
- Program-to-campus offerings and the requirements list are sample data and should be reviewed by the Registrar's Office before real use.
- Email delivery was verified only with the log fallback, not against a live SMTP server.
- Full scalability (S1–S3), response compression, immutable static asset caching, route-level code splitting, database health checks, and mobile/WCAG touch-target improvements are now implemented; deployment-side controls (HTTPS, disk/backup encryption, scheduled backups, and DPO governance) are tracked in [Technical Documentation sections 13 to 15](docs/TECHNICAL-DOCUMENTATION.md#13-system-integration).
