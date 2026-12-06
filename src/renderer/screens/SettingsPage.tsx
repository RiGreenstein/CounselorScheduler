import type { Grade } from '../../core/model'
import { chooseFolder, counselors, myStudents, setMe, showFolder, updateSettings, useStore } from '../store'
import { ORDINAL, PageHead } from '../ui'
import './SettingsPage.css'

const GRADES: Grade[] = [9, 10, 11, 12]

export default function SettingsPage() {
  const store = useStore()
  const { state } = store
  if (!state) return null
  const minLoad = state.snap.settings.minLoad
  const flagged = [...store.issues.values()].filter((list) => list.some((i) => i.type === 'underload')).length

  return (
    <div className="page settings">
      <PageHead title="Settings" />

      <section className="panel stack">
        <h2>Who is using this computer?</h2>
        <p className="muted">Home and the student list start on this counselor's caseload, and changes are recorded under this name.</p>
        <label className="field">
          Counselor
          <select value={store.me} onChange={(e) => setMe(e.target.value)}>
            {counselors().map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <p className="muted small">{myStudents().length.toLocaleString()} students on this caseload.</p>
      </section>

      <section className="panel stack">
        <h2>Fewest classes per semester</h2>
        <p className="muted">A student with fewer classes than this in either semester is flagged as "Too few classes". 7th block off does not count as a class.</p>
        <div className="row">
          {GRADES.map((g) => (
            <label key={g} className="field">
              {ORDINAL[g]} grade
              <input
                type="number"
                min={0}
                max={8}
                value={minLoad[g]}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value))
                  if (e.target.value !== '' && n >= 0 && n <= 8) updateSettings({ minLoad: { ...minLoad, [g]: n } })
                }}
              />
            </label>
          ))}
        </div>
        <p role="status">
          {flagged === 0 ? 'No students are' : flagged === 1 ? '1 student is' : `${flagged.toLocaleString()} students are`} flagged for too few classes with these numbers.
        </p>
      </section>

      <section className="panel stack">
        <h2>Where the data lives</h2>
        {store.folder ? (
          <>
            <p className="path">{store.folder}</p>
            <div className="row">
              <button className="btn" onClick={showFolder}>
                Open
              </button>
              <button className="btn" onClick={chooseFolder}>
                Choose a different folder
              </button>
            </div>
          </>
        ) : store.desktop ? (
          <>
            <p>You are looking at the demo school. Its students are made up and changes are not saved.</p>
            <div>
              <button className="btn primary" onClick={chooseFolder}>
                Open the school folder
              </button>
            </div>
          </>
        ) : (
          <p>You are looking at the demo school in a web browser. Its students are made up and changes are not saved.</p>
        )}
        <p className="muted">
          Student data stays in the school folder, on storage the school controls. Each counselor's changes are saved there in their own file. This app never uses the internet: nothing is uploaded, and it does not check for updates.
        </p>
      </section>
    </div>
  )
}
