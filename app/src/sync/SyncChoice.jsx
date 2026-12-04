import { useState } from 'react'
import { api } from './api'
import { exportProgress, downloadBackup, buildBackupFrom } from '../workbench/backup'
import { describe } from '../onboarding/summary'

const ic = (name, cls = '') => <span className={`ms ${cls}`} aria-hidden="true">{name}</span>

const CHOICES = [
  ['merge', 'Keep both', 'Merge them. If a lesson is in both, the newer one wins.', 'merge', true],
  ['account', 'Use my account', "Replace the progress on this browser with your account's. We download a backup of this browser first.", 'cloud'],
  ['browser', 'Use this browser', "Replace the account's progress with what is saved here. We download a backup of the account first.", 'computer'],
]

// Both this browser and the signed-in account hold progress. `local` and `remote` are summaries (summarizeLocal);
// `client` is the sync client. Doing a choice first downloads the backup it promises, then calls onDone({ choice, changed, values }),
// where `changed` lists the local keys the choice rewrote (the caller reloads when there are any).
export default function SyncChoice({ local, remote, client, onDone }) {
  const [choice, setChoice] = useState('merge')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  async function run() {
    setBusy(true); setError('')
    try {
      let changed = [], values = {}
      if (choice === 'merge') {
        const st = await client.pullMergePush()
        if (st.state === 'offline' || st.state === 'error') throw new Error(st.message || 'Could not reach your account.')
        changed = st.changed || []
      } else if (choice === 'account') {
        if (!exportProgress()) throw new Error("Couldn't save a backup, so nothing was replaced.")
        changed = client.adoptRemote((await api.getSync()).keys || {})
        values = changed.values || {}
      } else {
        const keys = (await api.getSync()).keys || {}
        const values = Object.fromEntries(Object.entries(keys).map(([k, r]) => [k, r.value]))
        downloadBackup(buildBackupFrom(values))
        const st = await client.overwriteRemote()
        if (st.state !== 'idle') throw new Error(st.message || 'Could not save to your account.')
      }
      if (changed.length) window.dispatchEvent(new CustomEvent('dsa-sync-applied', { detail: { keys: changed } }))
      setDone(choice)
      onDone({ choice, changed })
    } catch (e) {
      setError(e.message || 'That did not work. Try again.')
    } finally {
      setBusy(false); setAsking(false)
    }
  }
  function go() { if (choice === 'browser' && !asking) setAsking(true); else run() }

  if (done) {
    const text = { merge: 'Both are merged and saved to your account.', account: "This browser now matches your account. A backup of the old progress was downloaded.", browser: "Your account now matches this browser. A backup of the old account copy was downloaded." }[done]
    return <div className="ob-note sugg" role="status">{ic('check_circle', 'fill')}<div><b>Done.</b> {text}</div></div>
  }
  return (
    <>
      <div className="ob-note">{ic('hard_drive')}<div><b>On this browser</b><br />{describe(local)}</div></div>
      <div className="ob-note">{ic('cloud')}<div><b>In your account</b><br />{describe(remote)}</div></div>
      <p className="ob-lead ob-mt">They differ. What should we do?</p>
      <div className="ob-keep" role="radiogroup" aria-label="Progress">
        {CHOICES.map(([v, t, d, icon, rec]) => (
          <button key={v} className={`ob-pk${choice === v ? ' on' : ''}`} role="radio" aria-checked={choice === v} onClick={() => { setChoice(v); setAsking(false) }}>
            {ic(icon, 'ic')}<span className="tx"><b>{t}</b><span>{d}</span></span>{rec && <span className="ob-chip pri">Recommended</span>}<span className="rad" />
          </button>
        ))}
      </div>
      {asking && (
        <div className="ob-note warn" role="alertdialog" aria-label="Confirm use this browser">
          {ic('warning')}<div><b>Replace your account's progress?</b> This replaces the progress saved in your account. A backup of it downloads first.</div>
        </div>
      )}
      {error && <div className="ob-note warn" role="alert">{ic('error')}<div>{error}</div></div>}
      <div className="ob-actions ob-mt">
        {asking && <button className="btn ghost sm" onClick={() => setAsking(false)}>Cancel</button>}
        <button className={`btn ${asking ? 'danger' : 'fill'} sm${busy ? ' busy' : ''}`} onClick={go} data-testid="syncchoice-go">
          {asking ? <>{ic('download')}Download backup and replace</> : 'Continue'}
        </button>
      </div>
    </>
  )
}
