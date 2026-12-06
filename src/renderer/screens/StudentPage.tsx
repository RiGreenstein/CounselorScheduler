import './StudentPage.css'
import { useEffect, useMemo, useState } from 'react'
import { courseTitle, fillOf, sectionsOf, semsOf, slotsOf, studentName, type State } from '../../core/changelog'
import { BLOCKS, LUNCH_BLOCK, OFF7, SEMS, type Accommodation, type Issue, type Lunch, type Op, type OpBody, type Section, type Student, type Term } from '../../core/model'
import { fixToOps, suggestFixes } from '../../core/solver'
import { commit, go, isProblem, myStudents, useStore } from '../store'
import { Icon, ORDINAL, PageHead } from '../ui'
import { useScrollTop, worstFirst } from './Students'

const termName = (t: Term) => (t === 'Year' ? 'All year' : t === 'S1' ? 'Semester 1' : 'Semester 2')
const where = (s: Section) => `block ${s.block}` + (s.term === 'Year' ? '' : `, ${termName(s.term).toLowerCase()}`)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export default function StudentPage() {
  const store = useStore()
  const id = store.route.student
  const student = id ? store.state?.students.get(id) : undefined
  if (!store.state || !student) {
    return (
      <div className="page">
        <PageHead title="Student not found" />
        <div className="panel empty">
          <p>No student has the ID {id ?? '(none)'}. They may have been removed in a newer import.</p>
          <p>
            <button className="btn quiet" onClick={() => go({ screen: 'students' })}>
              Back to students
            </button>
          </p>
        </div>
      </div>
    )
  }
  // Keyed so the selected class and half-typed forms reset when moving to another student.
  return <StudentView key={student.id} state={store.state} student={student} />
}

type Selection = { kind: 'class'; section: string } | { kind: 'slot'; block: number } | null

/** What the class picker is showing. The schedule card sets it; so do the picker's own controls. */
interface Filter {
  q: string
  /** '' = any block */
  block: string
  fits: boolean
  /** The card cell that set this filter, so it stays highlighted. */
  sel: Selection
}
const NO_FILTER: Filter = { q: '', block: '', fits: false, sel: null }

