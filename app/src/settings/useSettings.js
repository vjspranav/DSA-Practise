import { createContext, createElement, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings'
import { notifyStorage } from '../sync/notify'

const Ctx = createContext([DEFAULT_SETTINGS, () => {}])

function storage() {
  try { return window.localStorage } catch { return { getItem: () => null, setItem: () => {} } }
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(() => loadSettings(storage()))
  const update = useCallback(patch => setSettings(s => ({ ...s, ...patch })), [])
  // The one place settings are saved; also persists the migrated/filled-in values on first load.
  useEffect(() => { saveSettings(storage(), settings); notifyStorage() }, [settings])
  // A sync pass wrote dsa-settings from another device: take it, instead of writing the old in-memory copy back.
  useEffect(() => {
    const onApplied = e => { if (e.detail?.keys?.includes('dsa-settings')) setSettings(loadSettings(storage())) }
    window.addEventListener('dsa-sync-applied', onApplied)
    return () => window.removeEventListener('dsa-sync-applied', onApplied)
  }, [])
  return createElement(Ctx.Provider, { value: [settings, update] }, children)
}

export function useSettings() {
  return useContext(Ctx)
}

// 'light' | 'dark' | 'system' -> 'light' | 'dark', following prefers-color-scheme live for system.
// Subscribes regardless of theme and reads matchMedia at render, so switching to system is never stale.
const DARK_Q = '(prefers-color-scheme: dark)'
function subscribeDark(cb) {
  const mq = window.matchMedia(DARK_Q)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const darkNow = () => window.matchMedia(DARK_Q).matches

export function useResolvedTheme(theme) {
  const systemDark = useSyncExternalStore(subscribeDark, darkNow)
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
}
