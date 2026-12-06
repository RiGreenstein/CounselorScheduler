import './StudentPage.css'
import { useMemo, useState } from 'react'
import { courseTitle, fillOf, sectionsOf, slotsOf, studentName, type State } from '../../core/changelog'
import { BLOCKS, LUNCH_BLOCK, SEMS, type Accommodation, type Issue, type Lunch, type Op, type Section, type Student, type Term } from '../../core/model'
import { fixToOps, sectionsThatFit, suggestFixes } from '../../core/solver'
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

function StudentView({ state, student }: { state: State; student: Student }) {
  useScrollTop()
  const store = useStore()
  const id = student.id
  const name = studentName(student)
  const issues = worstFirst(store.issues.get(id) ?? [])
  const problems = issues.filter((i) => i.severity === 'error').length
  const secs = sectionsOf(state, id)
  const [sel, setSel] = useState<Selection>(null)

  const fixes = useMemo(() => (issues.length ? suggestFixes(state, id, 3) : []), [state, id, store.ops.length, issues.length])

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

  const selected = sel?.kind === 'class' ? secs.find((s) => s.id === sel.section) : undefined

  const cell = (block: number, items: Section[], span: boolean, key: string) => {
    if (!items.length) {
      const on = sel?.kind === 'slot' && sel.block === block
      return (
        <div key={key} className={span ? 'slot span' : 'slot'}>
          <button
            className={on ? 'slot-free selected' : 'slot-free'}
            aria-pressed={on}
            aria-label={`Block ${block} is free. Add a class.`}
            onClick={() => setSel(on ? null : { kind: 'slot', block })}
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
          const on = selected?.id === s.id
          const placeholder = state.courses.get(s.course)?.placeholder
          return (
            <button key={s.id} className={on ? 'slot-class selected' : 'slot-class'} aria-pressed={on} onClick={() => setSel(on ? null : { kind: 'class', section: s.id })}>
              <span className="slot-title">
                {flag && <Icon kind={flag} />}
                {courseTitle(state, s.course)}
              </span>
              <span className="slot-meta">{placeholder ? 'No class this block' : `${s.teacher}, room ${s.room}`}</span>
              {(s.lunch || fill > s.cap) && (
                <span className="row slot-tags">
                  {s.block === LUNCH_BLOCK && s.lunch && <span className="tag">{s.lunch} lunch</span>}
                  {fill > s.cap && (
                    <span className="tag warn">
                      <Icon kind="warn" /> {fill} of {s.cap} seats
                    </span>
                  )}
                </span>
              )}
            </button>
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
        <div className="stack">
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
          <p className="muted small no-print">Select a class to remove or switch it. Select a free block to add a class.</p>

          {selected && <ClassDetail state={state} student={student} s={selected} secs={secs} done={() => setSel(null)} />}
          {sel?.kind === 'slot' && <SlotDetail state={state} student={student} block={sel.block} />}
        </div>

        <div className="stack no-print">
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
                  fixes.map((fix, n) => (
                    <div key={n} className="fix stack">
                      <ul>
                        {fix.summary.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                      {fix.unplaced.length > 0 && <p className="muted">Still no room for {fix.unplaced.map((c) => courseTitle(state, c)).join(', ')}.</p>}
                      <div className="row spread">
                        <span className={fix.issuesAfter ? 'tag warn' : 'tag ok'}>
                          <Icon kind={fix.issuesAfter ? 'warn' : 'ok'} />
                          {fix.issuesAfter ? `Leaves ${plural(fix.issuesAfter, 'thing', 'things')} to look at` : 'Fixes everything'}
                        </span>
                        <button className={n === 0 ? 'btn primary' : 'btn'} onClick={() => commit(fixToOps(fix), `Schedule updated for ${name}`)}>
                          Apply this fix
                        </button>
                      </div>
                    </div>
                  ))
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
        </div>
      </div>

      <div className="student-more no-print">
        <Requests state={state} student={student} secs={secs} />
        <Accommodations state={state} student={student} secs={secs} />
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

function SectionRows({ state, sections, action, onPick }: { state: State; sections: Section[]; action: string; onPick: (s: Section) => void }) {
  return (
    <table className="table pick">
      <tbody>
        {sections.map((s) => {
          const fill = fillOf(state, s.id)
          return (
            <tr key={s.id}>
              <td>
                Block {s.block}, {termName(s.term).toLowerCase()}
              </td>
              <td>
                {s.teacher}, room {s.room}
                {s.lunch ? `, ${s.lunch} lunch` : ''}
              </td>
              <td>
                {fill >= s.cap ? (
                  <span className="tag warn">
                    <Icon kind="warn" /> Full, {fill} of {s.cap}
                  </span>
                ) : (
                  `${fill} of ${s.cap} seats`
                )}
              </td>
              <td className="num">
                <button className="btn" onClick={() => onPick(s)}>
                  {action}
                </button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function ClassDetail({ state, student, s, secs, done }: { state: State; student: Student; s: Section; secs: Section[]; done: () => void }) {
  const title = courseTitle(state, s.course)
  const busy = new Set(secs.filter((x) => x.id !== s.id).flatMap(slotsOf))
  const others = (state.sectionsByCourse.get(s.course) ?? [])
    .filter((o) => o.id !== s.id && !state.sched.get(student.id)?.has(o.id) && slotsOf(o).every((k) => !busy.has(k)))
    .sort((a, b) => a.block - b.block || a.term.localeCompare(b.term))
  return (
    <section className="panel stack no-print" aria-label={`${title} options`}>
      <div className="row spread">
        <h2>
          {title}, {where(s)}
        </h2>
        <button
          className="btn danger"
          onClick={() => {
            commit([{ type: 'drop', student: student.id, section: s.id }], `Removed ${title}`)
            done()
          }}
        >
          Remove this class
        </button>
      </div>
      <h3>Switch to another section</h3>
      {others.length === 0 ? (
        <p className="muted">No other section of {title} fits around the rest of this schedule.</p>
      ) : (
        <SectionRows
          state={state}
          sections={others}
          action="Switch"
          onPick={(o) => {
            commit(
              [
                { type: 'drop', student: student.id, section: s.id },
                { type: 'enroll', student: student.id, section: o.id }
              ],
              `Moved ${title} to ${where(o)}`
            )
            done()
          }}
        />
      )}
    </section>
  )
}

function SlotDetail({ state, student, block }: { state: State; student: Student; block: number }) {
  const [showAll, setShowAll] = useState(false)
  const held = new Set([...(state.sched.get(student.id) ?? [])].map((sid) => state.sections.get(sid)!.course))
  const missing = new Set((state.requests.get(student.id) ?? []).filter((r) => !held.has(r.course)).map((r) => r.course))
  const groups = new Map<string, Section[]>()
  for (const s of sectionsThatFit(state, student.id, block)) {
    const g = groups.get(s.course)
    if (g) g.push(s)
    else groups.set(s.course, [s])
  }
  const wanted = [...groups].filter(([c]) => missing.has(c))
  const rest = [...groups].filter(([c]) => !missing.has(c))
  const add = (s: Section) => commit([{ type: 'enroll', student: student.id, section: s.id }], `Added ${courseTitle(state, s.course)} in ${where(s)}`)
  const list = (entries: [string, Section[]][], requested: boolean) =>
    entries.map(([code, sections]) => (
      <div key={code} className="stack pick-group">
        <h3 className="row">
          {courseTitle(state, code)} {requested && <span className="tag ok">Requested</span>}
        </h3>
        <SectionRows state={state} sections={sections} action="Add" onPick={add} />
      </div>
    ))
  return (
    <section className="panel stack no-print" aria-label={`Classes that fit block ${block}`}>
      <h2>Add a class in block {block}</h2>
      {wanted.length ? list(wanted, true) : <p className="muted">None of this student's missing requests meets in block {block} and fits.</p>}
      {rest.length > 0 &&
        (showAll ? (
          list(rest, false)
        ) : (
          <div>
            <button className="btn" onClick={() => setShowAll(true)}>
              Show {plural(rest.length, 'other class', 'other classes')} in block {block}
            </button>
          </div>
        ))}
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
