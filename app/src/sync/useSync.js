import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, enabled } from './api'
import { createSyncClient } from './syncClient'
import { BOOT, AUTH_ERRORS } from './boot'
import { attachOnlineSync } from './onlineSync'

// Everything account-related for the React tree. With no server configured (`enabled` false) it does nothing:
// no requests, no listeners, user stays null, and every account surface hides.
//
// Stores keep their state in memory and write it back on change, so a pull that changes a store's key must not be
// left running beside it. When a pass changes a progress key: right after load or when the tab becomes visible the
// page reloads at once (nothing is being typed); at any other moment it reloads the next time the tab is hidden.
// A guard stops two reloads within 10 s. Settings re-read themselves without a reload (`dsa-sync-applied`).
const ONBOARDED_KEY = 'dsa-onboarded'
const DEVICE_KEY = 'dsa-device'
const HINT_KEY = 'dsa-account-hint'
const RELOAD_KEY = 'dsa-sync-reload'

const store = () => { try { return window.localStorage } catch { return null } }
const session = () => { try { return window.sessionStorage } catch { return null } }
const read = k => { try { return store()?.getItem(k) ?? null } catch { return null } }
const write = (k, v) => { try { store()?.setItem(k, v) } catch { /* blocked */ } }

function deviceId() {
  let id = read(DEVICE_KEY)
  if (!id) {
    id = (globalThis.crypto?.randomUUID?.() ?? `d${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
    write(DEVICE_KEY, id)
  }
  return id
}

export const hasAccountHint = () => enabled && read(HINT_KEY) === '1'

const OFF = { enabled: false, phase: 'out', user: null, devices: [], status: { state: 'idle' }, authError: null, client: null,
  signIn() {}, linkProvider() {}, async signOut() {}, async deleteCloud() {}, async syncNow() {}, async refresh() {}, markOnboarded() {}, clearAuthError() {} }
const Ctx = createContext(OFF)

export function SyncProvider({ children }) {
  if (!enabled) return createElement(Ctx.Provider, { value: OFF }, children)
  return createElement(Live, null, children)
}

function Live({ children }) {
  const [phase, setPhase] = useState('loading')       // 'loading' | 'out' | 'in'
  const [user, setUser] = useState(null)
  const [devices, setDevices] = useState([])
  const [status, setStatus] = useState({ state: 'idle' })
  const [authError, setAuthError] = useState(() => AUTH_ERRORS[BOOT.authError] ?? null)
  const client = useMemo(() => createSyncClient({ api, storage: store() ?? { getItem: () => null, setItem() {}, removeItem() {} }, deviceId: deviceId() }), [])
  const userRef = useRef(null)
  const pendingReload = useRef(false)

  const canSync = () => !!userRef.current && (userRef.current.onboarded || read(ONBOARDED_KEY) !== null)

  const reload = useCallback(() => {
    const s = session()
    const last = Number(s?.getItem(RELOAD_KEY) || 0)
    if (Date.now() - last < 10000) return
    try { s?.setItem(RELOAD_KEY, String(Date.now())) } catch { /* blocked */ }
    location.reload()
  }, [])

  const syncNow = useCallback(async (trigger = 'manual') => {
    if (!canSync()) return null
    const st = await client.pullMergePush()
    setStatus(st)
    if (st.signedOut) { userRef.current = null; setUser(null); setPhase('out'); return st }
    const changed = st.changed || []
    if (changed.length) {
      window.dispatchEvent(new CustomEvent('dsa-sync-applied', { detail: { keys: changed } }))
      if (changed.some(k => k !== 'dsa-settings')) {
        if (trigger === 'initial' || trigger === 'visible' || document.hidden) reload()
        else pendingReload.current = true
      }
    }
    return st
  }, [client, reload])

  const refresh = useCallback(async () => {
    try {
      const me = await api.me()
      userRef.current = me.user
      setUser(me.user); setDevices(me.devices || []); setPhase('in')
      write(HINT_KEY, '1')
      return me
    } catch (e) {
      userRef.current = null
      setUser(null); setDevices([]); setPhase('out')
      if (e.status === 401) { try { store()?.removeItem(HINT_KEY) } catch { /* blocked */ } }
      return null
    }
  }, [])

  // On load: who am I, then pull / merge / push.
  useEffect(() => {
    let live = true
    ;(async () => {
      const me = await refresh()
      if (live && me) {
        // An existing user who finished onboarding here before signing in: tell the account too.
        if (!me.user.onboarded && read(ONBOARDED_KEY) !== null) api.patchMe({ onboarded: true }).catch(() => {})
        syncNow('initial')
      }
    })()
    return () => { live = false }
  }, [refresh, syncNow])

  // Local changes push after 3 s; coming back to the tab pulls; leaving it applies any waiting reload.
  useEffect(() => {
    let timer = null
    // Debounced push goes through syncNow so a pull that applies remote changes dispatches dsa-sync-applied / schedules a reload.
    const onStore = () => {
      if (!canSync()) return
      clearTimeout(timer)
      timer = setTimeout(() => { timer = null; syncNow('push').catch(() => {}) }, 3000)
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') { if (canSync()) syncNow('visible') }
      else if (pendingReload.current) { pendingReload.current = false; reload() }
    }
    window.addEventListener('dsa-storage', onStore)
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(timer); window.removeEventListener('dsa-storage', onStore); document.removeEventListener('visibilitychange', onVis) }
  }, [client, syncNow, reload])

  // The connection came back: one sync pass (syncNow does nothing unless signed in and onboarded).
  useEffect(() => attachOnlineSync(window, syncNow), [syncNow])

  const signIn = useCallback((provider, returnPath = '/?settings=sync') => { window.location.assign(api.signInUrl(provider, returnPath)) }, [])
  const linkProvider = useCallback((provider, returnPath = '/?settings=sync') => { window.location.assign(api.linkUrl(provider, returnPath)) }, [])
  const signOut = useCallback(async () => {
    try { if (canSync()) await client.pullMergePush() } catch { /* sign out anyway */ }
    await api.signOut()
    try { store()?.removeItem('dsa-sync-meta'); store()?.removeItem(HINT_KEY) } catch { /* blocked */ }
    userRef.current = null
    setUser(null); setDevices([]); setPhase('out'); setStatus({ state: 'idle' })
  }, [client])
  const deleteCloud = useCallback(async () => {
    await api.deleteMe()
    try { store()?.removeItem('dsa-sync-meta'); store()?.removeItem(HINT_KEY) } catch { /* blocked */ }
    userRef.current = null
    setUser(null); setDevices([]); setPhase('out'); setStatus({ state: 'idle' })
  }, [])
  // Onboarding finished (or skipped) while signed in: tell the account, then run the first pass.
  const markOnboarded = useCallback(() => {
    if (!userRef.current) return
    userRef.current = { ...userRef.current, onboarded: true }
    setUser(u => (u ? { ...u, onboarded: true } : u))
    api.patchMe({ onboarded: true }).catch(() => { /* retried by the next onboarding, harmless */ }).finally(() => syncNow('initial'))
  }, [syncNow])

  const value = { enabled, phase, user, devices, status, authError, client, signIn, linkProvider, signOut, deleteCloud, syncNow, refresh, markOnboarded,
    clearAuthError: () => setAuthError(null) }
  return createElement(Ctx.Provider, { value }, children)
}

export function useSync() { return useContext(Ctx) }
