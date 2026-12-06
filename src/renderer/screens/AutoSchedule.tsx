import { useState } from 'react'
import { courseTitle, studentName } from '../../core/changelog'
import { applyBuild, discardBuild, isProblem, myStudents, runBuild, useStore } from '../store'
import { Icon, PageHead, StudentLink } from '../ui'
import './AutoSchedule.css'

type Who = 'mine' | 'problems' | 'empty' | 'scratch'

export default function AutoSchedule() {
  const store = useStore()
  const { state, issues, lastBuild } = store
  const [who, setWho] = useState<Who>('mine')
  const [sure, setSure] = useState(false)
  if (!state) return null

  if (lastBuild) {
    const changed = lastBuild.fixes.length
    return (
      <div className="page">
        <PageHead title="Preview of new schedules" sub="Nothing has changed yet." />
        <p className="lead">
          {changed === 0
            ? 'No schedule would change: the app found nothing it can improve for these students.'
            : `This would change ${changed.toLocaleString()} ${changed === 1 ? 'schedule' : 'schedules'}.`}{' '}
          {lastBuild.fullyPlaced.toLocaleString()} of {lastBuild.students.toLocaleString()} students would have every requested class.
        </p>
        <div className="row no-print">
          {changed > 0 && (
            <button className="btn primary big" onClick={applyBuild}>
              Apply these changes
            </button>
          )}
          <button className="btn big" onClick={discardBuild}>
            {changed > 0 ? 'Discard' : 'Back'}
          </button>
          {changed > 0 && <span className="muted">You can undo this afterwards with "Undo last change".</span>}
        </div>

        {lastBuild.demand.length > 0 && (
          <section className="stack">
            <h2>Requests that could not be placed</h2>
            <p className="muted">Either the course is full, or every class of it clashes with something else the student needs. Adding a class in another block usually fixes both.</p>
            <div className="panel flush">
              <table className="table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th className="num">Requested</th>
                    <th className="num">Seats</th>
                    <th className="num">Could not place</th>
                  </tr>
                </thead>
                <tbody>
                  {lastBuild.demand.map((d) => {
                    const unlimited = state.courses.get(d.course)?.placeholder
                    return (
                      <tr key={d.course}>
                        <td>{courseTitle(state, d.course)}</td>
                        <td className="num">{d.requested.toLocaleString()}</td>
                        <td className="num">{unlimited ? 'No limit' : d.seats.toLocaleString()}</td>
                        <td className="num">{d.unplaced.toLocaleString()}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {changed > 0 && (
          <section className="stack">
            <h2>{changed > 50 ? `First 50 of ${changed.toLocaleString()} changed schedules` : 'Changed schedules'}</h2>
            <div className="panel flush">
              <table className="table changes">
                <tbody>
                  {lastBuild.fixes.slice(0, 50).map((fix) => {
                    const st = state.students.get(fix.student)
                    return (
                      <tr key={fix.student}>
                        <td>
                          <StudentLink id={fix.student}>{st ? studentName(st) : fix.student}</StudentLink>
                        </td>
                        <td>
                          <ul>
                            {fix.summary.map((line, i) => (
                              <li key={i}>{line}</li>
                            ))}
                            {fix.unplaced.length > 0 && (
                              <li className="muted">Still not placed: {fix.unplaced.map((c) => courseTitle(state, c)).join(', ')}</li>
                            )}
                          </ul>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    )
  }

  const everyone = [...state.students.keys()]
  const mine = myStudents()
  // A counselor's data holds only their own students, so the whole-school choices are for the lead.
  const choices = ([
    {
      value: 'mine',
      label: 'My students with problems',
      detail: `Keeps every class that already works and changes as little as possible. ${store.me ? `Caseload: ${store.me}.` : ''}`,
      ids: mine.filter((id) => isProblem(issues.get(id)))
    },
    {
      value: 'problems',
      label: 'Every student with problems',
      detail: 'The same, for all counselors.',
      ids: everyone.filter((id) => isProblem(issues.get(id)))
    },
    {
      value: 'empty',
      label: 'Students with no classes yet',
      detail: 'Builds a schedule from their course requests.',
      ids: everyone.filter((id) => !state.sched.get(id)?.size)
    },
    {
      value: 'scratch',
      label: store.lead ? 'Everyone, starting over' : 'All my students, starting over',
      detail: 'Replaces all current schedules with new ones built from course requests.',
      ids: everyone
    }
  ] as { value: Who; label: string; detail: string; ids: string[] }[]).filter((c) => store.lead || c.value !== 'problems')
  const chosen = choices.find((c) => c.value === who)!
  const blocked = chosen.ids.length === 0 || (who === 'scratch' && !sure)

  return (
    <div className="page">
      <PageHead title="Auto-schedule" sub="The app places students into classes for you. You see every change before anything is saved." />
      <fieldset className="choices">
        <legend>Who should be scheduled?</legend>
        {choices.map((c) => (
          <label key={c.value} className={c.value === who ? 'choice chosen' : 'choice'}>
            <input type="radio" name="who" checked={c.value === who} onChange={() => setWho(c.value)} />
            <span className="grow">
              <strong>{c.label}</strong>
              <span className="muted">{c.detail}</span>
            </span>
            <span className="count">
              {c.ids.length.toLocaleString()} {c.ids.length === 1 ? 'student' : 'students'}
            </span>
          </label>
        ))}
      </fieldset>

      {who === 'scratch' && (
        <label className="row confirm">
          <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          <Icon kind="warn" />
          <span>I understand this replaces every student's current schedule.</span>
        </label>
      )}

      <div className="row">
        <button className="btn primary big" disabled={blocked} onClick={() => runBuild(chosen.ids, who === 'scratch')}>
          Preview new schedules
        </button>
        {chosen.ids.length === 0 && <span className="muted">No students in this group.</span>}
      </div>
    </div>
  )
}
