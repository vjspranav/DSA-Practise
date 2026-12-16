import { useEffect, useState } from 'react'
import { watchUpdate, applyUpdate, reloadOnTakeover } from './swUpdate'
import './updatebar.css'

// "New version available · Reload". Only shows when a newer service worker is waiting.
export default function UpdateBar({ theme }) {
  const [reg, setReg] = useState(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    let live = true, off = () => {}
    const offTake = reloadOnTakeover(navigator.serviceWorker, () => location.reload())
    navigator.serviceWorker.getRegistration().then(r => {
      if (!live || !r) return
      setReg(r)
      off = watchUpdate(r, setReady)
    }).catch(() => {})
    const onVis = () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}) }
    document.addEventListener('visibilitychange', onVis)
    return () => { live = false; off(); offTake(); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  if (!ready) return null
  return (
    <div className="fnd upd" data-theme={theme} role="status">
      <span className="ms" aria-hidden="true">system_update_alt</span>
      <span>New version available</span>
      <button className="btn text" disabled={busy} onClick={() => { setBusy(true); if (!applyUpdate(reg)) setBusy(false) }}>Reload</button>
    </div>
  )
}
