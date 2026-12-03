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

const MENU_W = 300   // the menu is at least this wide, so it also fits under the small collapsed-drawer icon

// The visible trigger: the row, or the small icon when the drawer is collapsed.
function anchorEl() {
  return [...document.querySelectorAll('.trkwrap .tr, .trkwrap .tr-ico')].find(b => b.offsetParent !== null) ?? null
}

// Fixed placement under the trigger, so the drawer's overflow never clips the menu; capped to the viewport.
function place() {
  const a = anchorEl()
  if (!a) return null
  const r = a.getBoundingClientRect()
  const w = Math.min(Math.max(r.width + 4, MENU_W), window.innerWidth - 16)
  const left = Math.max(8, Math.min(r.left - 2, window.innerWidth - w - 8))
  const top = r.bottom + 6
  return { top, left, width: w, maxHeight: Math.max(120, window.innerHeight - top - 12) }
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
  const [pos, setPos] = useState(null)
  const wrap = useRef(null)

  const lang = LANGS[track]
  const modeName = (track === 'rust' ? 'learn' : path) === 'revise' ? 'Revise' : 'Learn'
  const mode = track === 'rust' ? 'learn' : path
  const listed = settings.tracks.filter(t => LANGS[t.id] && (t.show || t.id === track))
  const opensOf = id => settings.tracks.find(t => t.id === id)?.opens === 'revise' ? 'revise' : 'learn'

  function toggle() {
    if (!open) { setSnap(readProgress(storage())); setPos(place()) }   // saved counts as of the moment the menu opens
    setOpen(o => !o)
  }
  // After a pick the drawer may remount (another track), so the trigger is looked up afresh.
  function close(refocus) {
    setOpen(false)
    if (refocus) setTimeout(() => anchorEl()?.focus(), 0)
  }

  // Outside click closes; focus moves into the menu on open.
  useEffect(() => {
    if (!open) return
    const down = e => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    const resize = () => setPos(place())
    document.addEventListener('mousedown', down)
    window.addEventListener('resize', resize)
    const first = wrap.current?.querySelector('[role=menuitem][aria-current]') ?? wrap.current?.querySelector('[role=menuitem]')
    first?.focus({ preventScroll: true })
    return () => { document.removeEventListener('mousedown', down); window.removeEventListener('resize', resize) }
  }, [open])

  function onKeyDown(e) {
    if (!open) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return }
    const rows = [...wrap.current.querySelectorAll('.tmenu .tg-main, .tmenu .tfoot')]
    const cur = document.activeElement
    const group = cur?.closest('.tg')
    const row = group ? group.querySelector('.tg-main') : cur
    const at = rows.indexOf(row)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      rows[n]?.focus()
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && group) {
      e.preventDefault()
      const own = [...group.querySelectorAll('.tg-main, .sg button')]
      const k = own.indexOf(cur) + (e.key === 'ArrowRight' ? 1 : -1)
      own[Math.max(0, Math.min(own.length - 1, k))]?.focus()
    }
  }

  // Focus leaving the whole control (Tab away) closes the menu.
  function onBlur(e) {
    if (open && !wrap.current?.contains(e.relatedTarget)) setOpen(false)
  }

  function pick(choice) {
    close(true)
    onPick(choice)
  }

  const total = progress.total
  const counts = id => {
    if (!snap) return null
    if (id === 'rust') return { learn: track === 'rust' ? progress : snap.rust }
    return { learn: track === 'cpp' && mode === 'learn' ? progress : snap.learn, revise: track === 'cpp' && mode === 'revise' ? progress : snap.revise }
  }

  return (
    <div className="trkwrap" ref={wrap} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button className="tr-ico" aria-haspopup="menu" aria-expanded={open} aria-label={`${lang.name} · ${modeName}`} title={`${lang.name} · ${modeName}`} onClick={toggle}>
        <span className="ms">{lang.icon}</span>
      </button>
      <button className="tr" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
        <span className="l1">
          <span className="nm">{lang.name} · {modeName}</span>
          <span className="ms">expand_more</span>
          <span className="ct">{progress.done} of {total}</span>
        </span>
        <Bar pct={total ? progress.done / total * 100 : 0} />
      </button>
      <div className={`tmenu card${open ? ' open' : ''}`} role="menu" aria-label="Track" tabIndex={-1} style={pos ?? undefined}>
        {listed.map(t => {
          const L = LANGS[t.id]
          const on = t.id === track
          const c = counts(t.id)
          const single = L.modes.length === 1
          const label = !c ? '' : single
            ? `${c.learn.done} of ${c.learn.total} lessons`
            : L.modes.map(([k, name]) => `${name} ${c[k].done} of ${c[k].total}`).join('  ·  ')
          return (
            <div key={t.id} tabIndex={-1} className={`tg${on ? ' on' : ''}`}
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
