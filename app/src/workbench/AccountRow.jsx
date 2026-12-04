import { useEffect, useState } from 'react'
import { useSync } from '../sync/useSync'
import { statusLine } from '../sync/statusText'
import Avatar from '../sync/Avatar'
import { openSettings } from '../settings/nav'

// The quiet row at the bottom of the drawer: the account (or "Sign in") and sync status. Opens Settings on Sync & data.
// Renders nothing when the app has no server configured.
export default function AccountRow() {
  const { enabled, phase, user, status } = useSync()
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30000); return () => clearInterval(t) }, [])
  if (!enabled || phase === 'loading') return null
  if (!user) {
    return (
      <button className="acct" onClick={() => openSettings('sync')} aria-label="Sign in" data-testid="account-row">
        <span className="avatar out"><span className="ms">person</span></span>
        <span className="acct-tx"><b>Sign in</b><small>Keep progress across devices</small></span>
      </button>
    )
  }
  const s = statusLine(status)
  return (
    <button className="acct" onClick={() => openSettings('sync')} aria-label={`Account ${user.name}. ${s.text}`} data-testid="account-row">
      <Avatar user={user} className="avatar" />
      <span className="acct-tx">
        <b>{user.name}</b>
        <small className={`acct-st ${s.tone}`}><span className={`ms${s.tone === 'busy' ? ' spin' : ''}`} aria-hidden="true">{s.icon}</span>{s.text}</small>
      </span>
    </button>
  )
}
