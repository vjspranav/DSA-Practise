// When the connection comes back, run one sync pass. `syncNow` is the provider's (it checks sign-in itself).
export function attachOnlineSync(win, syncNow) {
  const onOnline = () => { Promise.resolve(syncNow('online')).catch(() => {}) }
  win.addEventListener('online', onOnline)
  return () => win.removeEventListener('online', onOnline)
}
