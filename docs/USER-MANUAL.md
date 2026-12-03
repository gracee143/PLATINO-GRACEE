# User Manual

**Student Information and Records Management with Requirements Validation System**
Carlos Hilado Memorial State University — Office of the University Registrar

This manual is organised by role. Read *Getting started* first, then the section for your role.

- [Getting started (all users)](#1-getting-started-all-users)
- [Students](#2-students)
- [Faculty](#3-faculty)
- [Registrar staff](#4-registrar-staff)
- [System administrator](#5-system-administrator)
- [Record statuses and what they mean](#6-record-statuses-and-what-they-mean)
- [Troubleshooting](#7-troubleshooting)

---

## 1. Getting started (all users)

### Signing in
1. Open the system address given by the ICT unit in a browser (Chrome, Edge or Firefox).
2. Enter your email and password, then click **Sign in**.
3. If your account uses a temporary password, you are asked to set a new one before continuing.

Password rules: at least 8 characters, with upper-case and lower-case letters and at least one number.

### Account lockout and session timeout
- After **5 wrong passwords** the account is locked for **15 minutes**. An administrator can unlock it sooner.
- You are signed out automatically after **30 minutes without activity**. Save your work before leaving your desk.

### Notifications
The bell at the top right shows unread notifications. Click it to see the latest ones, or open **Notifications** in the menu for the full list. Clicking a notification opens the related page and marks it as read.

### The menu on a computer and on a phone
- **Computer:** the menu is on the left. The button at the top left of the page shrinks it to icons only to give tables more room; click it again to bring the labels back. The system remembers your choice on that browser.
- **Phone or small tablet:** the main pages are in a tab bar at the bottom of the screen. Tap **More** for the full menu.

### Changing your password
Open **My Account** in the menu, fill in *Change password* and save. Other sessions signed in with your account are ended.

### Signing out
Click your name at the top right and choose **Sign out**. Always sign out on shared computers.

---

## 2. Students

### First sign-in: Data Privacy Notice
The first time you sign in you see the university's Data Privacy Notice. Read it, tick the box and click **I Acknowledge** to enter the portal.

### My Requirements (home page)
This page answers three questions.

**What is my record status?** A coloured badge shows Complete, Incomplete, For Verification or Flagged, with a progress bar such as "5 of 7 required documents verified".

**What needs attention?** Each item names the rule, explains the problem and says what to do. For example:

> Rule R-11: Medical Certificate is required for New students but has not been submitted.
> **What to do:** Upload the document from the Requirements section of this portal, or submit the original at the Registrar's Office.

**Which documents have I submitted?** The *My requirements* table lists each requirement as Required or Optional, with its status:

| Status | Meaning | What you do |
|--------|---------|-------------|
| Pending | Not submitted yet | Click **Upload** |
| Submitted | Uploaded, waiting for the registrar | Wait, or click **Replace file** if you uploaded the wrong one |
| Verified | Accepted | Nothing |
| Rejected | Not accepted; the reason is shown in red | Fix the problem and click **Upload again** |

### Uploading a document
1. Click **Upload** beside the requirement (or **Upload document** at the top of the page for the next one due). The *Submit your …* page opens and shows three steps: Choose document, Review file, Registrar verification.
2. **Choose document.** Drag the file into the box or click **Choose file**. Only **PDF, JPG or PNG** files of at most **5 MB** are accepted; anything else is refused with an explanation. Scans should be clear and complete.
3. **Review file.** Check the file name and size, and click **Preview file** to make sure it is the right document. Click **Remove** to pick another.
4. Tick **I checked that this file belongs to me and is the correct requirement**, then click **Submit document**.
5. **Registrar verification.** The page confirms the submission, the status changes to *Submitted* and the Registrar's Office is notified. Submitting is not the same as verified: only the registrar can mark a document Verified.

If a previous copy was rejected, the registrar's reason is shown at the top of the page. A requirement that is already verified cannot be replaced from the portal.

You are notified in the portal and by email when a document is verified or rejected, and whenever your record status changes. Optional documents do not affect your status.

### My Record
Shows the information the registrar has on file for you. Items marked *Not on record* are missing. You cannot edit this page: if something is missing or wrong, contact the Office of the University Registrar. You have the right to access and correct your personal data under RA 10173.

---

## 3. Faculty

Faculty have **read-only** access to students in the programs (and sections) assigned to them by the administrator.

### My Students
- Summary cards show how many of your students are Complete, Incomplete, For Verification and Flagged.
- Search by name or student number, or filter by record status and year level.
- Click a student to see academic information (program, year, section, campus, enrollment) and the status of each requirement.

Personal details (birthdate, address, contact numbers, guardian) and the submitted documents are not shown to faculty. If you need a student assigned to you who is not on your list, ask the administrator to update your program assignments.

---

## 4. Registrar staff

### 4.1 Dashboard
Shows total records and the count in each status, open issues by rule and by category, the percentage of required documents verified per program and campus, and issues detected versus resolved over the last 12 weeks. Click a status card to open the matching list. **Run batch validation** re-checks every record and reports what changed.

### 4.2 Student Records

**Finding records.** Use the search box (name, student number or email) and the filters for program, campus, year level, record status, enrollment type and enrollment status. Click a column heading to sort. Switch on **Archived records** to see archived ones.

**Creating a record.** Click **New record**. Only the enrollment type is mandatory. Leave the student number blank to generate one in the form `CHMSU-YYYY-NNNNN`. Fields you leave empty are saved as Unknown and flagged by the rules that need them. The form warns you about likely problems (for example a badly formatted mobile number) but does not block saving, because the validation engine records and explains the problem instead.

**After saving**, the record is validated immediately and you see the result, for example "Validation result: Flagged with 2 issue(s) to review".

**Editing.** Open the record and click **Edit**. Every change is stored in the History tab with the old value, the new value, who made the change and when.

**Archiving and restoring.** **Archive** hides a record from lists, validation and reports without deleting it. To bring it back, show archived records, open it and click **Restore record**.

**Enrollment status.** Click **Enrollment status** to change it (Pending, Enrolled, Not Enrolled, On Leave, Dropped, Graduated). The change is logged and the student is notified.

### 4.3 The record page

| Tab | What it shows |
|-----|---------------|
| Profile | Personal and academic details, requirement progress, portal account |
| Requirements & Documents | The student's checklist with uploaded files |
| Validation | Open issues, advisories, dismissed and resolved issues, and the rule-by-rule result |
| History | Field-level change history and status changes |

### 4.4 Verifying requirements
In **Requirements & Documents**:

- Click the file name to open the uploaded document.
- **Verify** accepts it. If no file was uploaded (the student presented the original at the counter), you are asked for a remark such as "Original presented at the Registrar's Office".
- **Reject** asks for a reason. The student sees the reason and is asked to upload again.
- **Upload / Replace** uploads a file on the student's behalf.
- The undo arrow removes a verification made by mistake.

The record status updates after each action and the student is notified.

**Document verification screen.** For working through many uploads, open **Document verification** in the menu. The left column is the review queue (oldest first by default), the middle shows the selected file, and the right shows the submission details. Tick the three review checks, then click **Mark verified**; or type a reason and click **Reject**. The next submission opens automatically.

### 4.5 Understanding and resolving flags
Each open issue on the **Validation** tab shows the rule code and name, its severity, a plain-language explanation and **How to fix**.

To resolve an issue, correct the cause: edit the record, or verify, reject or upload the document. The issue closes by itself the next time the record is validated, which happens automatically after every change.

**Dismiss** is only for confirmed false positives and requires a reason, which is kept in the audit trail. A dismissed issue can be reopened.

The right-hand panel lists every active rule with its outcome:

| Outcome | Meaning |
|---------|---------|
| Pass | The record satisfies the rule |
| Fail | The rule found a problem |
| Unknown | The rule could not be checked because information is missing. It is never counted as a pass |
| N/A | The rule does not apply to this record |

### 4.6 Validation & Flags
- **Batch validation:** validate all records, or narrow by program, campus or current status, then read the results summary.
- **Issues list:** all open, dismissed or resolved issues across records, filterable by student, rule, category, severity and campus.
- **Recent validation runs:** who ran validation, when, and how many issues were created and resolved.

### 4.7 Duplicate Review
Each card is a pair of records the duplicate rules believe may be the same student, shown side by side with differing fields highlighted.

- **Merge, keep A / keep B:** the kept record's empty fields are filled from the other, verified documents are carried over, and the other record is archived.
- **Not a duplicate:** both records stay and the pair is no longer flagged against each other. Add a note explaining why (for example "twins").

### 4.8 Importing and exporting

**Export CSV** downloads the records matching the current filters.

**Import CSV:**
1. Click **Import CSV**, then **Download CSV template**.
2. Fill in one student per row. Dates use `YYYY-MM-DD`; program uses its code (for example `BSIS`); campus uses its name.
3. Choose the file and click **Check file (no changes)**. Each row is reported as ready, ready with issues, or rejected, with the reason.
4. Fix rejected rows in the file if needed, then click **Import valid rows**.

Rows are rejected only when they cannot be stored (unknown program code or campus, invalid date, invalid enrollment type, no name). Other problems are imported and flagged so they can be corrected later.

### 4.9 Reports
The four cards at the top show how many records are Complete, Incomplete, For Verification and Flagged right now; clicking **Incomplete** or **Flagged** opens that report. Then choose a tab, set the filters, then **Export PDF** or **Export CSV**. Every export carries the university name, campus, "Office of the University Registrar", the date generated and your name.

| Report | Use it to |
|--------|-----------|
| Flagged Records | List open issues by rule, program, campus and date range |
| Incomplete Requirements | See outstanding documents per program and year level, then **Send reminders** |
| Duplicate Candidates | Print the pairs awaiting review |
| Validation Summary | See detections per rule, the weekly trend and recent runs |
| Enrollment Summary | Count students by program, campus, year level and semester |

Exports contain personal information. Store and share them according to the Data Privacy Act.

### 4.10 Notifying students
- **Remind** on a record page sends that student the list of outstanding requirements, or your own message.
- **Send reminders** on the Incomplete Requirements report notifies every listed student who has a portal account.

### 4.11 Requirements Checklist
Maintains the catalogue of admission and enrollment documents. For each requirement set a code, name and description, **Required** or **Optional**, the enrollment types it applies to, and optionally the programs. Saving updates every student's checklist and re-validates all records. Switch a requirement off rather than deleting it.

### 4.12 Validation Rules
Registrar staff can view the rule catalogue and the number of open issues per rule. Changes are made by the administrator.

---

## 5. System administrator

The administrator can do everything registrar staff can, plus the following. The administration pages are grouped under **Access & audit** in the menu, with four tabs: **Users & roles**, **Audit trail**, **Settings** and **Backup & restore**.

### 5.1 User Accounts
- **New account:** choose the role, enter name and email. A temporary password is shown **once**; give it to the user securely. They must change it at first sign-in.
- **Student accounts** must be linked to a student record. Only records without an account are listed.
- **Faculty accounts** need program assignments. Leave the section blank for all sections of a program.
- **Reset password** issues a new temporary password and signs the user out everywhere.
- **Unlock** clears a lockout. **Deactivate** blocks sign-in immediately without deleting the account.
- The list shows whether each student has acknowledged the privacy notice.

A portal account can also be created from a student's record page (**Profile** tab → *Create portal account*).

### 5.2 Validation Rules
- Switch a rule on or off with the toggle. All records are re-validated straight away.
- **Edit** changes the name, severity, effect on status, explanation and fix guidance.
- **New rule:** pick a check type (for example *Required field(s)*, *Format check (pattern)*, *Conditionally required field(s)*, *Allowed values*), fill in its settings, write the explanation and guidance, and choose the effect on record status.
- **Test against records** shows how many records would fail, with examples, before you save.
- Rules that already have issue history cannot be deleted; disable them instead.

**Effect on status** decides what a failure does: *Flags the record*, *Marks record Incomplete*, *Marks record For Verification*, or *Advisory only*.

### 5.3 Audit Log
Lists sign-ins and failed attempts, lockouts, record changes, status changes, document uploads and views, rule and requirement changes, exports and backups. Filter by action, entity, date or text, and click **Details** for the before and after values.

### 5.4 System Settings
- Institution name, short name, address and office name (used in report headers)
- Active academic year and semester (the year also sets the year in new student numbers)
- The Data Privacy Notice shown to students
- **Campuses**, and **Programs** with their duration and the campuses that offer them. Unticking *Currently offered* marks a program as phased out.

### 5.5 Backup & Restore
- **Download backup (JSON)** before any major change and on a regular schedule.
- **Restore:** choose the JSON file, type `RESTORE`, click **Restore database**. This replaces all current data.
- Copy the `server/uploads` folder as well; document files are not inside the database backup.
- Store backups in a restricted location. They contain personal information.

---

## 6. Record statuses and what they mean

| Status | Meaning | Typical next step |
|--------|---------|-------------------|
| **Complete** | Required information is present and valid, and all required documents are verified | None |
| **For Verification** | Everything is submitted; one or more documents await verification | Registrar verifies the documents |
| **Incomplete** | A required field or required document is missing or was rejected | Student submits; registrar completes the record |
| **Flagged** | A duplicate, format or consistency rule failed | Registrar corrects the record or reviews the duplicate |

When several apply, the most serious wins: Flagged, then Incomplete, then For Verification, then Complete. Advisory items (optional documents) never change the status.

---

## 7. Troubleshooting

| Problem | What to do |
|---------|-----------|
| "Incorrect email or password" | Check Caps Lock and the email. After 5 failures the account locks for 15 minutes |
| "This account is temporarily locked" | Wait 15 minutes or ask the administrator to unlock it |
| "Your session has expired" | Sign in again; sessions end after 30 minutes of inactivity |
| "Security token missing or invalid" | Refresh the page and try again |
| Upload refused: "Only PDF, JPG and PNG files are accepted" | Convert the file to one of those types |
| Upload refused: "File is too large" | Reduce the scan resolution so the file is under 5 MB |
| Upload refused: "The file content does not match its type" | The file is damaged or was renamed from another type; scan or export it again |
| A student cannot see the portal | Check that the student has a portal account linked to their record and that it is active |
| A flag does not go away | Open the Validation tab and follow *How to fix*; the flag clears when the cause is corrected |
| Emails are not arriving | Ask the ICT unit whether the SMTP settings are configured; until then emails are only logged |
