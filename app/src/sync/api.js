// Client for the app's server. Each method resolves to data or throws ApiError { status, message }.
// With VITE_API_URL unset there is no server: `enabled` is false, every account surface hides, and nothing is fetched.
import { ApiError } from './errors.js'
export { ApiError }

export const API_URL = import.meta.env.VITE_API_URL || ''
export const enabled = Boolean(API_URL)

async function call(method, path, body) {
  let res
  try {
    res = await fetch(`${API_URL}${path}`, {
      method, credentials: 'include',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.")
  }
  let data = null
  try { data = await res.json() } catch { /* empty or not JSON */ }
  if (!res.ok) throw new ApiError(res.status, (data && typeof data.error === 'string' && data.error) || 'Something went wrong. Try again.')
  return data
}

export const api = {
  me: () => call('GET', '/me'),                                   // { user: { id, name, avatar, providers, onboarded }, devices: [{ id, label, lastSeen }] }
  signOut: () => call('POST', '/auth/signout'),
  deleteMe: () => call('DELETE', '/me'),
  patchMe: body => call('PATCH', '/me', body),                    // { onboarded: true }
  getSync: device => call('GET', `/sync${device ? `?device=${encodeURIComponent(device)}` : ''}`),   // { keys: { [key]: { value, rev, at } } }
  putSync: body => call('PUT', '/sync', body),                    // { device, changes: { [key]: { value, baseRev } } } -> { revs, conflicts }
  sendRequest: (text, goals = []) => call('POST', '/requests', { text, goals }),
  signInUrl: (provider, returnPath = '/') => `${API_URL}/auth/${provider}/start?return=${encodeURIComponent(returnPath)}`,
  linkUrl: (provider, returnPath = '/') => `${API_URL}/auth/${provider}/link?return=${encodeURIComponent(returnPath)}`,
}
