// Is a newer service worker waiting? `reg` is a ServiceWorkerRegistration. Pure helpers plus the browser wiring.
export const hasWaiting = reg => !!(reg && reg.waiting && reg.active)

// Calls onChange(bool) now and whenever a new worker finishes installing. Returns an unsubscribe.
// A worker that is already installing when we subscribe is tracked too (updatefound has fired by then).
export function watchUpdate(reg, onChange) {
  if (!reg) return () => {}
  const check = () => onChange(hasWaiting(reg))
  const track = w => { if (w) w.addEventListener('statechange', check) }
  const onFound = () => { track(reg.installing); check() }
  reg.addEventListener('updatefound', onFound)
  track(reg.installing)
  check()
  return () => reg.removeEventListener('updatefound', onFound)
}

// Tell the waiting worker to take over. Returns false when nothing is waiting.
export function applyUpdate(reg) {
  if (!hasWaiting(reg)) return false
  reg.waiting.postMessage({ type: 'SKIP_WAITING' })
  return true
}

// When a new worker takes control of a page that already had one, reload it so it never runs old HTML against
// the new worker's caches. Every open tab gets this. Returns an unsubscribe.
export function reloadOnTakeover(swContainer, reload) {
  if (!swContainer.controller) return () => {}   // first install: the coi script reloads
  let done = false
  const on = () => { if (!done) { done = true; reload() } }
  swContainer.addEventListener('controllerchange', on)
  return () => swContainer.removeEventListener('controllerchange', on)
}