function StudentView({ state, student }: { state: State; student: Student }) {
  useScrollTop()
  const store = useStore()
  const id = student.id
  const name = studentName(student)
  const issues = worstFirst(store.issues.get(id) ?? [])
  const problems = issues.filter((i) => i.severity === 'error').length
  const secs = sectionsOf(state, id)
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const [openFix, setOpenFix] = useState(0)
  const sel = filter.sel
  const title = (code: string) => courseTitle(state, code)

  const fixes = useMemo(() => (issues.length ? suggestFixes(state, id, 3) : []), [state, id, store.ops.length, issues.length])
  const shownFix = Math.min(openFix, Math.max(fixes.length - 1, 0))

  // Next problem student on my caseload, in name order, wrapping around.
  const nextId = useMemo(() => {
    const key = (s: Student) => `${s.last}\u0000${s.first}\u0000${s.id}`
    const todo = myStudents()
      .filter((sid) => sid !== id && isProblem(store.issues.get(sid)))
      .map((sid) => state.students.get(sid)!)
      .sort((a, b) => key(a).localeCompare(key(b)))
    return (todo.find((s) => key(s).localeCompare(key(student)) > 0) ?? todo[0])?.id
  }, [state, store.issues, store.me, id])

  // Worst issue severity per section, for the icon on the card. Issues are already errors-first.
  const flagged = new Map<string, 'error' | 'warn'>()
  for (const i of issues) if (i.section && !flagged.has(i.section)) flagged.set(i.section, i.severity)

  const cell = (block: number, items: Section[], span: boolean, key: string) => {
    if (!items.length) {
      const on = sel?.kind === 'slot' && sel.block === block
      return (
        <div key={key} className={span ? 'slot span' : 'slot'}>
          <button
            className={on ? 'slot-free selected' : 'slot-free'}
            aria-pressed={on}
            aria-label={`Block ${block} is free. Show classes in this block.`}
            onClick={() => setFilter(on ? { ...NO_FILTER, fits: filter.fits } : { q: '', block: String(block), fits: filter.fits, sel: { kind: 'slot', block } })}
          >
            Free
          </button>
        </div>
      )
    }
    return (
      <div key={key} className={'slot' + (span ? ' span' : '') + (items.length > 1 ? ' conflict' : '')}>
        {items.length > 1 && (
          <div className="slot-flag">
            <Icon kind="error" title="Conflict" /> {items.length} classes at the same time
          </div>
        )}
        {items.map((s) => {
          const flag = flagged.get(s.id)
          const fill = fillOf(state, s.id)
          const on = sel?.kind === 'class' && sel.section === s.id
          const placeholder = state.courses.get(s.course)?.placeholder
          return (
            <div key={s.id} className={on ? 'slot-item selected' : 'slot-item'}>
              <button
                className="slot-class"
                aria-pressed={on}
                aria-label={`${title(s.course)}. Show other classes of this course.`}
                onClick={() => setFilter(on ? { ...NO_FILTER, fits: filter.fits } : { q: title(s.course), block: '', fits: filter.fits, sel: { kind: 'class', section: s.id } })}
              >
                <span className="slot-title">
                  {flag && <Icon kind={flag} />}
                  {title(s.course)}
                </span>
                <span className="slot-meta">
                  {placeholder ? 'No class this block' : `${s.teacher}, room ${s.room}`}
                  {s.block === LUNCH_BLOCK && s.lunch ? `, ${s.lunch} lunch` : ''}
                </span>
                {fill > s.cap && (
                  <span className="tag warn">
                    <Icon kind="warn" /> {fill} of {s.cap} seats
                  </span>
                )}
              </button>
              <button
                className="slot-remove no-print"
                aria-label={`Remove ${title(s.course)}`}
                title="Remove this class"
                onClick={() => {
                  commit([{ type: 'drop', student: id, section: s.id }], `Removed ${title(s.course)}`)
                  if (on) setFilter({ ...NO_FILTER, fits: filter.fits })
                }}
              >
                <svg viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="page student">
      <PageHead
        title={name}
        sub={
          <>
            {ORDINAL[student.grade]} grade. ID {id}. Counselor: {student.counselor || 'none'}.
            {(student.athlete.length > 0 || student.accommodations.length > 0) && (
              <span className="row student-tags">
                {student.athlete.length > 0 && (
                  <span className="tag">Athlete, {student.athlete.length === 2 ? 'both semesters' : termName(student.athlete[0]).toLowerCase()}</span>
                )}
                {student.accommodations.length > 0 && <span className="tag">{plural(student.accommodations.length, 'accommodation', 'accommodations')}</span>}
              </span>
            )}
          </>
        }
      >
        <button className="btn" disabled={!nextId} onClick={() => nextId && go({ screen: 'student', student: nextId })}>
          {nextId ? 'Next student to fix' : 'No more students to fix'}
        </button>
        <button className="btn" onClick={() => window.print()}>
          Print schedule
        </button>
      </PageHead>

      <div className="student-layout">
        <div className="student-col">
          <section className="card" aria-label="Schedule">
            <div className="card-grid">
              <div className="card-head">Block</div>
              <div className="card-head">Semester 1</div>
              <div className="card-head">Semester 2</div>
              {BLOCKS.map((block) => {
                const here = secs.filter((s) => s.block === block)
                const split = here.some((s) => s.term !== 'Year')
                return [
                  <div key={`n${block}`} className="card-num" aria-label={`Block ${block}`}>
                    {block}
                  </div>,
                  ...(split
                    ? SEMS.map((sem) => cell(block, here.filter((s) => s.term === 'Year' || s.term === sem), false, `${block}${sem}`))
                    : [cell(block, here, true, `${block}`)])
                ]
              })}
            </div>
          </section>
          <div className="student-col no-print">
            <Requests state={state} student={student} secs={secs} />
            <Accommodations state={state} student={student} secs={secs} />
          </div>
        </div>

        <Picker state={state} student={student} secs={secs} filter={filter} setFilter={setFilter} version={store.ops.length} />

        <div className="student-side no-print">
          {issues.length === 0 ? (
            <div className="panel row">
              <Icon kind="ok" /> <strong>Nothing is wrong with this schedule.</strong>
            </div>
          ) : (
            <>
              <section className="panel stack">
                <h2>Suggested fixes</h2>
                {fixes.length === 0 ? (
                  <Stuck state={state} issues={issues} />
                ) : (
                  fixes.map((fix, n) =>
                    n !== shownFix ? (
                      <button key={n} className="btn fix-more" aria-expanded={false} onClick={() => setOpenFix(n)}>
                        Another option: {plural(fix.summary.length, 'change', 'changes')}
                        {fix.issuesAfter ? `, leaves ${fix.issuesAfter} to look at` : ''}
                      </button>
                    ) : (
                      <div key={n} className="fix stack">
                        <ul>
                          {fix.summary.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                        {fix.unplaced.length > 0 && <p className="muted">Still no room for {fix.unplaced.map(title).join(', ')}.</p>}
                        <div className="row spread">
                          <span className={fix.issuesAfter ? 'tag warn' : 'tag ok'}>
                            <Icon kind={fix.issuesAfter ? 'warn' : 'ok'} />
                            {fix.issuesAfter ? `Leaves ${plural(fix.issuesAfter, 'thing', 'things')} to look at` : 'Fixes everything'}
                          </span>
                          <button
                            className="btn primary"
                            onClick={() => {
                              setOpenFix(0)
                              commit(fixToOps(fix), `Schedule updated for ${name}`)
                            }}
                          >
                            Apply this fix
                          </button>
                        </div>
                      </div>
                    )
                  )
                )}
              </section>

              <section className="panel stack">
                <h2>{problems ? plural(problems, 'problem', 'problems') : 'To check'}</h2>
                <ul className="issue-list">
                  {issues.map((i, n) => (
                    <li key={n}>
                      <Icon kind={i.severity} /> <span>{i.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
          <section className="panel stack">
            <h2>Counselor note</h2>
            {/* Keyed by the saved note so Undo and other counselors' edits show up. */}
            <textarea
              key={student.note ?? ''}
              aria-label="Counselor note"
              defaultValue={student.note ?? ''}
              placeholder="Anything the next person should know about this schedule"
              onBlur={(e) => {
                if (e.target.value !== (student.note ?? '')) commit([{ type: 'note', student: id, note: e.target.value }], 'Note saved')
              }}
            />
          </section>
          <History state={state} ops={store.ops} id={id} />
        </div>
      </div>
    </div>
  )
}

/** Shown when there are issues but the solver has nothing to offer. */
function Stuck({ state, issues }: { state: State; issues: Issue[] }) {
  const why = new Set<string>()
  for (const i of issues) {
    if (i.type === 'notScheduled' && i.course) {
      const all = state.sectionsByCourse.get(i.course) ?? []
      const title = courseTitle(state, i.course)
      if (!all.length) why.add(`${title} has no sections in the master schedule.`)
      else if (all.every((s) => fillOf(state, s.id) >= s.cap)) why.add(`Every section of ${title} is full.`)
      else why.add(`No open section of ${title} fits around the other classes.`)
    } else if (i.type === 'lunch') {
      why.add('A block 4 class is missing its A or B lunch. Set it in the master schedule, or switch the student to another section.')
    }
  }
  return (
    <>
      <p>
        <strong>No automatic fix.</strong> {issues.some((i) => i.severity === 'error') ? 'A counselor needs to decide what to do here.' : 'These are only things to double-check.'}
      </p>
      {why.size > 0 && (
        <ul>
          {[...why].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Why this student should not be put in a section even if the time is free. Mirrors the solver's hard limits. */
function whyNot(state: State, student: Student, s: Section): string | undefined {
  const course = state.courses.get(s.course)
  if (s.course === OFF7 && semsOf(s.term).some((sem) => !student.athlete.includes(sem))) return 'Not on the athletic roster'
  for (const a of student.accommodations) {
    if (a.type === 'blockUnavailable' && a.block === s.block && !course?.placeholder) return `Accommodation: no classes in block ${a.block}`
    if (a.type === 'lunch' && s.block === LUNCH_BLOCK && s.lunch && s.lunch !== a.lunch) return `Accommodation: needs ${a.lunch} lunch`
    if (a.type === 'teacherAvoid' && a.teacher === s.teacher) return `Accommodation: avoid ${a.teacher}`
    if (a.type === 'teacherRequired' && a.course === s.course && a.teacher !== s.teacher) return `Accommodation: needs ${a.teacher} for this course`
    if (a.type === 'pinSection') {
      const pin = state.sections.get(a.section)
      if (pin && pin.course === s.course && pin.id !== s.id) return `Accommodation: must be in the block ${pin.block} class`
    }
    if (a.type === 'keepApart' && state.roster.get(s.id)?.has(a.student)) {
      const other = state.students.get(a.student)
      return `Accommodation: keep apart from ${other ? studentName(other) : a.student}`
    }
  }
  if (course && !course.placeholder && !course.grades.includes(student.grade)) return `Not open to ${ORDINAL[student.grade]} graders`
  return undefined
}

interface PickRow {
  s: Section
  /** 0 fits, 1 clashes or breaks a rule, 2 full, 3 already on the schedule */
  rank: number
  status: string
  /** Button text; empty when there is nothing to do. */
  label: string
  /** Classes the button removes before adding this one. */
  drops: Section[]
  /** Toast shown after the change. */
  done: string
}

function pickRow(state: State, student: Student, secs: Section[], s: Section): PickRow {
  const title = (code: string) => courseTitle(state, code)
  const fill = fillOf(state, s.id)
  const seats = state.courses.get(s.course)?.placeholder ? '' : ` ${fill} of ${s.cap} seats.`
  if (secs.some((x) => x.id === s.id)) return { s, rank: 3, status: `Already on the schedule.${seats}`, label: '', drops: [], done: '' }

  const same = secs.find((x) => x.course === s.course)
  const slots = slotsOf(s)
  const clashes = secs.filter((x) => x.id !== same?.id && slotsOf(x).some((k) => slots.includes(k)))
  const full = fill >= s.cap
  const reason = whyNot(state, student, s)
  const names = clashes.map((c) => title(c.course)).join(' and ')

  const parts: string[] = []
  if (reason) parts.push(reason)
  if (clashes.length) parts.push(`Clashes with ${clashes.map((c) => `${title(c.course)} (block ${c.block})`).join(' and ')}`)
  if (full) parts.push('Full')
  if (!parts.length) parts.push('Fits')

  let label = same ? (clashes.length ? `Switch and replace ${names}` : full ? 'Switch' : 'Switch to this') : clashes.length ? `Replace ${names}` : 'Add'
  if (full) label += ' anyway (full)'
  else if (reason) label += ' anyway'

  return {
    s,
    rank: full ? 2 : clashes.length || reason ? 1 : 0,
    status: `${parts.join('. ')}.${seats}`,
    label,
    drops: same ? [same, ...clashes] : clashes,
    done: same ? `Moved ${title(s.course)} to ${where(s)}` : clashes.length ? `Replaced ${names} with ${title(s.course)}` : `Added ${title(s.course)} in ${where(s)}`
  }
}

/** The one place to change classes by hand: search, pick a block, see why each class does or does not fit, act in one click. */
function Picker({
  state,
  student,
  secs,
  filter,
  setFilter,
  version
}: {
  state: State
  student: Student
  secs: Section[]
  filter: Filter
  setFilter: (f: Filter) => void
  /** Changes whenever the schedule does, so the list recomputes. */
  version: number
}) {
  const id = student.id
  const [limit, setLimit] = useState(60)
  useEffect(() => setLimit(60), [filter.q, filter.block, filter.fits])
  const title = (code: string) => courseTitle(state, code)
  const flat = filter.block !== ''
  const picked = filter.sel?.kind === 'class' ? state.sections.get(filter.sel.section)?.course : undefined

  const { groups, total, browsing } = useMemo(() => {
    const held = new Set(secs.map((s) => s.course))
    const missing = (state.requests.get(id) ?? []).filter((r) => !r.alt && !held.has(r.course)).map((r) => r.course)
    const q = filter.q.trim().toLowerCase()
    const block = filter.block === '' ? null : Number(filter.block)
    const browsing = !q && block === null

    let pool: Section[]
    if (browsing) pool = missing.flatMap((c) => state.sectionsByCourse.get(c) ?? [])
    else
      pool = state.snap.sections.filter((s) => {
        if (block !== null && s.block !== block) return false
        if (picked) return s.course === picked // came from the card: exactly that course
        return !q || title(s.course).toLowerCase().includes(q) || s.course.toLowerCase().includes(q) || s.teacher.toLowerCase().includes(q)
      })

    let rows = pool.map((s) => pickRow(state, student, secs, s))
    if (filter.fits) rows = rows.filter((r) => r.rank === 0)
    const wanted = (r: PickRow) => (missing.includes(r.s.course) ? 0 : 1)
    rows.sort(
      (a, b) =>
        (flat ? wanted(a) - wanted(b) : 0) ||
        a.rank - b.rank ||
        a.s.block - b.s.block ||
        a.s.term.localeCompare(b.s.term) ||
        title(a.s.course).localeCompare(title(b.s.course))
    )

    // One flat list when a block is chosen; otherwise one group per course, requested-and-missing courses first.
    const groups: { code: string; requested: boolean; rows: PickRow[] }[] = []
    if (flat) groups.push({ code: '', requested: false, rows })
    else {
      const byCourse = new Map<string, PickRow[]>()
      if (browsing && !filter.fits) for (const c of missing) byCourse.set(c, [])
      for (const r of rows) {
        const list = byCourse.get(r.s.course)
        if (list) list.push(r)
        else byCourse.set(r.s.course, [r])
      }
      for (const [code, list] of byCourse) groups.push({ code, requested: missing.includes(code), rows: list })
      groups.sort((a, b) => Number(b.requested) - Number(a.requested) || (a.rows[0]?.rank ?? 9) - (b.rows[0]?.rank ?? 9))
    }
    return { groups, total: rows.length, browsing }
  }, [state, version, id, filter.q, filter.block, filter.fits, picked])

  const act = (r: PickRow) =>
    commit([...r.drops.map((d): OpBody => ({ type: 'drop', student: id, section: d.id })), { type: 'enroll', student: id, section: r.s.id }], r.done)

  let left = limit
  const active = filter.q !== '' || filter.block !== '' || filter.fits
  return (
    <section className="panel flush picker no-print" aria-label="Change classes">
      <div className="picker-in">
        <div className="row spread">
          <h2>Change classes</h2>
          {active && (
            <button className="btn quiet" onClick={() => setFilter(NO_FILTER)}>
              Clear
            </button>
          )}
        </div>
        <div className="picker-filters">
          <input
            type="search"
            aria-label="Search by course or teacher"
            placeholder="Course or teacher"
            value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value, sel: null })}
          />
          <select aria-label="Block" value={filter.block} onChange={(e) => setFilter({ ...filter, block: e.target.value, sel: null })}>
            <option value="">Any block</option>
            {BLOCKS.map((b) => (
              <option key={b} value={b}>
                Block {b}
              </option>
            ))}
          </select>
        </div>
        <label className="row picker-check">
          <input type="checkbox" checked={filter.fits} onChange={(e) => setFilter({ ...filter, fits: e.target.checked })} /> Only classes that fit
        </label>

        <div className="pick-list" aria-live="polite">
          {browsing && <h3>{groups.length ? 'Requested, not on the schedule' : 'Every requested class is on the schedule'}</h3>}
          {browsing && !groups.length && (
            <p className="muted">Search for a course or teacher, or select a block or a class on the schedule, to add or swap a class.</p>
          )}
          {!browsing && total === 0 && (
            <p className="muted">
              No classes match.{filter.fits ? ' Turn off "Only classes that fit" to see classes that clash or are full.' : ''}
            </p>
          )}
          {groups.map((g) => {
            const rows = g.rows.slice(0, Math.max(left, 0))
            left -= rows.length
            if (g.rows.length && !rows.length) return null
            return (
              <div key={g.code} className="pick-group">
                {!flat && (
                  <h3 className="row">
                    {title(g.code)} {g.requested && <span className="tag">Requested</span>}
                  </h3>
                )}
                {g.rows.length === 0 && <p className="muted">No classes of this course in the master schedule.</p>}
                <ul>
                  {rows.map((r) => (
                    <li key={r.s.id} className="pick-row">
                      <div className="pick-what">
                        <span>
                          <strong>{flat ? `${title(r.s.course)}` : `Block ${r.s.block}`}</strong>
                          {flat || r.s.term === 'Year' ? '' : `, ${termName(r.s.term).toLowerCase()}`}
                          <span className="muted">
                            {' '}
                            {flat && r.s.term !== 'Year' ? `${termName(r.s.term)}. ` : ''}
                            {r.s.teacher}, room {r.s.room}
                            {r.s.block === LUNCH_BLOCK && r.s.lunch ? `, ${r.s.lunch} lunch` : ''}
                          </span>
                        </span>
                        <span className="pick-status">
                          <Icon kind={r.rank === 0 || r.rank === 3 ? 'ok' : 'warn'} /> {r.status}
                        </span>
                      </div>
                      {r.label && (
                        <button className={r.rank === 0 ? 'btn primary' : 'btn'} onClick={() => act(r)}>
                          {r.label}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
          {total > limit && (
            <button className="btn" onClick={() => setLimit(limit + 60)}>
              Show more ({total - limit} more)
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

function Requests({ state, student, secs }: { state: State; student: Student; secs: Section[] }) {
  const requests = state.requests.get(student.id) ?? []
  const held = new Set(secs.map((s) => s.course))
  return (
    <section className="panel stack">
      <h2>Requested classes</h2>
      {requests.length === 0 ? (
        <p className="muted">No requests on file for this student.</p>
      ) : (
        <ul className="issue-list">
          {requests.map((r) => (
            <li key={r.course}>
              {held.has(r.course) ? <Icon kind="ok" title="Scheduled" /> : r.alt ? <span className="icon" /> : <Icon kind="error" title="Missing" />}
              <span>
                {courseTitle(state, r.course)}
                {r.alt && <span className="muted"> (alternate{held.has(r.course) ? '' : ', not used'})</span>}
                {!r.alt && !held.has(r.course) && <span className="muted"> (missing)</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function describe(state: State, a: Accommodation): string {
  switch (a.type) {
    case 'blockUnavailable':
      return `No classes in block ${a.block}`
    case 'lunch':
      return `Needs ${a.lunch} lunch`
    case 'teacherAvoid':
      return `Do not place with ${a.teacher}`
    case 'teacherRequired':
      return `Must have ${courseTitle(state, a.course)} with ${a.teacher}`
    case 'pinSection': {
      const s = state.sections.get(a.section)
      return s ? `Must be in ${courseTitle(state, s.course)}, ${where(s)}, with ${s.teacher}` : `Must be in section ${a.section} (no longer exists)`
    }
    case 'keepApart': {
      const other = state.students.get(a.student)
      return `Keep apart from ${other ? `${studentName(other)} (${other.id})` : `student ${a.student}`}`
    }
  }
}

const KINDS: [Accommodation['type'], string][] = [
  ['blockUnavailable', 'No classes in a block'],
  ['lunch', 'Needs a certain lunch'],
  ['teacherAvoid', 'Avoid a teacher'],
  ['teacherRequired', 'Needs a certain teacher'],
  ['pinSection', 'Must be in a certain section'],
  ['keepApart', 'Keep apart from another student']
]

function Accommodations({ state, student, secs }: { state: State; student: Student; secs: Section[] }) {
  const [kind, setKind] = useState<Accommodation['type']>('blockUnavailable')
  const [block, setBlock] = useState('0')
  const [lunch, setLunch] = useState<Lunch>('A')
  const [teacher, setTeacher] = useState('')
  const [course, setCourse] = useState('')
  const [section, setSection] = useState('')
  const [other, setOther] = useState('')
  const [error, setError] = useState('')

  // shortcut: teachers and sections are limited to this student's requested or scheduled courses; widen if counselors need to pin an unrequested class
  const codes = [...new Set([...(state.requests.get(student.id) ?? []).map((r) => r.course), ...secs.map((s) => s.course)])].filter(
    (c) => !state.courses.get(c)?.placeholder
  )
  const mySections = codes.flatMap((c) => state.sectionsByCourse.get(c) ?? [])
  const teachersOf = (list: Section[]) => [...new Set(list.map((s) => s.teacher))].sort()

  const save = (list: Accommodation[], done: string) => commit([{ type: 'setAccommodations', student: student.id, accommodations: list }], done)

  const add = () => {
    let a: Accommodation | undefined
    let problem = ''
    if (kind === 'blockUnavailable') a = { type: kind, block: Number(block) }
    else if (kind === 'lunch') a = { type: kind, lunch }
    else if (kind === 'teacherAvoid') teacher ? (a = { type: kind, teacher }) : (problem = 'Choose a teacher.')
    else if (kind === 'teacherRequired') course && teacher ? (a = { type: kind, course, teacher }) : (problem = 'Choose a class and a teacher.')
    else if (kind === 'pinSection') section ? (a = { type: kind, section }) : (problem = 'Choose a section.')
    else if (other.trim() === student.id) problem = 'That is this student.'
    else if (!state.students.has(other.trim())) problem = 'No student has that ID.'
    else a = { type: 'keepApart', student: other.trim() }
    setError(problem)
    if (a) save([...student.accommodations, a], 'Accommodation added')
  }

  return (
    <section className="panel stack">
      <h2>Accommodations</h2>
      {student.accommodations.length === 0 ? (
        <p className="muted">None on file.</p>
      ) : (
        <ul className="acc-list">
          {student.accommodations.map((a, n) => (
            <li key={n} className="row spread">
              <span>{describe(state, a)}</span>
              <button className="btn quiet danger" onClick={() => save(student.accommodations.filter((_, i) => i !== n), 'Accommodation removed')}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="row acc-form"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <label className="field">
          Add an accommodation
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Accommodation['type'])
              setTeacher('')
              setError('')
            }}
          >
            {KINDS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {kind === 'blockUnavailable' && (
          <label className="field">
            Block
            <select value={block} onChange={(e) => setBlock(e.target.value)}>
              {BLOCKS.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
        )}
        {kind === 'lunch' && (
          <label className="field">
            Lunch
            <select value={lunch} onChange={(e) => setLunch(e.target.value as Lunch)}>
              <option>A</option>
              <option>B</option>
            </select>
          </label>
        )}
        {kind === 'teacherRequired' && (
          <label className="field">
            Class
            <select
              value={course}
              onChange={(e) => {
                setCourse(e.target.value)
                setTeacher('')
              }}
            >
              <option value="">Choose</option>
              {codes.map((c) => (
                <option key={c} value={c}>
                  {courseTitle(state, c)}
                </option>
              ))}
            </select>
          </label>
        )}
        {(kind === 'teacherAvoid' || kind === 'teacherRequired') && (
          <label className="field">
            Teacher
            <select value={teacher} onChange={(e) => setTeacher(e.target.value)}>
              <option value="">Choose</option>
              {teachersOf(kind === 'teacherRequired' ? (state.sectionsByCourse.get(course) ?? []) : mySections).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        {kind === 'pinSection' && (
          <label className="field grow">
            Section
            <select value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">Choose</option>
              {mySections.map((s) => (
                <option key={s.id} value={s.id}>
                  {courseTitle(state, s.course)}, {where(s)}, {s.teacher}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'keepApart' && (
          <label className="field">
            Other student's ID
            <input type="text" inputMode="numeric" value={other} onChange={(e) => setOther(e.target.value)} />
          </label>
        )}
        <button className="btn">Add</button>
      </form>
      {error && (
        <p className="row" role="alert">
          <Icon kind="error" /> {error}
        </p>
      )}
    </section>
  )
}

function History({ state, ops, id }: { state: State; ops: Op[]; id: string }) {
  const mine = ops.filter((o) => o.student === id).reverse()
  const what = (o: Op): string => {
    if (o.type === 'note') return 'Updated the note'
    if (o.type === 'setAccommodations') return 'Changed accommodations'
    const s = state.sections.get(o.section)
    const label = s ? `${courseTitle(state, s.course)}, ${where(s)}` : `section ${o.section}`
    return o.type === 'enroll' ? `Added ${label}` : `Removed ${label}`
  }
  return (
    <section className="panel stack">
      <h2>History</h2>
      {mine.length === 0 ? (
        <p className="muted">No changes yet.</p>
      ) : (
        <ul className="history">
          {mine.slice(0, 30).map((o) => (
            <li key={o.id}>
              <span>{what(o)}</span>
              <span className="muted small">
                {o.by || 'Unknown'}, {new Date(o.ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </li>
          ))}
          {mine.length > 30 && <li className="muted small">And {mine.length - 30} earlier changes.</li>}
        </ul>
      )}
    </section>
  )
}
