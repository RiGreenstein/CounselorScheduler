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
- **No server and no database.** Counselors open one shared school folder:
  - `snapshot.json` holds the imported school data and is written only by an import.
  - `changes/<import id>/<counselor>.jsonl` holds each counselor's changes, one line per change. Only one
    person ever writes each file, so shared drives and sync tools never conflict.
  - Every app replays all change files in time order and re-reads the folder every 15 seconds.
  - If two counselors take the last seat at once, the class shows as over its seat limit for both.
- **Student data stays put.** The app makes no network requests (they are blocked in
  [src/main/index.ts](src/main/index.ts)), has no accounts, and reads and writes only inside the folder the
  user picked. Who can see student data is decided by who can open that folder.

## Importing real data

Import and export → choose the CSV files for students, classes and schedules (course requests and the
athletic roster are optional). Column names do not have to match: the app guesses the matching and lets
you correct it. Blank templates are in [docs/import-templates](docs/import-templates).

Course rules live in [data/catalog-2026-27.json](data/catalog-2026-27.json). Course codes in the import
that are not in that file are still imported, but without grade or requirement rules until they are added.

## Building installers

```
npm test         # rules, solver, change log, CSV, demo school
npm run smoke    # launches the real app against a temporary folder and clicks through a fix
npm run dist     # installers for the system you are on, in dist/
```

Windows produces an installer and a portable `.exe` that runs without installing. macOS (`.dmg`) and Linux
(`.AppImage`, `.deb`) must be built on those systems: push this folder to GitHub and run the
"Build installers" workflow from the Actions tab, which builds all three.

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
