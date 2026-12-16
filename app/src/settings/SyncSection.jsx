import { useEffect, useRef, useState } from 'react'
import { exportProgress, readBackup, applyBackup } from '../workbench/backup'
import { useSync } from '../sync/useSync'
import { statusLine, agoText, deviceIcon } from '../sync/statusText'
import { PROVIDERS } from '../sync/ProviderIcons'
import { api } from '../sync/api'
import Avatar from '../sync/Avatar'
import { Row } from './controls'
import { useOnline } from '../workbench/useOnline'
import { offlineStatus, offlineLine } from '../workbench/offlineStatus'

const NAME = { github: 'GitHub', google: 'Google' }

// "Sync & data". Export and import are always here. The account cards only appear when the app has a server to talk to.
export default function SyncSection() {
  const file = useRef(null)
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const sync = useSync()
  const online = useOnline()
  const [ready, setReady] = useState(null)
  useEffect(() => { offlineStatus().then(setReady) }, [])
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState('')
  const [acctError, setAcctError] = useState('')
  const [, tick] = useState(0)
  const { enabled, user, status, refresh } = sync

  // Fresh device list on open, and the relative times stay current.
  useEffect(() => { if (enabled && user) refresh() }, [enabled, !!user]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30000); return () => clearInterval(t) }, [])

  function doExport() { const n = exportProgress(); setNote(`Saved ${n} item${n === 1 ? '' : 's'} to a file.`); setError('') }
  async function picked(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setNote('')
    try { setPending(await readBackup(f)); setError('') } catch (err) { setPending(null); setError(err.message) }
  }
  function doImport() { try { applyBackup(pending) } catch (err) { setPending(null); setError(err.message) } }
  async function act(name, fn) {
    setBusy(name); setAcctError('')
    try { await fn() } catch (e) { setAcctError(e.message || 'That did not work. Try again.') } finally { setBusy(''); setAsking(false) }
  }

  const s = statusLine(status)
  const others = user ? PROVIDERS.filter(([p]) => !user.providers?.includes(p)) : []
  const via = user?.providers?.map(p => NAME[p] ?? p).join(' and ')
  const myDevice = (() => { try { return localStorage.getItem('dsa-device') } catch { return null } })()

  return (
    <>
      {enabled && (
        <div className="card st-pad" data-testid="sync-account">
          <div className="st-acct">
            {user ? <Avatar user={user} className="st-avatar" /> : <div className="st-avatar out"><span className="ms">person</span></div>}
            <div className="st-grow">
              <h2>{user ? user.name : 'Not signed in'}</h2>
              <span className="st-sub st-small">{user ? `Signed in with ${via}` : 'Progress is saved on this browser only.'}</span>
            </div>
            {user && (
              <span className={`st-chip ${s.tone}`} role="status"><span className={`ms${s.tone === 'busy' ? ' spin' : ''}`} aria-hidden="true">{s.icon}</span>
                {s.tone === 'ok' && user ? `${s.text}${sync.devices.length ? ` · ${sync.devices.length} device${sync.devices.length === 1 ? '' : 's'}` : ''}` : s.text}</span>
            )}
          </div>
          {user && (s.retry || status.state === 'offline') && (
            <div className="st-actions st-mt"><button className="btn ghost sm" onClick={() => sync.syncNow('manual')}><span className="ms">refresh</span>{s.retry ? 'Retry' : 'Try now'}</button></div>
          )}
          {user && status.state === 'toolarge' && <div className="st-note warn"><span className="ms">warning</span><div>{status.message}</div></div>}
          {!user && (
            <>
              <p className="st-sub st-small st-lead">Sign in with GitHub or Google and your progress follows you to any device.{!online && ' Sign in needs a connection.'}</p>
              {sync.authError && <p className="st-err" role="alert">{sync.authError}</p>}
              <div className="st-signs">
                {PROVIDERS.map(([p, name, Icon]) => online
                  ? <a key={p} className="st-signbtn" href={api.signInUrl(p, '/?settings=sync')}><Icon />Continue with {name}</a>
                  : <span key={p} className="st-signbtn off" role="link" aria-disabled="true" title="Sign in needs a connection"><Icon />Continue with {name}</span>)}
              </div>
            </>
          )}
        </div>
      )}
      {enabled && user && (
        <div className="card st-pad" data-testid="sync-devices">
          <h3>Devices</h3>
          {sync.devices.length === 0 && <p className="st-sub st-small">Devices appear here after their first sync.</p>}
          {sync.devices.map(d => (
            <div className="st-dev" key={d.id}>
              <span className="ms">{deviceIcon(d.label)}</span>
              <div className="st-grow"><b>{d.label || 'Browser'}</b><br /><span className="st-sub st-small">{d.id === myDevice ? 'This device, ' : ''}synced {agoText(d.lastSeen) ?? 'a while ago'}</span></div>
            </div>
          ))}
        </div>
      )}
      <div className="card st-pad">
        <h3>Your data</h3>
        <Row title="Export or import" desc="A JSON file of your progress, for backup or moving by hand.">
          <div className="st-opts">
            <button className="btn ghost sm" onClick={doExport}><span className="ms">download</span>Export progress</button>
            <button className="btn ghost sm" onClick={() => file.current.click()}><span className="ms">upload</span>Import progress…</button>
          </div>
        </Row>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={picked} data-testid="settings-backup-file" />
        {pending && (
          <div className="st-note">
            <span className="ms">hard_drive</span>
            <div>
              Replace progress in this browser with the file from <b>{new Date(pending.exportedAt).toLocaleString()}</b>?
              <div className="st-actions st-mt"><button className="btn ghost sm" onClick={() => setPending(null)}>Cancel</button><button className="btn fill sm" onClick={doImport}>Import</button></div>
            </div>
          </div>
        )}
        <p className="st-sub st-small st-mt" data-testid="offline-line">{offlineLine(ready)}</p>
        {error && <p className="st-err" role="alert">{error}</p>}
        {note && <p className="st-sub st-small st-mt" role="status">{note}</p>}
        {enabled && user && (
          <>
            {others.map(([p, name]) => (
              <Row key={p} title={`Link ${name}`} desc={`Add ${name} as a second way to sign in to this account.`}>
                {online
                  ? <a className="btn ghost sm" href={api.linkUrl(p, '/?settings=sync')}>Link {name}</a>
                  : <button className="btn ghost sm" disabled title="Sign in needs a connection">Link {name}</button>}
              </Row>
            ))}
            <Row title="Sign out" desc="Your progress stays on this browser.">
              <button className={`btn ghost sm${busy === 'out' ? ' busy' : ''}`} onClick={() => act('out', sync.signOut)}>Sign out</button>
            </Row>
            <Row title="Delete cloud data" desc="Removes the synced copy and its device list. Progress on this browser is kept.">
              {asking
                ? <div className="st-opts"><button className="btn ghost sm" onClick={() => setAsking(false)}>Cancel</button>
                  <button className={`btn danger sm${busy === 'del' ? ' busy' : ''}`} onClick={() => act('del', sync.deleteCloud)}><span className="ms">delete</span>Delete for good</button></div>
                : <button className="btn danger sm" onClick={() => setAsking(true)}><span className="ms">delete</span>Delete cloud data</button>}
            </Row>
            {acctError && <p className="st-err" role="alert">{acctError}</p>}
          </>
        )}
      </div>
    </>
  )
}
