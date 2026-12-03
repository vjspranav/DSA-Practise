import { createContext, createElement, useCallback, useContext, useEffect, useState } from 'react'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings'

const Ctx = createContext([DEFAULT_SETTINGS, () => {}])

function storage() {
  try { return window.localStorage } catch { return { getItem: () => null, setItem: () => {} } }
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(() => loadSettings(storage()))
  const update = useCallback(patch => setSettings(s => {
    const next = { ...s, ...patch }
    saveSettings(storage(), next)
    return next
  }), [])
  // Persist the migrated/filled-in settings on first load too.
  useEffect(() => { saveSettings(storage(), settings) }, [settings])
  return createElement(Ctx.Provider, { value: [settings, update] }, children)
}

export function useSettings() {
  return useContext(Ctx)
}

// 'light' | 'dark' | 'system' -> 'light' | 'dark', following prefers-color-scheme live for system.
export function useResolvedTheme(theme) {
  const query = () => window.matchMedia('(prefers-color-scheme: dark)')
  const [systemDark, setSystemDark] = useState(() => query().matches)
  useEffect(() => {
    if (theme !== 'system') return undefined
    const mq = query()
    const on = () => setSystemDark(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [theme])
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
}
