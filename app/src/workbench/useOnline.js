import { useSyncExternalStore } from 'react'

// Connection state from navigator.onLine and the online/offline events.
// navigator.onLine can say "online" with no real connection, so callers still handle failed requests.
export const isOnline = (nav = globalThis.navigator) => nav?.onLine !== false

export function subscribeOnline(cb, win = globalThis.window) {
  if (!win?.addEventListener) return () => {}
  win.addEventListener('online', cb)
  win.addEventListener('offline', cb)
  return () => { win.removeEventListener('online', cb); win.removeEventListener('offline', cb) }
}

export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => isOnline(), () => true)
}
