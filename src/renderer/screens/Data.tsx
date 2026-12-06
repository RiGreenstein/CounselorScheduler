import { useMemo, useState } from 'react'
import rawCatalog from '../../../data/catalog-2026-27.json'
import { changeListCsv, changeRows, problemListCsv, snapshotToCsv, templates } from '../../core/exportCsv'
import {
  buildSnapshot,
  FIELDS,
  guessMapping,
  IMPORT_KINDS,
  mapRows,
  parseCsv,
  type ImportFiles,
  type ImportKind,
  type Mapping,
  type Parsed
} from '../../core/importCsv'
import type { Catalog } from '../../core/model'
import { chooseFolder, isProblem, myStudents, saveSnapshot, saveText, toast, useStore } from '../store'
import { Icon, PageHead } from '../ui'
import './Data.css'

const catalog = rawCatalog as unknown as Catalog
const fileSafe = (s: string): string => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'me'
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

export default function Data() {
  const { state, desktop, folder, lead } = useStore()
  return (
    <div className="page">
      <PageHead title="Import and export" sub="Get your changes out to Synergy, or bring in fresh school data." />
      {state && <Export />}
      <section className="stack">
        <h2>Import school data</h2>
        {state && !lead ? (
          <p className="panel">Only the lead counselor can import school data. Sign in with the lead access code to do that.</p>
        ) : desktop && !folder ? (
          <div className="panel stack">
            <p>First choose the shared school folder. Imported data and every counselor's changes are kept there.</p>
            <div>
              <button className="btn primary" onClick={chooseFolder}>
                Choose the school folder
              </button>
            </div>
          </div>
        ) : (
          <Import />
        )}
      </section>
    </div>
  )
}

