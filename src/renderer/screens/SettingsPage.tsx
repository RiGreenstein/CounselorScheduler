import type { Grade } from '../../core/model'
import { useState } from 'react'
import { accessCodes, chooseFolder, myStudents, showFolder, signOut, updateSettings, useStore } from '../store'
import { ORDINAL, PageHead } from '../ui'
import './SettingsPage.css'

const GRADES: Grade[] = [9, 10, 11, 12]

export default function SettingsPage() {
  const store = useStore()
  const { state } = store
  if (!state) return null
  const minLoad = state.snap.settings.minLoad
  const flagged = [...store.issues.values()].filter((list) => list.some((i) => i.type === 'underload')).length
  const codes = accessCodes()
  const [showCodes, setShowCodes] = useState(false)

  return (
    <div className="page settings">
      <PageHead title="Settings" />

      <section className="panel stack">
        <h2>Signed in as {store.user}</h2>
        <p className="muted">
          {store.lead
            ? 'The lead counselor sees every caseload, imports school data and sets the rules below.'
            : `You see only your own ${myStudents().length.toLocaleString()} students. Other counselors' students are stored encrypted and cannot be opened with your access code.`}{' '}
          Changes are recorded under this name.
        </p>
        <div>
          <button className="btn" onClick={signOut}>
            Sign out
          </button>
        </div>
      </section>

      {codes && (
        <section className="panel stack">
          <h2>Access codes</h2>
          <p className="muted">
            Give each counselor their own code, and nobody else's. A code opens only that counselor's students. The lead code opens everything, so keep it
            somewhere safe: if it is lost, the school data has to be imported again.
          </p>
          <div className="row no-print">
            <button className="btn" aria-expanded={showCodes} onClick={() => setShowCodes(!showCodes)}>
              {showCodes ? 'Hide access codes' : 'Show access codes'}
            </button>
            {showCodes && (
              <button className="btn" onClick={() => window.print()}>
                Print
              </button>
            )}
          </div>
          {showCodes && (
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Access code</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>
                      <code>{c.code}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <section className="panel stack">
        <h2>Fewest classes per semester</h2>
        <p className="muted">
          A student with fewer classes than this in either semester is flagged as "Too few classes". 7th block off does not count as a class.
          {!store.lead && ' Only the lead counselor can change these.'}
        </p>
        <div className="row">
          {GRADES.map((g) => (
            <label key={g} className="field">
              {ORDINAL[g]} grade
              <input
                type="number"
                disabled={!store.lead}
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
          Student data stays in the school folder, on storage the school controls, and each counselor's students are encrypted with that counselor's access code. Only class seat counts are shared between counselors. This app never uses the internet: nothing is uploaded, and it does not check for updates.
        </p>
      </section>
    </div>
  )
}
