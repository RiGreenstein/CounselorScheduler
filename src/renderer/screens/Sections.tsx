import { Fragment, useState } from 'react'
import { fillOf, studentName } from '../../core/changelog'
import { LUNCH_BLOCK, type Section } from '../../core/model'
import { useStore } from '../store'
import { Bar, Icon, PageHead, StudentLink } from '../ui'
import './Sections.css'

type Show = 'all' | 'over' | 'full' | 'half'

const SHOW: { value: Show; label: string }[] = [
  { value: 'all', label: 'All classes' },
  { value: 'over', label: 'Over the seat limit' },
  { value: 'full', label: 'Full' },
  { value: 'half', label: 'Under half full' }
]
const TERM = { Year: 'All year', S1: 'Semester 1', S2: 'Semester 2' } as const

export default function Sections() {
  const { state, overCap, route } = useStore()
  const [q, setQ] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [open, setOpen] = useState<string | undefined>(route.course)
  const [roster, setRoster] = useState<string>()
  if (!state) return null

  const fits = (s: Section): boolean => {
    const fill = fillOf(state, s.id)
    return show === 'all' || (show === 'over' ? fill > s.cap : show === 'full' ? fill === s.cap : fill < s.cap / 2)
  }
  const needle = q.trim().toLowerCase()
  const rows = state.snap.catalog.courses
    .map((course) => {
      const all = state.sectionsByCourse.get(course.code) ?? []
      const courseHit = !needle || course.title.toLowerCase().includes(needle) || course.code.toLowerCase().includes(needle)
      // A search that matches the course shows all its classes; otherwise only classes with that teacher or room.
      const classes = all
        .filter((s) => fits(s) && (courseHit || s.teacher.toLowerCase().includes(needle) || s.room.toLowerCase() === needle))
        .sort((a, b) => a.block - b.block || a.term.localeCompare(b.term) || a.id.localeCompare(b.id))
      return { course, classes, filled: all.reduce((n, s) => n + fillOf(state, s.id), 0), seats: all.reduce((n, s) => n + s.cap, 0), total: all.length }
    })
    .filter((r) => r.classes.length)
    .sort((a, b) => a.course.title.localeCompare(b.course.title))
  const shown = rows.reduce((n, r) => n + r.classes.length, 0)

  return (
    <div className="page">
      <PageHead title="Classes" sub={`${state.sections.size.toLocaleString()} classes in ${state.sectionsByCourse.size} courses`} />

      {overCap.length > 0 && (
        <div className="panel row" role="status">
          <Icon kind="error" />
          <span className="grow">
            {overCap.length === 1 ? '1 class has' : `${overCap.length} classes have`} more students than seats.
          </span>
          <button className="btn" onClick={() => setShow('over')}>
            Show {overCap.length === 1 ? 'it' : 'them'}
          </button>
        </div>
      )}

      <div className="row">
        <label className="field grow">
          Search by course, teacher or room
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="field">
          Show
          <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
            {SHOW.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="panel flush classes-wrap">
        {rows.length === 0 ? (
          <p className="empty">No classes match. Clear the search or choose "All classes".</p>
        ) : (
          <table className="table classes">
            <thead>
              <tr>
                <th>Course</th>
                <th className="num">Classes</th>
                <th className="num">Students</th>
                <th>Seats filled</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ course, classes, filled, seats, total }) => {
                const isOpen = open === course.code
                return (
                  <Fragment key={course.code}>
                    <tr className={isOpen ? 'course open' : 'course'}>
                      <td>
                        <button className="course-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : course.code)}>
                          <span className="chevron" aria-hidden="true" />
                          {course.title}
                          <span className="muted small">{course.code}</span>
                        </button>
                      </td>
                      <td className="num">{classes.length === total ? total : `${classes.length} of ${total}`}</td>
                      <td className="num">{filled.toLocaleString()}</td>
                      <td>{course.placeholder ? <span className="muted">No seat limit</span> : <Seats value={filled} max={seats} />}</td>
                    </tr>
                    {isOpen && (
                      <tr className="course-detail">
                        <td colSpan={4}>
                          <table className="table">
                            <thead>
                              <tr>
                                <th>Block</th>
                                <th>Term</th>
                                <th>Teacher</th>
                                <th>Room</th>
                                <th>Lunch</th>
                                <th>Seats filled</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              {classes.map((s) => (
                                <Fragment key={s.id}>
                                  <tr>
                                    <td>Block {s.block}</td>
                                    <td>{TERM[s.term]}</td>
                                    <td>{s.teacher}</td>
                                    <td>{s.room}</td>
                                    <td>
                                      {s.block !== LUNCH_BLOCK || course.placeholder ? (
                                        ''
                                      ) : s.lunch ? (
                                        `${s.lunch} lunch`
                                      ) : (
                                        <span className="tag error">
                                          <Icon kind="error" /> Not set
                                        </span>
                                      )}
                                    </td>
                                    <td>{course.placeholder ? fillOf(state, s.id) : <Seats value={fillOf(state, s.id)} max={s.cap} />}</td>
                                    <td className="num">
                                      <button className="btn quiet" aria-expanded={roster === s.id} onClick={() => setRoster(roster === s.id ? undefined : s.id)}>
                                        {roster === s.id ? 'Hide roster' : 'Roster'}
                                      </button>
                                    </td>
                                  </tr>
                                  {roster === s.id && (
                                    <tr>
                                      <td colSpan={7}>
                                        <Roster ids={[...(state.roster.get(s.id) ?? [])]} />
                                        {!!state.otherFill.get(s.id) && (
                                          <p className="muted small">
                                            Plus {state.otherFill.get(s.id)} from other counselors' caseloads, counted but not shown.
                                          </p>
                                        )}
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {show !== 'all' && rows.length > 0 && (
        <p className="muted small">
          Showing {shown.toLocaleString()} {shown === 1 ? 'class' : 'classes'} that {show === 'over' ? 'are over the seat limit' : show === 'full' ? 'are full' : 'are under half full'}.
        </p>
      )}
    </div>
  )
}

function Seats({ value, max }: { value: number; max: number }) {
  return (
    <div className="seats">
      <Bar value={value} max={max} label={`${value} of ${max} seats filled`} />
      <span className={value > max ? 'over' : undefined}>
        {value.toLocaleString()} of {max.toLocaleString()}
        {value > max && ` (${value - max} over)`}
      </span>
    </div>
  )
}

function Roster({ ids }: { ids: string[] }) {
  const { state } = useStore()
  if (!ids.length) return <p className="muted">No students in this class.</p>
  const students = ids.map((id) => state!.students.get(id)!).sort((a, b) => studentName(a).localeCompare(studentName(b)))
  return (
    <ul className="roster">
      {students.map((st) => (
        <li key={st.id}>
          <StudentLink id={st.id}>{studentName(st)}</StudentLink>
        </li>
      ))}
    </ul>
  )
}