function Export() {
  const store = useStore()
  const state = store.state!
  const all = changeRows(state).length
  const mineCount = changeRows(state, store.ops, store.user).length
  const mine = myStudents()
  const everyone = [...state.students.keys()]
  const problems = (ids: string[]): number => ids.filter((id) => isProblem(store.issues.get(id))).length
  const who = fileSafe(store.me || store.user)

  return (
    <section className="stack">
      <h2>Export</h2>
      <div className="panel flush">
        <div className="export-row">
          <div>
            <h3>Change list for Synergy</h3>
            <p className="muted">Every class to drop and add, student by student, so the changes made here can be entered in Synergy.</p>
          </div>
          <div className="row">
            <button className="btn primary" disabled={!mineCount} onClick={() => saveText(`synergy-changes-${who}.csv`, changeListCsv(state, store.ops, store.user))}>
              My changes ({mineCount.toLocaleString()})
            </button>
            {store.lead && (
              <button className="btn" disabled={!all} onClick={() => saveText('synergy-changes-everyone.csv', changeListCsv(state))}>
                Everyone's ({all.toLocaleString()})
              </button>
            )}
          </div>
        </div>
        <div className="export-row">
          <div>
            <h3>Problem list</h3>
            <p className="muted">Each student's schedule problems in plain words, to share or work through on paper.</p>
          </div>
          <div className="row">
            <button className="btn" onClick={() => saveText(`schedule-problems-${who}.csv`, problemListCsv(state, store.issues, mine))}>
              My caseload ({problems(mine).toLocaleString()})
            </button>
            {store.lead && (
              <button className="btn" onClick={() => saveText('schedule-problems-everyone.csv', problemListCsv(state, store.issues, everyone))}>
                Everyone ({problems(everyone).toLocaleString()})
              </button>
            )}
          </div>
        </div>
        <div className="export-row" hidden={!store.lead}>
          <div>
            <h3>School data as CSV files</h3>
            <p className="muted">The data as it was imported, in the same files Import reads. Useful as a backup or to see the expected layout.</p>
          </div>
          <div className="row">
            {IMPORT_KINDS.map((k) => (
              <button key={k.kind} className="btn" onClick={() => saveText(k.file, snapshotToCsv(state.snap).find((f) => f.kind === k.kind)!.text)}>
                {k.file}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

interface Chosen {
  name: string
  parsed: Parsed
  mapping: Mapping
}

const mapKey = (kind: ImportKind, headers: string[]): string => `cs.map.${kind}.${headers.join('|')}`

function Import() {
  const store = useStore()
  const [files, setFiles] = useState<Partial<Record<ImportKind, Chosen>>>({})
  const [active, setActive] = useState<ImportKind | 'finish'>('students')

  const results = useMemo(() => {
    const out: Partial<Record<ImportKind, { records: unknown[]; errors: string[] }>> = {}
    for (const { kind } of IMPORT_KINDS) {
      const f = files[kind]
      if (f) out[kind] = mapRows(kind, f.parsed.rows, f.mapping)
    }
    return out
  }, [files])

  const ready = IMPORT_KINDS.every((k) => !k.required || (results[k.kind]?.records.length ?? 0) > 0)
  const built = useMemo(
    () =>
      ready
        ? buildSnapshot(
            Object.fromEntries(Object.entries(results).map(([k, r]) => [k, r!.records])) as unknown as ImportFiles,
            catalog,
            `School data imported ${new Date().toLocaleDateString()}`
          )
        : null,
    [ready, results]
  )

  async function choose(kind: ImportKind, file: File | undefined): Promise<void> {
    if (!file) return
    try {
      const parsed = parseCsv(await file.text())
      const saved = localStorage.getItem(mapKey(kind, parsed.headers))
      setFiles((prev) => ({ ...prev, [kind]: { name: file.name, parsed, mapping: saved ? JSON.parse(saved) : guessMapping(kind, parsed.headers) } }))
    } catch (err) {
      toast(`Could not read ${file.name}: ${(err as Error).message}`, { error: true })
    }
  }

  function remap(kind: ImportKind, field: string, header: string): void {
    const f = files[kind]!
    const mapping = { ...f.mapping, [field]: header }
    localStorage.setItem(mapKey(kind, f.parsed.headers), JSON.stringify(mapping))
    setFiles({ ...files, [kind]: { ...f, mapping } })
  }

  const order: (ImportKind | 'finish')[] = [...IMPORT_KINDS.map((k) => k.kind), 'finish']

  return (
    <ol className="steps">
      {IMPORT_KINDS.map((k, i) => {
        const f = files[k.kind]
        const res = results[k.kind]
        const open = active === k.kind
        const fields = FIELDS[k.kind]
        return (
          <li key={k.kind} className={open ? 'step open' : 'step'}>
            <button className="step-head" aria-expanded={open} onClick={() => setActive(open ? 'finish' : k.kind)}>
              <span className="step-num" aria-hidden="true">{i + 1}</span>
              <span className="grow">
                <strong>{k.label}</strong> <span className="muted">{k.required ? 'needed' : 'optional'}</span>
              </span>
              {!res ? (
                <span className="tag">No file yet</span>
              ) : res.records.length === 0 ? (
                <span className="tag error">
                  <Icon kind="error" /> Nothing usable
                </span>
              ) : res.errors.length ? (
                <span className="tag warn">
                  <Icon kind="warn" /> {plural(res.records.length, 'row', 'rows')}, {res.errors.length.toLocaleString()} skipped
                </span>
              ) : (
                <span className="tag ok">
                  <Icon kind="ok" /> {plural(res.records.length, 'row', 'rows')}
                </span>
              )}
            </button>
            {open && (
              <div className="step-body stack">
                <p className="muted">{k.what}</p>
                <div className="row">
                  <label className="field">
                    {f ? `Chosen: ${f.name}. Choose a different file` : `Choose the ${k.label.toLowerCase()} file (.csv)`}
                    <input type="file" accept=".csv,text/csv" onChange={(e) => choose(k.kind, e.target.files?.[0])} />
                  </label>
                  <button className="btn quiet" onClick={() => saveText(`${k.kind}-template.csv`, templates().find((t) => t.kind === k.kind)!.text)}>
                    Download a blank template
                  </button>
                </div>

                {f && res && (
                  <>
                    {f.parsed.rows.length === 0 ? (
                      <p role="alert">This file has no rows under its header line.</p>
                    ) : (
                      <>
                        <h3>Which column is which?</h3>
                        <div className="mapping">
                          {fields.map((fd) => (
                            <label key={fd.key} className="field">
                              <span>
                                {fd.label}
                                {!fd.required && ' (optional)'}
                              </span>
                              <select
                                value={f.mapping[fd.key] ?? ''}
                                aria-invalid={fd.required && !f.mapping[fd.key]}
                                onChange={(e) => remap(k.kind, fd.key, e.target.value)}
                              >
                                <option value="">{fd.required ? 'Choose a column' : 'Not in this file'}</option>
                                {f.parsed.headers.map((h) => (
                                  <option key={h}>{h}</option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>

                        <div className="panel flush preview">
                          <table className="table">
                            <caption className="muted small">First {Math.min(5, f.parsed.rows.length)} rows as the app reads them</caption>
                            <thead>
                              <tr>
                                {fields.map((fd) => (
                                  <th key={fd.key}>{fd.label}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {f.parsed.rows.slice(0, 5).map((row, r) => (
                                <tr key={r}>
                                  {fields.map((fd) => (
                                    <td key={fd.key}>{f.mapping[fd.key] ? row[f.mapping[fd.key]] : ''}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {res.errors.length > 0 && (
                          <div className="stack" role="alert">
                            <p className="row">
                              <Icon kind={res.records.length ? 'warn' : 'error'} />
                              <strong>
                                {res.records.length
                                  ? `${plural(res.errors.length, 'row', 'rows')} will be skipped.`
                                  : 'Nothing can be read from this file yet.'}
                              </strong>
                            </p>
                            <ul className="errors">
                              {res.errors.slice(0, 5).map((e, n) => (
                                <li key={n}>{e}</li>
                              ))}
                              {res.errors.length > 5 && <li className="muted">and {(res.errors.length - 5).toLocaleString()} more</li>}
                            </ul>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}

                <div>
                  <button className="btn" onClick={() => setActive(order[i + 1])}>
                    {f ? 'Continue' : k.required ? 'Skip for now' : 'Skip'}
                  </button>
                </div>
              </div>
            )}
          </li>
        )
      })}

      <li className={active === 'finish' ? 'step open' : 'step'}>
        <button className="step-head" aria-expanded={active === 'finish'} onClick={() => setActive('finish')}>
          <span className="step-num" aria-hidden="true">{IMPORT_KINDS.length + 1}</span>
          <span className="grow">
            <strong>Check and import</strong>
          </span>
        </button>
        {active === 'finish' && (
          <div className="step-body stack">
            {!built ? (
              <p className="muted">
                Still needed:{' '}
                {IMPORT_KINDS.filter((k) => k.required && !(results[k.kind]?.records.length ?? 0))
                  .map((k) => k.label.toLowerCase())
                  .join(', ')}
                .
              </p>
            ) : (
              <>
                <p>
                  Ready to import {plural(built.snapshot.students.length, 'student', 'students')},{' '}
                  {plural(built.snapshot.sections.length, 'class', 'classes')},{' '}
                  {plural(built.snapshot.enrollments.length, 'schedule row', 'schedule rows')} and{' '}
                  {plural(built.snapshot.requests.length, 'course request', 'course requests')}, for{' '}
                  {plural(built.snapshot.settings.counselors.length, 'counselor', 'counselors')}.
                </p>
                {built.warnings.length > 0 && (
                  <ul className="errors">
                    {built.warnings.map((w, n) => (
                      <li key={n}>{w}</li>
                    ))}
                  </ul>
                )}
                {store.state && (
                  <p className="row">
                    <Icon kind="warn" />
                    <span>
                      This replaces the school data everyone is working from.
                      {store.ops.length > 0 && ` The ${plural(store.ops.length, 'change', 'changes')} made so far stay on disk but are no longer applied, so export the change list first if Synergy does not have them yet.`}
                    </span>
                  </p>
                )}
                <div>
                  <button className="btn primary big" onClick={() => saveSnapshot(built.snapshot)}>
                    {store.state ? 'Import and replace school data' : 'Import school data'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </li>
    </ol>
  )
}
