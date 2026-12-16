import { useState } from 'react'
import { LESSONS as REVISE } from '../data/foundations/index.js'
import { LESSONS as LEARN } from '../data/cpp-learn/index.js'
import { LESSONS as RUST } from '../data/rust/index.js'
import { PROBLEMS } from '../data/problems'
import RequestBox from '../settings/RequestBox'
import { EditorRows } from '../settings/EditorSection'
import { describe } from './summary'
import { api } from '../sync/api'
import { PROVIDERS } from '../sync/ProviderIcons'
import SyncChoice from '../sync/SyncChoice'
import { useOnline } from '../workbench/useOnline'

const ic = (name, cls = '') => <span className={`ms ${cls}`} aria-hidden="true">{name}</span>

// The cards of step 1. `part` links a card to the summary part that holds its progress; `land` is where it opens.
export const GOALS = [
  { k: 'learn', part: 'cpp-learn', title: 'Learn C++ from zero', desc: `${LEARN.length} lessons, with Python comparisons`, icon: 'school', opens: 'C++ › Learn', land: { mode: 'foundations', track: 'cpp', path: 'learn' } },
  { k: 'revise', part: 'cpp-revise', title: 'Brush up C++ you once knew', desc: `${REVISE.length} code-first lessons`, icon: 'update', opens: 'C++ › Revise', land: { mode: 'foundations', track: 'cpp', path: 'revise' } },
  { k: 'rust', part: 'rust', title: 'Learn Rust', desc: `${RUST.length} lessons, compared with C++`, icon: 'deployed_code', opens: 'Rust', land: { mode: 'foundations', track: 'rust' } },
  { k: 'solve', part: 'problems', title: 'Solve problems', desc: `${PROBLEMS.length} problems with tests, for interview practice`, icon: 'bolt', opens: 'Problems', land: { mode: 'problems' } },
]
export const STEP_NAMES = ['What to do', 'Where to start', 'Editor basics', 'Sync and progress']
export const PROBLEMS_TOTAL = PROBLEMS.length

function GoalCard({ g, on, onToggle, chip }) {
  return (
    <button className={`ob-gc${on ? ' on' : ''}`} role="checkbox" aria-checked={on} onClick={onToggle}>
      <span className="top">{ic(g.icon, 'ic')}<b>{g.title}</b>{ic(on ? 'check_circle' : 'radio_button_unchecked', `chk${on ? ' fill' : ''}`)}</span>
      <span className="d">{g.desc}</span>
      {g.opens && <span className="opens">{ic('arrow_forward')}Opens {g.opens}{chip && <span className="ob-chip">{chip}</span>}</span>}
    </button>
  )
}

export function StepGoals({ goals, onToggle, summary, suggestion, onUseSuggestion, sendGoals }) {
  const part = id => summary.parts.find(p => p.id === id)
  return (
    <>
      <h2>What do you want to do?</h2>
      <p className="ob-lead">Pick everything that applies. Each card says what it opens, and you can change this later in Settings.</p>
      {summary.has && (
        <div className="ob-note sugg" role="status">
          {ic('history')}
          <div>
            <b>We found progress in this browser.</b><br />
            {describe(summary)}.
            {suggestion && <><br />{suggestion.reason}<div className="ob-mt"><button className="btn sm" onClick={onUseSuggestion}>Use this suggestion</button></div></>}
          </div>
        </div>
      )}
      <div className="ob-cards">
        {GOALS.map(g => {
          const p = part(g.part)
          return <GoalCard key={g.k} g={g} on={goals.includes(g.k)} onToggle={() => onToggle(g.k)} chip={p && `${p.done} of ${p.total} here`} />
        })}
        <GoalCard g={{ icon: 'lightbulb', title: 'Something else', desc: 'Not here yet? Tell us and we may add it.' }}
          on={goals.includes('other')} onToggle={() => onToggle('other')} />
        {goals.includes('other') && <div className="ob-req"><RequestBox goals={sendGoals} /></div>}
      </div>
    </>
  )
}

function Pick({ g, on, onPick }) {
  return (
    <button className={`ob-pk${on ? ' on' : ''}`} role="radio" aria-checked={on} onClick={onPick}>
      {ic(g.icon, 'ic')}<span className="tx"><b>{g.title}</b><span>Opens {g.opens}</span></span><span className="rad" />
    </button>
  )
}

export function StepStart({ picks, start, onPick, hasOther, suggestRevise }) {
  const list = picks.length ? picks : GOALS
  const lead = picks.length > 1 ? 'You picked more than one. The rest stay one click away in the left list.'
    : hasOther ? 'Your request is noted. Until it is added, pick somewhere to look around.' : 'Pick one.'
  return (
    <>
      <h2>Where do you want to start?</h2>
      <p className="ob-lead">{lead}</p>
      <div className="ob-pick" role="radiogroup" aria-label="Where to start">
        {list.map(g => <Pick key={g.k} g={g} on={g.k === start} onPick={() => onPick(g.k)} />)}
      </div>
      {suggestRevise && start === 'revise' && (
        <div className="ob-note">{ic('auto_awesome')}<div><b>Suggested.</b> C++ Revise picks up where you left off.</div></div>
      )}
    </>
  )
}

export function StepEditor() {
  return (
    <>
      <h2>Editor basics</h2>
      <p className="ob-lead">How code feels while you type. These apply at once, and you can change them any time in Settings.</p>
      <EditorRows />
    </>
  )
}

const keepOpts = signedIn => [
  ['keep', 'Keep it', signedIn ? 'Add this progress to your account. Nothing is lost.' : 'Your progress stays on this browser, untouched.', 'inventory_2', true],
  ['fresh', 'Start fresh', signedIn ? 'Begin at zero. We download a backup file first, so nothing is lost for good.' : 'Begin at zero. We download a backup file first, so nothing is lost for good.', 'restart_alt'],
]

