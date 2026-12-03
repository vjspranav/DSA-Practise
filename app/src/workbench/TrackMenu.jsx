import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../settings/useSettings'
import { readProgress } from './trackProgress'
import { Bar } from './DrawerParts'

// The drawer's track row: one low card ("C++ · Revise  34 of 78" and a thin bar) that opens a menu grouped by
// language. Only the active group and segment look selected; hover is a faint tint. Picking applies at once.

const LANGS = {
  cpp: { name: 'C++', icon: 'code', modes: [['learn', 'Learn'], ['revise', 'Revise']] },
  rust: { name: 'Rust', icon: 'deployed_code', modes: [['learn', 'Learn']] },
}

// Settings arrives in a later task; until then the footer link only closes the menu.
export function openSettings(section) { void section }

function storage() { try { return window.localStorage } catch { return { getItem: () => null } } }

// `track`: 'cpp' | 'rust'. `path`: 'learn' | 'revise' (Rust is always 'learn'). `progress`: { done, total } of the
// active track, live. `onPick({ track, path? })` applies a choice.
export function TrackRow({ track, path, progress, onPick }) {
  const [settings] = useSettings()
  const [open, setOpen] = useState(false)
  const [snap, setSnap] = useState(null)
  const wrap = useRef(null)
  const rowBtn = useRef(null)

  const lang = LANGS[track]
  const mode = track === 'rust' ? 'learn' : path
  const listed = settings.tracks.filter(t => LANGS[t.id] && (t.show || t.id === track))
  const opensOf = id => settings.tracks.find(t => t.id === id)?.opens === 'revise' ? 'revise' : 'learn'

  function toggle() {
    if (!open) setSnap(readProgress(storage()))   // saved counts as of the moment the menu opens
    setOpen(o => !o)
  }
  function close(refocus) {
    setOpen(false)
    if (refocus) rowBtn.current?.focus()
  }

  // Outside click closes; focus moves into the menu on open.
  useEffect(() => {
    if (!open) return
    const down = e => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', down)
    const first = wrap.current?.querySelector('[role=menuitem][aria-current]') ?? wrap.current?.querySelector('[role=menuitem]')
    first?.focus({ preventScroll: true })
    return () => document.removeEventListener('mousedown', down)
  }, [open])

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return }
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
    if (open && (e.key in keys || e.key === 'Home' || e.key === 'End')) {
      e.preventDefault()
      const items = [...wrap.current.querySelectorAll('.tmenu [role^=menuitem]')]
      const at = items.indexOf(document.activeElement)
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + keys[e.key] + items.length) % items.length
      items[next]?.focus()
    }
  }

  function pick(choice) {
    close(false)
    onPick(choice)
  }

  const total = progress.total
  const counts = id => {
    if (!snap) return null
    if (id === 'rust') return { learn: track === 'rust' ? progress : snap.rust }
    return { learn: track === 'cpp' && mode === 'learn' ? progress : snap.learn, revise: track === 'cpp' && mode === 'revise' ? progress : snap.revise }
  }

  return (
    <div className="trkwrap" ref={wrap} onKeyDown={onKeyDown}>
      <button ref={rowBtn} className="tr" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
        <span className="l1">
          <span className="nm">{lang.name} · {mode === 'revise' ? 'Revise' : 'Learn'}</span>
          <span className="ms">expand_more</span>
          <span className="ct">{progress.done} of {total}</span>
        </span>
        <Bar pct={total ? progress.done / total * 100 : 0} />
      </button>
      <div className={`tmenu card${open ? ' open' : ''}`} role="menu" aria-label="Track">
        {listed.map(t => {
          const L = LANGS[t.id]
          const on = t.id === track
          const c = counts(t.id)
          const single = L.modes.length === 1
          const label = !c ? '' : single
            ? `${c.learn.done} of ${c.learn.total} lessons`
            : L.modes.map(([k, name]) => `${name} ${c[k].done} of ${c[k].total}`).join('  ·  ')
          return (
            <div key={t.id} role="group" aria-label={L.name} className={`tg${on ? ' on' : ''}`}
              onClick={() => (on ? close(true) : pick(t.id === 'cpp' ? { track: 'cpp', path: opensOf('cpp') } : { track: t.id }))}>
              <div className="h">
                <button role="menuitem" className="tg-main" aria-current={on ? 'true' : undefined} tabIndex={open ? 0 : -1}>
                  <span className="ms">{L.icon}</span><b>{L.name}</b>
                  {on && <span className="ms fill ck">check_circle</span>}
                </button>
                <span className="sg">
                  {L.modes.map(([k, name]) => {
                    const sel = on && (single || mode === k)
                    return (
                      <button key={k} role="menuitemradio" aria-checked={sel} className={sel ? 'on' : ''} tabIndex={open ? 0 : -1}
                        onClick={e => { e.stopPropagation(); pick({ track: t.id, ...(t.id === 'cpp' ? { path: k } : {}) }) }}>{name}</button>
                    )
                  })}
                </span>
              </div>
              <div className="p">{label}</div>
            </div>
          )
        })}
        <button role="menuitem" className="tfoot" tabIndex={open ? 0 : -1} onClick={() => { close(false); openSettings('learning') }}>
          <span className="ms">tune</span>Edit tracks in Settings
        </button>
      </div>
    </div>
  )
}
