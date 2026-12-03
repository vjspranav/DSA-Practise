import { useRef, useState } from 'react'
import { exportProgress, readBackup, applyBackup } from '../workbench/backup'
import { API_URL } from '../sync/api'
import { Row } from './controls'

// "Sync & data". Export and import are always here. The account card only appears when the app has a server to talk to.
export default function SyncSection() {
  const file = useRef(null)
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  function doExport() { const n = exportProgress(); setNote(`Saved ${n} item${n === 1 ? '' : 's'} to a file.`); setError('') }
  async function picked(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setNote('')
    try { setPending(await readBackup(f)); setError('') } catch (err) { setPending(null); setError(err.message) }
  }
  function doImport() { try { applyBackup(pending) } catch (err) { setPending(null); setError(err.message) } }

  return (
    <>
      {API_URL && (
        <div className="card st-pad">
          <div className="st-acct">
            <div className="st-avatar out"><span className="ms">person</span></div>
            <div className="st-grow"><h2>Not signed in</h2><span className="st-sub st-small">Progress is saved on this browser only.</span></div>
          </div>
          <p className="st-sub st-small st-lead">Sign in with GitHub or Google and your progress follows you to any device.</p>
          <div className="st-signs">
            <a className="st-signbtn" href={`${API_URL}/auth/github`}>Continue with GitHub</a>
            <a className="st-signbtn" href={`${API_URL}/auth/google`}>Continue with Google</a>
          </div>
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
        {error && <p className="st-err" role="alert">{error}</p>}
        {note && <p className="st-sub st-small st-mt" role="status">{note}</p>}
      </div>
    </>
  )
}
