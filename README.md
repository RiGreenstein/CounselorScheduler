# Counselor Scheduler

A desktop app for a high school counseling office. It finds every problem in every student's schedule,
offers a valid fix in one click, and can build schedules from course requests.

Built for a school of about 2,700 students with blocks 0–7, A and B lunch on block 4, optional 7th block
off for athletes, and accommodations. The course rules come from the 2026–27 course offerings sheet.

## Try it

```
npm install
npm run web      # opens in a browser with a made-up school of 2,700 students; nothing is saved
npm run dev      # the desktop app
```

The demo click-path for a pitch is in [docs/DEMO.md](docs/DEMO.md).

## How it works

- **Problems, not reports.** Each student's schedule is checked against the rules in
  [src/core/rules.ts](src/core/rules.ts): two classes in one block, the same class twice, too few classes,
  a missing required class, a requested class that is missing, wrong level, lunch, 7th block off, and
  accommodations. Errors are "problems". Warnings are "to check" and never count as a problem.
- **One search does both jobs.** [src/core/solver.ts](src/core/solver.ts) finds a conflict-free set of
  classes for one student. One-click fixes run it for a single student; Auto-schedule runs it for many.
- **Synergy stays the system of record.** Data comes in as CSV files and changes go back out as a change
  list (student, drop, add) for a counselor to key into Synergy.
- **No server and no database.** Counselors open one shared school folder. Each counselor's changes go
  to their own files, one line per change, so shared drives and sync tools never conflict. Every app
  re-reads the folder every 15 seconds. If two counselors take the last seat at once, the class shows as
  over its seat limit for both.
- **Each counselor sees only their own students.** An import creates one access code per counselor and
  one for the lead counselor (Settings → Access codes, shown to the lead only). Student records are
  encrypted with those codes ([src/core/vault.ts](src/core/vault.ts): PBKDF2 and AES-GCM from the
  platform's WebCrypto), so a counselor's code opens only their caseload even though every file sits in
  the same folder. The lead code opens every caseload and is the only one that can import data or change
  rules. Seat counts per class are shared between counselors; names are not.
  - `school.json`: courses, classes, counselor names. No students.
  - `caseloads/<counselor>.enc`: that counselor's students, requests and schedules, encrypted.
  - `changes/<import id>/<caseload>/<who>-<device>.jsonl`: changes, each line encrypted.
  - `seats/<counselor>.json`: how many seats that caseload holds in each class.
  - `keys.json`: every counselor's code, encrypted with the lead code.
- **Student data stays put.** The app makes no network requests (they are blocked in
  [src/main/index.ts](src/main/index.ts)) and reads and writes only inside the folder the user picked.
- **Limits to know.** A lost lead code cannot be recovered: import the data again to get new codes. The
  codes keep counselors out of each other's caseloads; they are not a replacement for keeping the folder
  on storage the school controls. A "keep apart" accommodation between students of two different
  counselors can only be checked by the lead.

## Importing real data

Sign in as the lead counselor, then Import and export → choose the CSV files for students, classes and schedules (course requests and the
athletic roster are optional). Column names do not have to match: the app guesses the matching and lets
you correct it. Blank templates are in [docs/import-templates](docs/import-templates).

Course rules live in [data/catalog-2026-27.json](data/catalog-2026-27.json). Course codes in the import
that are not in that file are still imported, but without grade or requirement rules until they are added.

## Building installers

```
npm test         # rules, solver, change log, CSV, demo school, encryption
npm run smoke    # launches the real app: sign-in, one fix, and that nothing on disk is readable
npm run dist     # installers for the system you are on, in dist/
```

Windows produces an installer and a portable `.exe` that runs without installing. macOS (`.dmg`) and Linux
(`.AppImage`, `.deb`) must be built on those systems: pushing a version tag (`v0.2.0`) to GitHub runs the "Build installers"
workflow, which builds all three and attaches them to a Release.

The installers are not code-signed, so Windows and macOS show a warning the first time the app is opened.

## Questions to settle with the counseling office

- Sample Synergy exports for students, classes, schedules and course requests, to confirm column names
  and match course codes to the catalog.
- Fewest and most classes allowed per grade, and who may take block 0.
- Which accommodations affect scheduling. The app currently supports: block not available, required
  lunch, teacher to avoid, required teacher, required class section, and keep apart from another student.
- How A or B lunch is assigned to a block 4 class.
- Whether district computers allow an unsigned app.
- Which shared drive the school folder should live on, so IEP and 504 information stays on approved storage.

## Not in this version

Building the master schedule itself, a student-facing portal, writing into Synergy directly, Excel files
(CSV only), prerequisite checks (they need transcripts), room or mobility accommodations, and an in-app
editor for course rules.
