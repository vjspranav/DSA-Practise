import { useState } from 'react'
import { api, enabled } from '../sync/api'

// "Tell us what you'd like to learn or practise." Shared by Settings and onboarding. `goals` is sent along as context.
export default function RequestBox({ goals = [] }) {
  const [text, setText] = useState('')
  const [state, setState] = useState('idle')   // idle | sending | sent | offline | failed
  const [sent, setSent] = useState('')
  const [why, setWhy] = useState('')

  async function send() {
    const t = text.trim()
    if (!t || state === 'sending') return
    setState('sending')
    if (!enabled) { setState('offline'); return }
    try {
      await api.sendRequest(t, goals)
      setSent(t); setState('sent')
    } catch (e) {
      // The server's own sentence is shown for things the person can act on (too long, too many today).
      if (e.status === 400 || e.status === 429) { setWhy(e.message); setState('failed') } else { setWhy(''); setState('failed') }
    }
  }

  if (state === 'sent') {
    return (
      <div className="st-req">
        <div className="st-note ok" role="status">
          <span className="ms fill">check_circle</span>
          <div><b>Request sent.</b> Thank you, it goes straight to us.<br /><span className="st-quote">"{sent}"</span></div>
        </div>
        <div className="st-actions"><button className="btn ghost sm" onClick={() => { setText(''); setState('idle') }}>Send another</button></div>
      </div>
    )
  }
  return (
    <div className="st-req">
      <label htmlFor="st-reqt" className="st-small"><b>Tell us what you'd like to learn or practise.</b> We read every request and may add it.</label>
      <textarea id="st-reqt" value={text} maxLength={1000} onChange={e => { setText(e.target.value); if (state !== 'sending') setState('idle') }}
        placeholder="For example: graph algorithms in Python, or Go for beginners" />
      <div className="st-actions">
        <button className={`btn tone sm${state === 'sending' ? ' busy' : ''}`} onClick={send} disabled={!text.trim()}>
          <span className="ms">send</span>{state === 'sending' ? 'Sending…' : 'Send request'}
        </button>
        <span className="st-sub st-small">Optional. You can carry on without sending.</span>
      </div>
      {state === 'offline' && <p className="st-err" role="alert">Requests need the app's server, which isn't set up yet.</p>}
      {state === 'failed' && <p className="st-err" role="alert">{why || "That didn't go through. Try again in a moment."}</p>}
    </div>
  )
}
