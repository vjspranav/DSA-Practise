import { useEffect, useRef } from 'react'
import { useSettings, useResolvedTheme } from './useSettings'
import LearningSection from './LearningSection'
import EditorSection from './EditorSection'
import SyncSection from './SyncSection'
import '../workbench/workbench.css'
import './settings.css'

const SECS = [
  ['learning', "What you're learning", 'school', LearningSection],
  ['editor', 'Editor', 'code', EditorSection],
  ['sync', 'Sync & data', 'cloud_sync', SyncSection],
]

// Full page over the app shell (which stays mounted, so Done returns to the same lesson). Changes apply at once.
export default function SettingsPage({ section, onSection, onClose }) {
  const [settings] = useSettings()
  const theme = useResolvedTheme(settings.theme)
  const head = useRef(null)
  const opener = useRef(document.activeElement)
  useEffect(() => {
    head.current?.focus()
    return () => {
      const o = opener.current
      const target = o && o.isConnected && o.offsetParent !== null ? o
        : [...document.querySelectorAll('.trkwrap .tr, .trkwrap .tr-ico, .bk .iconbtn')].find(b => b.offsetParent !== null)
      setTimeout(() => target?.focus(), 0)
    }
  }, [])
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  const Active = (SECS.find(s => s[0] === section) ?? SECS[0])[3]

  return (
    <div className="fnd st" data-theme={theme} role="dialog" aria-modal="true" aria-label="Settings">
      <div className="st-hdr">
        <button className="iconbtn" onClick={onClose} aria-label="Back to the app"><span className="ms">arrow_back</span></button>
        <h2 ref={head} tabIndex={-1}>Settings</h2>
        <span className="st-grow" />
        <button className="btn ghost sm" onClick={onClose}>Done</button>
      </div>
      <div className="st-view">
        <div className="st-wrap">
          <nav className="st-nav" aria-label="Settings sections">
            {SECS.map(([k, t, icon]) => (
              <button key={k} className={`st-mi${section === k ? ' on' : ''}`} aria-current={section === k ? 'page' : undefined} onClick={() => onSection(k)}>
                <span className="ms">{icon}</span><b>{t}</b>
              </button>
            ))}
          </nav>
          <div className="st-pane" key={section}><Active /></div>
        </div>
      </div>
    </div>
  )
}
