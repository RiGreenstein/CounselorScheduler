# Demo for the counseling office

About six minutes. Everything shown uses a made-up school: 2,700 invented students, six counselors, and
a master schedule built from the real 2026–27 course offerings. No real student records are involved.

## Before the meeting

- Open the app and choose **Try the demo school**. (Or run `npm run web` and use a browser.)
- The demo school is the same every time, so the numbers below will match.
- The demo opens as the lead counselor, who sees the whole school. In the lower left, set
  "Lead counselor, viewing" to **Ms. Alvarez** to look at one caseload.

## The walk-through

**1. Home: the size of the problem.**
The screen reads "235 of your 450 students have a schedule problem." Below it, the problems are grouped
in plain words: requested class missing, too few classes, two classes in one block, same class twice,
accommodation not met, 7th block off, wrong level, lunch.

Say: this is one counselor's caseload. Across the school it is 1,350 of 2,700, which is what students
have been reporting.

**2. Fix one student in one click.**
Choose **Fix the next student**. The first student is missing most of their classes. The schedule card on the left
shows blocks 0–7 for both semesters; the right side lists what is wrong and up to three suggested fixes.
Choose **Apply this fix**. The card fills in, the list changes to "Nothing is wrong with this schedule",
and the count in the sidebar drops to 234. **Undo** puts it back.

Say: every suggestion is a schedule that actually works. No block conflicts, a seat is available in each
class, and accommodations are respected.

**3. Make a change by hand.**
The middle of the screen is **Change classes**. Type a course or teacher, or select a free block on the
card to see what fits there. Every class says in words whether it fits, clashes or is full, and its button
says what it will do: **Add**, **Switch to this**, or **Replace** the class it clashes with. The × on a
class removes it. Each change can be undone.

**4. Accommodations.**
On Home, choose **Accommodation not met**, then open a student. The problem names the accommodation and
the class that breaks it. Apply the fix. Scroll down to show where accommodations and counselor notes are
entered.

**5. Fix the whole caseload.**
Open **Auto-schedule**. "My students with problems" is already selected. Choose **Preview new schedules**.
Nothing changes yet: the preview shows how many schedules would change and which requests could not be
placed. Choose **Apply these changes**. The caseload drops to about 35.

Say: what is left needs a person. Two block 4 classes have no A or B lunch assigned, and some requested
courses are full or only meet in a block the student already needs. The preview's "Requests that could
not be placed" list is what to take to whoever builds the master schedule.

**6. Classes.**
Open **Classes**. The top line shows how many classes have more students than seats. Open a course to
see each class with its block, teacher, seats filled and roster.

**7. Getting changes back into Synergy.**
Open **Import and export** and choose **My changes** under "Change list for Synergy". The file lists
each drop and add by student, ready to key in. Synergy stays the official record.

**8. Each counselor sees only their own students.**
Open **Settings** and choose **Show access codes**: one code per counselor, printed and handed out by the
lead. Choose **Sign out**, pick Ms. Alvarez and sign in (in the browser demo the code is filled in; in the
desktop app, type hers from the list). She sees her 450 students and nobody else's. Students → search for
any name from another caseload: nothing.

## Questions that usually come up

- **Where does student data go?** Nowhere. The app never uses the internet. Data lives in one shared
  folder the school chooses. Student records in it are encrypted, and a counselor's access code opens
  only their own caseload. The lead counselor's code opens all of them.
- **What if someone loses their code?** The lead can look it up in Settings. If the lead code is lost,
  the school data has to be imported again, which makes new codes.
- **Can several counselors work at once?** Yes. Each counselor's changes are saved to their own file in
  the shared folder and everyone else sees them within about 15 seconds. To show it, open the app on two
  computers, point both at the same empty shared folder, and choose "Put the demo school in this folder".
- **How does real data get in?** As CSV exports from Synergy: students, classes, schedules, and optionally
  course requests and the athletic roster. Column names do not need to match.
- **What does it need from the office?** See "Questions to settle with the counseling office" in the
  [README](../README.md).
