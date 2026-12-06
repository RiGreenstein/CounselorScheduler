// Small shared pieces every screen uses.
import type { ReactNode } from 'react'
import type { Issue } from '../core/model'
import { go } from './store'

/** Status icon. Shape differs per status so it never relies on color alone. */
export function Icon({ kind, title }: { kind: 'error' | 'warn' | 'ok'; title?: string }) {
  const label = title ?? (kind === 'error' ? 'Problem' : kind === 'warn' ? 'Check' : 'OK')
  return (
    <svg className={`icon ${kind}`} viewBox="0 0 18 18" role="img" aria-label={label}>
      {kind === 'error' && (
        <>
          <path d="M5.6 1h6.8L17 5.6v6.8L12.4 17H5.6L1 12.4V5.6z" fill="currentColor" />
          <path d="M9 4.5v5.5M9 12.4v1.4" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {kind === 'warn' && (
        <>
          <path d="M9 1.5 17 16H1z" fill="currentColor" />
          <path d="M9 6.5v4.5M9 12.9v1.2" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
      {kind === 'ok' && (
        <>
          <circle cx="9" cy="9" r="8" fill="currentColor" />
          <path d="m5 9.3 2.7 2.7L13 6.6" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}

/** "3 problems" / "1 to check" / "OK" pill for a student's issue list. */
export function IssueTag({ issues }: { issues: Issue[] | undefined }) {
  const errors = issues?.filter((i) => i.severity === 'error').length ?? 0
  const warns = (issues?.length ?? 0) - errors
  if (errors)
    return (
      <span className="tag error">
        <Icon kind="error" /> {errors} {errors === 1 ? 'problem' : 'problems'}
      </span>
    )
  if (warns)
    return (
      <span className="tag warn">
        <Icon kind="warn" /> {warns} to check
      </span>
    )
  return (
    <span className="tag ok">
      <Icon kind="ok" /> OK
    </span>
  )
}

/** Seat-fill bar: blue under cap, amber at cap, red over. */
export function Bar({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const cls = value > max ? 'bar over' : value === max ? 'bar full' : 'bar'
  return (
    <div className={cls} role="img" aria-label={label ?? `${value} of ${max}`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  )
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row no-print">{children}</div>}
    </header>
  )
}

export function StudentLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <button className="btn quiet" onClick={() => go({ screen: 'student', student: id })}>
      {children}
    </button>
  )
}

export const ORDINAL: Record<number, string> = { 9: '9th', 10: '10th', 11: '11th', 12: '12th' }
