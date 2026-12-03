"""Copy the SIRMS dev database and clone the seeded students up to a target count.

Usage: python -I scale_db.py <source.db> <target.db> <total_students>
Clones get unique student numbers, varied names and birthdates (so they are not
all duplicates of each other), no portal account, and a copy of the source
student's requirement checklist.
"""
import random
import shutil
import sqlite3
import sys

src, dst, total = sys.argv[1], sys.argv[2], int(sys.argv[3])
shutil.copyfile(src, dst)
random.seed(42)

con = sqlite3.connect(dst)
con.row_factory = sqlite3.Row
cur = con.cursor()

students = [dict(r) for r in cur.execute("SELECT * FROM Student WHERE deletedAt IS NULL")]
reqs = {}
for r in cur.execute("SELECT * FROM StudentRequirement"):
    reqs.setdefault(r["studentId"], []).append(dict(r))

need = total - len(students)
if need <= 0:
    print(f"already {len(students)} students")
    sys.exit()

first = ["Juan", "Maria", "Jose", "Ana", "Carlo", "Liza", "Paolo", "Grace", "Miguel", "Rica",
         "Noel", "Joy", "Ramon", "Kristine", "Allan", "Mae", "Dennis", "Camille", "Jerome", "Faith"]
last = ["Reyes", "Cruz", "Bautista", "Ocampo", "Garcia", "Mendoza", "Torres", "Villanueva",
        "Ramos", "Aquino", "Navarro", "Castillo", "Flores", "Dela Cruz", "Gonzales", "Lopez",
        "Santiago", "Rivera", "Pascual", "Domingo"]

stu_cols = [c for c in students[0].keys() if c != "id"]
req_cols = [c for c in next(iter(reqs.values()))[0].keys() if c not in ("id", "studentId")]
next_id = cur.execute("SELECT MAX(id) FROM Student").fetchone()[0] + 1

stu_rows, req_rows = [], []
for i in range(need):
    base = dict(students[i % len(students)])
    sid = next_id + i
    base["studentNumber"] = f"2026-{900000 + i:06d}"
    base["firstName"] = f"{random.choice(first)}{i}"
    base["lastName"] = random.choice(last)
    if base.get("birthdate"):
        y = random.randint(1998, 2008)
        base["birthdate"] = f"{y}-{random.randint(1, 12):02d}-{random.randint(1, 28):02d}"
    if base.get("email"):
        base["email"] = f"clone{i}@example.com"
    base["userId"] = None
    base["mergedIntoId"] = None
    stu_rows.append([sid] + [base[c] for c in stu_cols])
    for r in reqs.get(students[i % len(students)]["id"], []):
        req_rows.append([sid] + [r[c] for c in req_cols])

cur.executemany(
    f"INSERT INTO Student (id, {', '.join(stu_cols)}) VALUES ({', '.join('?' * (len(stu_cols) + 1))})",
    stu_rows,
)
cur.executemany(
    f"INSERT INTO StudentRequirement (studentId, {', '.join(req_cols)}) VALUES ({', '.join('?' * (len(req_cols) + 1))})",
    req_rows,
)
con.commit()
print(cur.execute("SELECT COUNT(*) FROM Student").fetchone()[0], "students,",
      cur.execute("SELECT COUNT(*) FROM StudentRequirement").fetchone()[0], "checklist rows")
con.close()
