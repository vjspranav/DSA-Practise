// A fake of the real API (api/src/handler.js and routes), answered through CDP Fetch interception, for browser tests.
// Shapes, status codes and error bodies mirror the real routes: { error } bodies, GET /me -> 401 when signed out,
// PUT /sync compare-and-set per key returning { revs, conflicts }, PATCH /me { onboarded: true }.
export function createFakeApi(prefix = '/fakeapi') {
  const state = {
    user: null,                 // { id, name, avatar, providers, onboarded }
    keys: {},                   // { [storageKey]: { value, rev, at } }
    devices: [],
    log: [],                    // [{ method, path, body }]
    requests: [],
  }
  const reply = (status, body, headers = {}) => ({ status, body, headers })
  function route(method, path, body) {
    state.log.push({ method, path, body })
    if (method === 'GET' && path === '/me') return state.user ? reply(200, { user: state.user, devices: state.devices }) : reply(401, { error: 'Sign in first.' })
    if (method === 'POST' && path === '/auth/signout') { state.user = null; return reply(200, { ok: true }) }
    if (method === 'DELETE' && path === '/me') { if (!state.user) return reply(401, { error: 'Sign in first.' }); state.user = null; state.keys = {}; state.devices = []; return reply(200, { ok: true }) }
    if (method === 'PATCH' && path === '/me') {
      if (!state.user) return reply(401, { error: 'Sign in first.' })
      if (body?.onboarded !== true) return reply(400, { error: 'Only { "onboarded": true } can be set.' })
      state.user.onboarded = true
      return reply(200, { ok: true })
    }
    if (method === 'GET' && path.startsWith('/sync')) {
      if (!state.user) return reply(401, { error: 'Sign in first.' })
      return reply(200, { keys: state.keys })
    }
    if (method === 'PUT' && path === '/sync') {
      if (!state.user) return reply(401, { error: 'Sign in first.' })
      const revs = {}, conflicts = []
      for (const [k, c] of Object.entries(body.changes || {})) {
        const cur = state.keys[k]?.rev ?? 0
        if (c.baseRev !== cur) { conflicts.push(k); continue }
        state.keys[k] = { value: c.value, rev: cur + 1, at: Date.now() }
        revs[k] = cur + 1
      }
      return reply(200, { revs, conflicts })
    }
    if (method === 'POST' && path === '/requests') {
      if (!body?.text) return reply(400, { error: 'Write what you would like added.' })
      state.requests.push(body)
      return reply(200, { ok: true })
    }
    return reply(404, { error: 'Not found.' })
  }
  // Wire into a CDP session: `send(method, params)` and the websocket `ws`.
  async function attach(send, ws) {
    await send('Fetch.enable', { patterns: [{ urlPattern: `*${prefix}/*` }] })
    ws.addEventListener('message', async e => {
      const m = JSON.parse(e.data)
      if (m.method !== 'Fetch.requestPaused') return
      const { requestId, request } = m.params
      const url = new URL(request.url)
      let body = null
      try { body = request.postData ? JSON.parse(request.postData) : null } catch { /* not JSON */ }
      const r = route(request.method, url.pathname.slice(prefix.length) + url.search, body)
      await send('Fetch.fulfillRequest', {
        requestId, responseCode: r.status,
        responseHeaders: [{ name: 'content-type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(r.body)).toString('base64'),
      })
    })
  }
  return { state, attach }
}
