import './Home.css'
import { ISSUE_LABELS, type IssueType } from '../../core/model'
import { studentName } from '../../core/changelog'
import { go, isProblem, myStudents, useStore, type Route } from '../store'
import { Icon, PageHead, StudentLink } from '../ui'
import { useScrollTop, worstFirst } from './Students'

export default function Home() {
  useScrollTop()
  const store = useStore()
  const mine = myStudents()

  // Students per issue type, each student counted once per type.
  const types = new Map<IssueType, { count: number; error: boolean }>()
  let problems = 0
  let checkOnly = 0
  let next: string | undefined
  let nextErrors = 0
  const worst: { id: string; errors: number }[] = []
  for (const id of mine) {
    const issues = store.issues.get(id) ?? []
    if (!issues.length) continue
    const errors = issues.filter((i) => i.severity === 'error').length
    if (errors) problems++
    if (errors) worst.push({ id, errors })
    else checkOnly++
    if (errors > nextErrors) {
      next = id
      nextErrors = errors
    }
    const seen = new Set<IssueType>()
    for (const i of issues) {
      if (seen.has(i.type)) continue
      seen.add(i.type)
      const t = types.get(i.type)
      if (t) t.count++
      else types.set(i.type, { count: 1, error: i.severity === 'error' })
    }
  }
  worst.sort((a, b) => b.errors - a.errors)
  const rows = [...types].sort((a, b) => Number(b[1].error) - Number(a[1].error) || b[1].count - a[1].count)
  const top = Math.max(1, ...rows.map(([, t]) => t.count))
  const schoolProblems = [...store.issues.values()].filter(isProblem).length
  const schoolTotal = store.state?.students.size ?? 0
  const whose = store.me ? 'your' : 'the'

  const lead =
    mine.length === 0
      ? 'No students are assigned to you yet.'
      : problems === 0
        ? `None of ${whose} ${mine.length.toLocaleString()} students has a schedule problem.`
        : `${problems.toLocaleString()} of ${whose} ${mine.length.toLocaleString()} students ${problems === 1 ? 'has' : 'have'} a schedule problem.`

  return (
    <div className="page home">
      <PageHead title={lead} sub={store.me ? `Caseload of ${store.me}` : undefined} />

      {next && (
        <div className="row">
          <button className="btn primary big" onClick={() => go({ screen: 'student', student: next })}>
            Fix the next student
          </button>
          <button className="btn big" onClick={() => go({ screen: 'students' })}>
            See all {problems.toLocaleString()}
          </button>
        </div>
      )}

      {rows.length > 0 && (
        <div className="home-cols">
          <section className="stack">
            <h2>What is wrong</h2>
            <ul className="panel flush home-types">
              {rows.map(([type, t]) => (
                <li key={type}>
                  <button onClick={() => go({ screen: 'students', issue: type })}>
                    <Icon kind={t.error ? 'error' : 'warn'} />
                    <span className="home-type-label">{ISSUE_LABELS[type]}</span>
                    <span className="bar" aria-hidden="true">
                      <span style={{ width: `${(t.count / top) * 100}%` }} />
                    </span>
                    <span className="num home-type-count">
                      {t.count.toLocaleString()} {t.count === 1 ? 'student' : 'students'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {worst.length > 0 && (
            <section className="stack">
              <h2>Most problems</h2>
              <ul className="panel flush home-worst">
                {worst.slice(0, rows.length).map(({ id, errors }) => (
                  <li key={id}>
                    <StudentLink id={id}>{studentName(store.state!.students.get(id)!)}</StudentLink>
                    <span className="tag error">{errors} {errors === 1 ? 'problem' : 'problems'}</span>
                    <span className="small muted home-worst-msg">{worstFirst(store.issues.get(id)!)[0].message}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <section className="stack home-notes">
        {checkOnly > 0 && (
          <p>
            {checkOnly.toLocaleString()} more {checkOnly === 1 ? 'student has' : 'students have'} nothing wrong, only something to
            double-check.{' '}
            <button className="btn quiet" onClick={() => go({ screen: 'students', status: 'check' } as Route)}>
              See them
            </button>
          </p>
        )}
        {store.overCap.length > 0 && (
          <p>
            {store.overCap.length.toLocaleString()} {store.overCap.length === 1 ? 'class is' : 'classes are'} over the seat limit.{' '}
            <button className="btn quiet" onClick={() => go({ screen: 'sections' })}>
              See classes
            </button>
          </p>
        )}
        {store.lead && store.me && (
          <p className="muted">
            Whole school: {schoolProblems.toLocaleString()} of {schoolTotal.toLocaleString()} students have a schedule problem.
          </p>
        )}
        {!store.folder && <p className="muted">This is the demo school. Every student, teacher and schedule here is made up.</p>}
      </section>
    </div>
  )
}
