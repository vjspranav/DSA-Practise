import { useEffect, useMemo, useRef, useState } from 'react'
import { useSettings, useResolvedTheme } from '../settings/useSettings'
import { saveSettings } from '../settings/settings'
import { exportProgress } from '../workbench/backup'
import { summarizeLocal, suggest, storageFromKeys, PROGRESS_KEYS } from './summary'
import { useSync } from '../sync/useSync'
import { api } from '../sync/api'
import { BOOT } from '../sync/boot'
import { GOALS, PROBLEMS_TOTAL, STEP_NAMES, StepGoals, StepStart, StepEditor, StepSync } from './steps'
import '../workbench/workbench.css'
import '../settings/settings.css'
import './onboarding.css'

const SUGGEST_KEY = { 'cpp-learn': 'learn', 'cpp-revise': 'revise', rust: 'rust', problems: 'solve' }
const store = () => { try { return window.localStorage } catch { return { getItem: () => null, setItem: () => {}, removeItem: () => {} } } }

// First-run page over the shell (the shell stays mounted and inert). onFinish({ land, fresh }) lands the chosen track;
// onSkip() just closes. Choices that are settings write dsa-settings; "Start fresh" clears the synced progress keys
// (never dsa-settings) after downloading a backup.
const DRAFT_KEY = 'dsa-onboard-draft'
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY)) ?? {} } catch { return {} } }

