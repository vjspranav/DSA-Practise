// Is a newer service worker waiting? `reg` is a ServiceWorkerRegistration. Pure helpers plus the browser wiring.
export const hasWaiting = reg => !!(reg && reg.waiting && reg.active)

// Calls onChange(bool) now and whenever a new worker finishes installing. Returns an unsubscribe.
export function watchUpdate(reg, onChange) {
  if (!reg) return () => {}
  const check = () => onChange(hasWaiting(reg))
  const onFound = () => {
    const w = reg.installing
    if (w) w.addEventListener('statechange', check)
    check()
  }
  reg.addEventListener('updatefound', onFound)
  check()
  return () => reg.removeEventListener('updatefound', onFound)
}

// Tell the waiting worker to take over, then call reload once it has (never reloads without a waiting worker).
export function applyUpdate(reg, swContainer, reload) {
  if (!hasWaiting(reg)) return false
  swContainer.addEventListener('controllerchange', reload, { once: true })
  reg.waiting.postMessage({ type: 'SKIP_WAITING' })
  return true
}
