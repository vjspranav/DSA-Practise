import { useCallback, useEffect, useState } from 'react'
import { useWasmClang } from './runtime/useWasmClang'
import { useFoundationsStore } from './foundations/useFoundationsStore'
import Foundations from './foundations/Foundations'
import RustTrack from './rust/RustTrack'
import CppLearnTrack from './cpp-learn/CppLearnTrack'
import Problems from './problems/Problems'
import { SettingsProvider } from './settings/useSettings'
import { onOpenSettings } from './settings/nav'
import SettingsPage from './settings/SettingsPage'
import Onboarding from './onboarding/Onboarding'
import { PROGRESS_KEYS } from './onboarding/summary'
import { SyncProvider, useSync, hasAccountHint } from './sync/useSync'
import { BOOT } from './sync/boot'
import UpdateBar from './workbench/UpdateBar'

const MODE_KEY = 'dsa-mode'
const TRACK_KEY = 'dsa-track'
const PATH_KEY = 'dsa-cpp-path'
const ONBOARDED_KEY = 'dsa-onboarded'

function read(key) { try { return localStorage.getItem(key) } catch { return null } }
function write(key, v) { try { localStorage.setItem(key, v) } catch { /* storage blocked */ } }

// Learn | Revise inside the C++ track. With no saved choice, Learn is the default until a Revise lesson has been
// passed; the resolved default is saved at once so later progress in the other path does not flip it.
function initialPath() {
  const saved = read(PATH_KEY)
  if (saved === 'learn' || saved === 'revise') return saved
  let resolved = 'learn'
  try {
    const lessons = JSON.parse(read('dsa-foundations'))?.lessons ?? {}
    if (Object.values(lessons).some(r => r?.passedAt)) resolved = 'revise'
  } catch { /* unreadable progress: Learn */ }
  write(PATH_KEY, resolved)
  return resolved
}

export default function App() {
  return <SettingsProvider><SyncProvider><AppInner /></SyncProvider></SettingsProvider>
}

function AppInner() {
  const [mode, setMode] = useState(() => read(MODE_KEY) === 'problems' ? 'problems' : 'foundations')
  const [track, setTrack] = useState(() => read(TRACK_KEY) === 'rust' ? 'rust' : 'cpp')
  const [path, setPath] = useState(initialPath)
  // One compiler worker and one set of shared prefs (theme, collapsed drawer, open groups) for both modes.
  useWasmClang()
  const store = useFoundationsStore()

  function switchMode(next) {
    write(MODE_KEY, next)
    setMode(next)
  }
  function switchTrack(next) {
    write(TRACK_KEY, next)
    setTrack(next)
  }

  function switchPath(next) {
    write(PATH_KEY, next)
    setPath(next)
  }
  // A choice from the drawer's track row: a track, and for C++ which path.
  function pick({ track: nextTrack, path: nextPath }) {
    if (nextTrack !== track) switchTrack(nextTrack)
    if (nextTrack === 'cpp' && nextPath && nextPath !== path) switchPath(nextPath)
  }

  // Settings is a full page over the shell, which stays mounted so Done returns to the same lesson.
  const [settingsAt, setSettingsAt] = useState(() => (BOOT.settings && ['learning', 'editor', 'sync'].includes(BOOT.settings) ? BOOT.settings : null))
  const sync = useSync()
  useEffect(() => onOpenSettings(setSettingsAt), [])
  const closeSettings = useCallback(() => setSettingsAt(null), [])
  // First run (no dsa-onboarded): a page over the shell, like Settings. Skip counts as done.
  // A browser that signed in before waits for the account to say whether it has onboarded (no flash of the page).
  const [onboarding, setOnboarding] = useState(() => read(ONBOARDED_KEY) === null && !(hasAccountHint() && !BOOT.onboard))
  useEffect(() => {
    if (sync.phase === 'loading') return
    if (sync.user?.onboarded) {
      if (read(ONBOARDED_KEY) === null) write(ONBOARDED_KEY, '1')
      setOnboarding(false)
    } else if (read(ONBOARDED_KEY) === null) setOnboarding(true)
  }, [sync.phase, sync.user])
  function finishOnboarding({ land, fresh, reload, adopted } = {}) {
    write(ONBOARDED_KEY, '1')
    const applyAdopted = () => {
      for (const [k, v] of Object.entries(adopted || {})) {
        try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* blocked */ }
      }
    }
    if (land && reload && !fresh) {
      // Store setters could save the in-memory (pre-adopt) progress over the account's; write the landing keys directly.
      write(MODE_KEY, land.mode)
      if (land.mode !== 'problems') {
        write(TRACK_KEY, land.track)
        if (land.track === 'cpp') write(PATH_KEY, land.path)
      }
    } else if (land) {
      switchMode(land.mode)
      if (land.mode !== 'problems') {
        switchTrack(land.track)
        if (land.track === 'cpp') switchPath(land.path)
      }
    }
    if (fresh) {
      // The shell's stores hold the old progress in memory and would write it back; clear once more and reload.
      for (const k of PROGRESS_KEYS) { try { localStorage.removeItem(k) } catch { /* blocked */ } }
      location.reload()
      return
    }
    if (reload) {
      // The account's progress was written to storage; the stores hold the old values in memory, so start over from storage.
      applyAdopted()
      location.reload()
      return
    }
    setOnboarding(false)
    sync.markOnboarded()
  }
  // The shell stays mounted under Settings or onboarding but can't be reached by keyboard, pointer or screen reader.
  const settingsOpen = settingsAt !== null || onboarding
  useEffect(() => {
    if (!settingsOpen) return
    const roots = [...document.querySelectorAll('.fnd:not(.st)')]
    roots.forEach(r => { r.inert = true; r.setAttribute('aria-hidden', 'true') })
    return () => roots.forEach(r => { r.inert = false; r.removeAttribute('aria-hidden') })
  }, [settingsOpen])

  const shell = mode === 'problems'
    ? <Problems prefs={store} onMode={switchMode} />
    : track === 'rust'
      ? <RustTrack prefs={store} onMode={switchMode} onPick={pick} />
      : path === 'learn'
        ? <CppLearnTrack prefs={store} onMode={switchMode} onPick={pick} path={path} />
        : <Foundations store={store} onMode={switchMode} onPick={pick} path={path} />
  return (
    <>
      {shell}
      <UpdateBar theme={store.state.theme} />
      {onboarding && <Onboarding onFinish={finishOnboarding} onSkip={opts => finishOnboarding({ fresh: opts?.fresh, reload: opts?.reload, adopted: opts?.adopted })} />}
      {settingsAt && !onboarding && <SettingsPage section={settingsAt} onSection={setSettingsAt} onClose={closeSettings} />}
    </>
  )
}
