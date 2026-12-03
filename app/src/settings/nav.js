// Opening Settings from anywhere (track menu, ⋯ menu, later the drawer's account row). App listens and renders the page.
// section: 'learning' | 'editor' | 'sync'
export const SECTIONS = ['learning', 'editor', 'sync']
const listeners = new Set()

export function openSettings(section = 'learning') {
  const s = SECTIONS.includes(section) ? section : 'learning'
  listeners.forEach(fn => fn(s))
}
export function onOpenSettings(fn) { listeners.add(fn); return () => listeners.delete(fn) }
