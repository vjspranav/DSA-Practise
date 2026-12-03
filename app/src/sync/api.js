// Client for the app's server. Only the request box talks to it so far; the account calls arrive with the sync task.
export const API_URL = import.meta.env.VITE_API_URL || ''

// Sends a "something else" request. Resolves to { ok: true } or { ok: false, reason: 'offline' | 'failed' }.
export async function sendRequest(text, goals = []) {
  if (!API_URL) return { ok: false, reason: 'offline' }
  try {
    const res = await fetch(`${API_URL}/requests`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, goals }),
    })
    return res.ok ? { ok: true } : { ok: false, reason: 'failed' }
  } catch { return { ok: false, reason: 'failed' } }
}