const authNote = msg => msg && <div className="ob-note warn" role="alert">{ic('error')}<div>{msg}</div></div>

// Sign in (optional), then what to do with progress. Branches:
//   signed out, or signed in with an empty account   -> keep this browser's progress / start fresh (the browser-only branch)
//   signed in, both sides have progress              -> SyncChoice (keep both / use my account / use this browser)
//   signed in, only the account has progress         -> "Welcome back", loaded when onboarding finishes
function AccountBlock({ sync, onBeforeSignIn }) {
  const online = useOnline()
  if (!sync.enabled) return null
  if (sync.user) {
    const via = sync.user.providers?.map(p => (p === 'github' ? 'GitHub' : p === 'google' ? 'Google' : p)).join(' and ')
    return <div className="ob-signed"><span className="ob-chip ok">{ic('cloud_done')}Signed in as {sync.user.name}{via ? ` with ${via}` : ''}</span></div>
  }
  return (
    <>
      {authNote(sync.authError)}
      <div className="ob-signs">
        {PROVIDERS.map(([p, name, Icon]) => (online
          ? <a key={p} className="ob-signbtn" href={api.signInUrl(p, '/?onboard=1')} onClick={onBeforeSignIn}><Icon />Continue with {name}</a>
          : <span key={p} className="ob-signbtn off" role="link" aria-disabled="true" title="Sign in needs a connection"><Icon />Continue with {name}</span>
        ))}
      </div>
    </>
  )
}

export function StepSync({ summary, choice, onChoice, cleared, failed, onConfirmFresh, sync, remote, onChoiceDone, onBeforeSignIn }) {
  const [asking, setAsking] = useState(false)
  const signedIn = !!sync.user
  const accountOn = sync.enabled
  const heading = accountOn
    ? <><h2>Keep your progress with you</h2><p className="ob-lead">Sign in with GitHub or Google and your progress follows you to any device. Optional.</p></>
    : null
  const block = <AccountBlock sync={sync} onBeforeSignIn={onBeforeSignIn} />

  if (signedIn && !cleared) {
    if (remote.phase === 'loading' || remote.phase === 'idle') {
      return <>{heading}{block}<div className="ob-note" role="status">{ic('progress_activity', 'spin')}<div>Checking your account…</div></div></>
    }
    if (remote.phase === 'error') {
      return <>{heading}{block}<div className="ob-note warn" role="alert">{ic('cloud_off')}<div><b>Couldn't reach your account.</b> You can finish now. Your progress stays on this browser and syncs once the connection is back.</div></div></>
    }
    if (summary.has && remote.summary.has) {
      return <>{heading}{block}<SyncChoice local={summary} remote={remote.summary} client={sync.client} onDone={onChoiceDone} /></>
    }
    if (remote.summary.has) {
      return <>{heading}{block}<div className="ob-note sugg" role="status">{ic('cloud_done', 'fill')}<div><b>Welcome back.</b><br />Your account has {describe(remote.summary)}. We will load it when you finish.</div></div></>
    }
  }

  if (!summary.has && !cleared) {
    return (
      <>
        {heading ?? <h2>Your progress</h2>}
        {block}
        <p className="ob-lead ob-mt">{signedIn ? 'Nothing saved here or in your account yet, so you start fresh. Progress syncs as you go.'
          : accountOn ? 'No saved progress found, so you start fresh. You can sign in later from Settings.'
            : 'No saved progress found, so you start fresh. Progress is saved in this browser as you go.'}</p>
      </>
    )
  }
  if (cleared) {
    return (
      <>
        {heading ?? <h2>Your progress</h2>}
        {block}
        <div className="ob-note sugg" role="status">{ic('check_circle', 'fill')}<div><b>Backup downloaded.</b> This browser now starts fresh. The backup file can be imported again from Settings.</div></div>
      </>
    )
  }
  const pick = v => { onChoice(v); setAsking(v === 'fresh') }
  return (
    <>
      {heading ?? <h2>What should we do with your progress?</h2>}
      {block}
      {!accountOn && <p className="ob-lead">This browser already holds some. Everything stays on this device unless you say otherwise.</p>}
      <div className="ob-note">{ic('hard_drive')}<div><b>On this browser</b><br />{describe(summary)}</div></div>
      <div className="ob-keep" role="radiogroup" aria-label="Saved progress">
        {keepOpts(signedIn).map(([v, t, d, icon, rec]) => (
          <button key={v} className={`ob-pk${choice === v ? ' on' : ''}`} role="radio" aria-checked={choice === v} onClick={() => pick(v)}>
            {ic(icon, 'ic')}<span className="tx"><b>{t}</b><span>{d}</span></span>{rec && <span className="ob-chip pri">Recommended</span>}<span className="rad" />
          </button>
        ))}
      </div>
      {failed && <div className="ob-note warn" role="alert">{ic('error')}<div>Couldn't save a backup, so nothing was cleared.</div></div>}
      {asking && (
        <div className="ob-note warn" role="alertdialog" aria-label="Confirm start fresh">
          {ic('warning')}
          <div>
            <b>Start fresh?</b> This clears the progress and saved code in this browser. A backup file downloads first.
            <div className="ob-actions ob-mt">
              <button className="btn ghost sm" onClick={() => { setAsking(false); onChoice('keep') }}>Cancel</button>
              <button className="btn danger sm" onClick={() => { setAsking(false); onConfirmFresh() }}>{ic('download')}Download backup and start fresh</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
