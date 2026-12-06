import { useState } from 'react'
import { chooseFolder, counselors, dismissToast, go, isProblem, loadDemo, myStudents, setMe, showFolder, undo, useStore, type Screen } from './store'
import Home from './screens/Home'
import Students from './screens/Students'
import StudentPage from './screens/StudentPage'
import Sections from './screens/Sections'
import AutoSchedule from './screens/AutoSchedule'
import Data from './screens/Data'
import SettingsPage from './screens/SettingsPage'

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'home', label: 'Home' },
  { screen: 'students', label: 'Students' },
  { screen: 'sections', label: 'Classes' },
  { screen: 'auto', label: 'Auto-schedule' },
  { screen: 'data', label: 'Import and export' },
  { screen: 'settings', label: 'Settings' }
]

export default function App() {
  const store = useStore()
  const [find, setFind] = useState('')
  const { state, route } = store

  if (!state && route.screen !== 'data') {
    return (
      <>
        <main className="welcome">
          <div>
            <div className="brand">
              <span className="brand-mark" aria-hidden="true">4</span> Counselor Scheduler
            </div>
            {store.folder ? (
              <>
                <h1>This folder has no school data yet.</h1>
                <p>
                  {store.folder}
                  <br />
                  Import the school's files, or put a made-up school of 2,700 students here so everyone can try the
                  app together first.
                </p>
                <div className="row">
                  <button className="btn primary big" onClick={() => go({ screen: 'data' })}>
                    Import school data
                  </button>
                  <button className="btn big" onClick={loadDemo}>
                    Put the demo school in this folder
                  </button>
                  <button className="btn quiet" onClick={chooseFolder}>
                    Choose a different folder
                  </button>
                </div>
              </>
            ) : (
              <>
                <h1>Find every schedule problem. Fix each one in a click.</h1>
                <p>
                  Open the shared school folder to work with your students, or look around a made-up school of 2,700
                  students first. Nothing here leaves this computer.
                </p>
                <div className="row">
                  {store.desktop && (
                    <button className="btn primary big" onClick={chooseFolder}>
                      Open the school folder
                    </button>
                  )}
                  <button className={store.desktop ? 'btn big' : 'btn primary big'} onClick={loadDemo}>
                    Try the demo school
                  </button>
                </div>
              </>
            )}
          </div>
        </main>
        <Overlays />
      </>
    )
  }

  const current: Screen = route.screen === 'student' ? 'students' : route.screen
  const problems = myStudents().filter((id) => isProblem(store.issues.get(id))).length

  return (
    <div className="app">
      <aside className="rail no-print">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">4</span> Counselor Scheduler
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            go({ screen: 'students', q: find })
            setFind('')
          }}
        >
          <input
            type="search"
            aria-label="Find a student by name or ID"
            placeholder="Find a student"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            style={{ width: '100%' }}
          />
        </form>
        <nav className="nav" aria-label="Screens">
          {NAV.map((n) => (
            <button key={n.screen} aria-current={current === n.screen ? 'page' : undefined} onClick={() => go({ screen: n.screen })}>
              {n.label}
              {n.screen === 'students' && problems > 0 && <span className="tag error">{problems.toLocaleString()}</span>}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          {state && (
            <label className="field">
              Working as
              <select value={store.me} onChange={(e) => setMe(e.target.value)}>
                {counselors().map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
          <button className="btn" disabled={!store.canUndo} onClick={undo}>
            Undo last change
          </button>
          {store.folder ? (
            <button className="btn quiet" onClick={showFolder} title={store.folder}>
              Open school folder
            </button>
          ) : (
            <span className="tag warn">Demo school: changes are not saved</span>
          )}
        </div>
      </aside>
      <main className="main">
        {route.screen === 'home' && <Home />}
        {route.screen === 'students' && <Students />}
        {route.screen === 'student' && <StudentPage />}
        {route.screen === 'sections' && <Sections />}
        {route.screen === 'auto' && <AutoSchedule />}
        {route.screen === 'data' && <Data />}
        {route.screen === 'settings' && <SettingsPage />}
      </main>
      <Overlays />
    </div>
  )
}

function Overlays() {
  const { busy, progress, toast } = useStore()
  return (
    <>
      {busy && (
        <div className="busy" role="status">
          <div className="stack">
            <h2>{busy}…</h2>
            {progress !== null && (
              <div className="bar">
                <span style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
          </div>
        </div>
      )}
      {toast && (
        <div className={toast.error ? 'toast error' : 'toast'} role={toast.error ? 'alert' : 'status'}>
          {toast.text}
          {toast.undo && (
            <button className="btn quiet" onClick={undo}>
              Undo
            </button>
          )}
          <button className="btn quiet" onClick={dismissToast} aria-label="Dismiss message">
            Close
          </button>
        </div>
      )}
    </>
  )
}