export default function Onboarding({ onFinish, onSkip }) {
  const [settings, update] = useSettings()
  const theme = useResolvedTheme(settings.theme)
  const summary = useMemo(() => summarizeLocal(store(), { problemsTotal: PROBLEMS_TOTAL }), [])
  const suggestion = useMemo(() => suggest(summary), [summary])
  const sync = useSync()
  // Coming back from the sign-in redirect: land on the last step with the earlier answers.
  const [draft] = useState(() => (BOOT.onboard ? readDraft() : {}))
  const [step, setStep] = useState(BOOT.onboard ? 3 : 0)
  const [goals, setGoals] = useState(Array.isArray(draft.goals) ? draft.goals : [])
  const [start, setStart] = useState(draft.start ?? null)
  const [choiceDone, setChoiceDone] = useState(null)   // { choice, changed } once SyncChoice has run
  const [remote, setRemote] = useState({ phase: 'idle', summary: null })
  const [choice, setChoice] = useState('keep')
  const [cleared, setCleared] = useState(false)
  const [failed, setFailed] = useState(false)
  const head = useRef(null)

  const picks = GOALS.filter(g => goals.includes(g.k))
  const startK = picks.length ? (picks.some(g => g.k === start) ? start : picks[0].k) : (start ?? 'learn')
  // Step 2 is skipped when exactly one track is picked.
  const skipsStart = picks.length === 1
  const last = step === 3

  useEffect(() => { head.current?.focus() }, [])
  const opener = useRef(document.activeElement)
  useEffect(() => () => setTimeout(() => { const o = opener.current; if (o?.isConnected) o.focus() }, 0), [])

  // Step 4 with an account: look at what the account holds, to pick the branch.
  const signedIn = !!sync.user
  useEffect(() => {
    if (step !== 3 || !signedIn) return
    let live = true
    setRemote({ phase: 'loading', summary: null })
    api.getSync().then(r => { if (live) setRemote({ phase: 'ready', summary: summarizeLocal(storageFromKeys(r.keys || {}), { problemsTotal: PROBLEMS_TOTAL }) }) })
      .catch(() => { if (live) setRemote({ phase: 'error', summary: null }) })
    return () => { live = false }
  }, [step, signedIn])
  const bothHave = signedIn && summary.has && remote.phase === 'ready' && remote.summary.has
  const saveDraft = () => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ goals, start })) } catch { /* blocked */ } }

  const toggle = k => setGoals(g => (g.includes(k) ? g.filter(x => x !== k) : [...g, k]))
  const useSuggestion = () => {
    const have = summary.parts.map(p => SUGGEST_KEY[p.id]).filter(k => k !== 'solve')
    const want = [...new Set([...have, ...(suggestion.goal === 'problems' ? ['solve'] : [SUGGEST_KEY[suggestion.goal]])])]
    setGoals(want)
    setStart(have[0] ?? want[0])
  }
  const go = d => setStep(s => {
    let n = s + d
    if (n === 1 && skipsStart) n += d
    return Math.max(0, Math.min(3, n))
  })

  function confirmFresh() {
    // Never clear without a backup: if the download can't be made, keep everything and say so.
    let saved = 0
    try { saved = exportProgress() } catch { saved = 0 }
    if (!saved) { setFailed(true); return }
    setFailed(false)
    for (const k of PROGRESS_KEYS) { try { store().removeItem(k) } catch { /* blocked */ } }
    setCleared(true)
  }

  function finish() {
    const g = GOALS.find(x => x.k === startK)
    const rustOnly = goals.includes('rust') && !goals.includes('learn') && !goals.includes('revise')
    const prev = id => settings.tracks.find(t => t.id === id)
    const cpp = { id: 'cpp', show: prev('cpp')?.show !== false, opens: goals.includes('revise') && !goals.includes('learn') ? 'revise' : 'learn' }
    const rust = { id: 'rust', show: goals.includes('rust') || prev('rust')?.show !== false }
    const patch = { goals, tracks: rustOnly ? [rust, cpp] : [cpp, rust] }
    update(patch)
    saveSettings(store(), { ...settings, ...patch })   // written now: a fresh start reloads the page right after
    onFinish({ land: g.land, fresh: cleared, reload: !!choiceDone?.changed?.length, adopted: choiceDone?.values })
  }

  const canNext = step !== 0 || goals.length > 0
  return (
    <div className="fnd st ob" data-theme={theme} role="dialog" aria-modal="true" aria-label="Set up">
      <div className="st-hdr">
        <span className="st-grow" />
        <button className="btn ghost sm" onClick={() => onSkip({ fresh: cleared, reload: !!choiceDone?.changed?.length, adopted: choiceDone?.values })}>Skip for now</button>
      </div>
      <div className="st-view">
        <div className="ob-hero">
          <h1 ref={head} tabIndex={-1}>Welcome. Let's set things up.</h1>
          <p>Four short steps, about a minute. Everything stays editable in Settings.</p>
        </div>
        <div className="st-wrap ob-wrap">
          <ol className="st-nav ob-steps" aria-label="Steps">
            {STEP_NAMES.map((n, j) => (
              <li key={n} className={`st-mi${j === step ? ' on' : ''}`} aria-current={j === step ? 'step' : undefined}>
                <span className={`ob-chip${j < step ? ' ok' : j === step ? ' pri' : ''}`}>{j < step ? <span className="ms">check</span> : j + 1}</span>
                <b>{n}</b>
              </li>
            ))}
          </ol>
          <div className="card st-pad ob-card">
            <div className="ob-body" key={step}>
              {step === 0 && <StepGoals goals={goals} onToggle={toggle} summary={summary} suggestion={suggestion} onUseSuggestion={useSuggestion} sendGoals={goals} />}
              {step === 1 && <StepStart picks={picks} start={startK} onPick={setStart} hasOther={goals.includes('other')} suggestRevise={summary.has} />}
              {step === 2 && <StepEditor />}
              {step === 3 && <StepSync summary={summary} choice={choice} onChoice={setChoice} cleared={cleared} failed={failed} onConfirmFresh={confirmFresh}
                sync={sync} remote={remote} onChoiceDone={setChoiceDone} onBeforeSignIn={saveDraft} />}
            </div>
            <div className="ob-nav">
              <button className="btn ghost" onClick={() => go(-1)} style={{ visibility: step ? 'visible' : 'hidden' }}>Back</button>
              <button className="btn fill" disabled={!canNext || (last && choice === 'fresh' && !cleared) || (last && bothHave && !choiceDone)} onClick={() => (last ? finish() : go(1))}>{last ? 'Finish' : 'Next'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
