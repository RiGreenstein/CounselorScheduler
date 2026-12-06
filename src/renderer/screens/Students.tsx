import './Students.css'
import { useEffect, useMemo, useState } from 'react'
import { studentName } from '../../core/changelog'
import { ISSUE_LABELS, type Issue, type IssueType, type Student } from '../../core/model'
import { counselors, go, isProblem, useStore, type Route } from '../store'
import { IssueTag, ORDINAL, PageHead } from '../ui'

type Status = 'problems' | 'check' | 'ok' | 'all'
/** Home passes a starting status this way; Route itself has no field for it. */
type StudentsRoute = Route & { status?: Status }

interface Filters {
  q: string
  counselor: string
  grade: string
  status: Status
  issue: IssueType | ''
  athletes: boolean
  accommodated: boolean
  shown: number
}

/** Filters survive opening a student and coming Back, as long as the route that opened the list is the same. */
let saved: { key: string; filters: Filters } | undefined

/** Errors before warnings, so the first message shown is the one that matters most. */
export function worstFirst(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'))
}

/** The shell keeps the scroll position between screens; start each screen (and each student) at the top. */
export function useScrollTop(key?: unknown): void {
  useEffect(() => {
    document.querySelector('.main')?.scrollTo(0, 0)
  }, [key])
}

export default function Students() {
  const { route } = useStore()
  const key = JSON.stringify(route)
  return <StudentList key={key} routeKey={key} />
}

function StudentList({ routeKey }: { routeKey: string }) {
  useScrollTop()
  const store = useStore()
  const route = store.route as StudentsRoute
  const [f, setF] = useState<Filters>(() =>
    saved?.key === routeKey
      ? saved.filters
      : {
          q: route.q ?? '',
          // A search by name looks across the whole school.
          counselor: route.q ? '' : store.me,
          grade: '',
          status: route.status ?? (route.q || route.issue ? 'all' : 'problems'),
          issue: route.issue ?? '',
          athletes: false,
          accommodated: false,
          shown: 100
        }
  )
  useEffect(() => {
    saved = { key: routeKey, filters: f }
  }, [routeKey, f])
  const set = (patch: Partial<Filters>) => setF((old) => ({ ...old, shown: 100, ...patch }))

  const { state, issues } = store

  // Everyone, problems first then by name, with the text the search box matches against.
  const all = useMemo(() => {
    if (!state) return []
    const rows: { st: Student; issues: Issue[]; rank: number; hay: string }[] = []
    for (const st of state.students.values()) {
      const list = issues.get(st.id) ?? []
      rows.push({
        st,
        issues: list,
        rank: isProblem(list) ? 0 : list.length ? 1 : 2,
        hay: `${st.last}, ${st.first} ${st.first} ${st.last} ${st.id}`.toLowerCase()
      })
    }
    return rows.sort((a, b) => a.rank - b.rank || a.st.last.localeCompare(b.st.last) || a.st.first.localeCompare(b.st.first))
  }, [state, issues])

  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase()
    const wantRank = { problems: 0, check: 1, ok: 2, all: -1 }[f.status]
    return all.filter(
      (r) =>
        (!q || r.hay.includes(q)) &&
        (!f.counselor || r.st.counselor === f.counselor) &&
        (!f.grade || String(r.st.grade) === f.grade) &&
        (wantRank < 0 || r.rank === wantRank) &&
        (!f.issue || r.issues.some((i) => i.type === f.issue)) &&
        (!f.athletes || r.st.athlete.length > 0) &&
        (!f.accommodated || r.st.accommodations.length > 0)
    )
  }, [all, f.q, f.counselor, f.grade, f.status, f.issue, f.athletes, f.accommodated])

  const visible = rows.slice(0, f.shown)

  return (
    <div className="page">
      <PageHead title="Students" sub={`${rows.length.toLocaleString()} of ${all.length.toLocaleString()} students match`} />

      <div className="row students-filters no-print">
        <label className="field grow students-search">
          Name or ID
          <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Type a name or student ID" autoFocus />
        </label>
        {store.lead && (
          <label className="field">
            Counselor
            <select value={f.counselor} onChange={(e) => set({ counselor: e.target.value })}>
              <option value="">All counselors</option>
              {counselors().map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          Grade
          <select value={f.grade} onChange={(e) => set({ grade: e.target.value })}>
            <option value="">All grades</option>
            {[9, 10, 11, 12].map((g) => (
              <option key={g} value={g}>
                {ORDINAL[g]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Status
          <select value={f.status} onChange={(e) => set({ status: e.target.value as Status })}>
            <option value="problems">Has a problem</option>
            <option value="check">Something to check</option>
            <option value="ok">OK</option>
            <option value="all">Everyone</option>
          </select>
        </label>
        <label className="field">
          What is wrong
          <select value={f.issue} onChange={(e) => set({ issue: e.target.value as IssueType | '' })}>
            <option value="">Anything</option>
            {(Object.keys(ISSUE_LABELS) as IssueType[]).map((t) => (
              <option key={t} value={t}>
                {ISSUE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="students-check">
          <input type="checkbox" checked={f.athletes} onChange={(e) => set({ athletes: e.target.checked })} /> Athletes
        </label>
        <label className="students-check">
          <input type="checkbox" checked={f.accommodated} onChange={(e) => set({ accommodated: e.target.checked })} /> Has an accommodation
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="panel empty">
          <p>No students match these filters.</p>
          <p>
            <button
              className="btn quiet"
              onClick={() => set({ q: '', counselor: '', grade: '', status: 'all', issue: '', athletes: false, accommodated: false })}
            >
              Show everyone
            </button>
          </p>
        </div>
      ) : (
        <>
          <div className="panel flush students-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>ID</th>
                  <th>Grade</th>
                  <th>Counselor</th>
                  <th>Status</th>
                  <th>First thing to look at</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ st, issues: list }) => (
                  // The button in the name cell gives keyboard users a target; its click bubbles to the row.
                  <tr key={st.id} className="clickable" onClick={() => go({ screen: 'student', student: st.id })}>
                    <td>
                      <button className="btn quiet students-name">{studentName(st)}</button>
                    </td>
                    <td>{st.id}</td>
                    <td>{ORDINAL[st.grade]}</td>
                    <td>{st.counselor}</td>
                    <td>
                      <IssueTag issues={list} />
                    </td>
                    <td className="students-msg">{worstFirst(list)[0]?.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row no-print">
            <span className="muted">
              Showing {visible.length.toLocaleString()} of {rows.length.toLocaleString()}
            </span>
            {visible.length < rows.length && (
              <button className="btn" onClick={() => setF((old) => ({ ...old, shown: old.shown + 100 }))}>
                Show 100 more
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
