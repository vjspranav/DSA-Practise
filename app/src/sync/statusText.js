// Plain-language sync status for the drawer row and Settings. Pure.
export function agoText(at, now = Date.now()) {
  if (!at) return null
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return m <= 1 ? '1 min ago' : `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

// -> { icon, tone: 'ok' | 'busy' | 'warn' | 'bad', text, retry }
export function statusLine(status, now = Date.now()) {
  switch (status?.state) {
    case 'syncing': return { icon: 'cloud_sync', tone: 'busy', text: 'Syncing…' }
    case 'offline': return { icon: 'cloud_off', tone: 'warn', text: "Offline · changes will sync when you're back online" }
    case 'error': return { icon: 'error', tone: 'bad', text: `Sync failed: ${(status.message || 'unknown problem').replace(/\.$/, '')}.`, retry: true }
    case 'toolarge': return { icon: 'warning', tone: 'warn', text: status.message }
    default: {
      const ago = agoText(status?.at, now)
      return { icon: 'cloud_done', tone: 'ok', text: ago ? `Synced ${ago}` : 'Signed in' }
    }
  }
}

export function deviceIcon(label = '') {
  if (/iOS|Android/.test(label)) return 'smartphone'
  if (/Windows/.test(label)) return 'desktop_windows'
  if (/macOS/.test(label)) return 'laptop_mac'
  return 'computer'
}
