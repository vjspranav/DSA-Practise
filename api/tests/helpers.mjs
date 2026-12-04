import { createHandler } from '../src/handler.js';

// In-memory stand-in for src/lib/db.js with the same interface.
export function fakeDb() {
  const m = new Map();
  const k = (pk, sk) => `${pk}\u0000${sk}`;
  return {
    m,
    async get(pk, sk) { const i = m.get(k(pk, sk)); return i ? structuredClone(i) : null; },
    async put(item) { m.set(k(item.pk, item.sk), structuredClone(item)); },
    async putIfAbsent(item) { if (m.has(k(item.pk, item.sk))) return false; m.set(k(item.pk, item.sk), structuredClone(item)); return true; },
    async casPut(item, baseRev) {
      const cur = m.get(k(item.pk, item.sk));
      if (baseRev === 0 ? cur : !cur || cur.rev !== baseRev) return false;
      m.set(k(item.pk, item.sk), structuredClone(item));
      return true;
    },
    async patch(pk, sk, fields) { const i = m.get(k(pk, sk)); if (!i) return false; Object.assign(i, structuredClone(fields)); return true; },
    async incr(pk, sk, ttl) { const i = m.get(k(pk, sk)) || { pk, sk, n: 0 }; i.n += 1; i.ttl = ttl; m.set(k(pk, sk), i); return i.n; },
    async query(pk, { skPrefix } = {}) {
      return [...m.values()].filter((i) => i.pk === pk && (!skPrefix || i.sk.startsWith(skPrefix))).map((i) => structuredClone(i));
    },
    async deleteKeys(keys) { for (const x of keys) m.delete(k(x.pk, x.sk)); },
  };
}

export const APP = 'https://dsa.vjspranav.dev';
const SECRETS = { 'session-key': 'test-session-key', 'github-id': 'gh-id', 'github-secret': 'gh-secret', 'google-id': 'g-id', 'google-secret': 'g-secret' };

// Fake fetch for the GitHub and Google token and user endpoints.
export function fakeFetch(users = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    const res = (body, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });
    if (url.includes('github.com/login/oauth/access_token')) return res({ access_token: 'gh-token' });
    if (url.includes('oauth2.googleapis.com/token')) return res({ access_token: 'g-token' });
    if (url === 'https://api.github.com/user') return res(users.github || { id: 42, login: 'octo', name: 'Octo Cat', avatar_url: 'https://a/gh.png' });
    if (url.includes('openidconnect.googleapis.com')) return res(users.google || { sub: 'g-99', name: 'Gee Person', picture: 'https://a/g.png' });
    return res({}, false);
  };
  f.calls = calls;
  return f;
}

export function setup({ users, now = 1_800_000_000_000, extra = {} } = {}) {
  const db = fakeDb();
  const fetch = fakeFetch(users);
  const clock = { t: now };
  const handler = createHandler({
    config: { stage: 'test', appOrigin: APP, allowedOrigins: APP, apiBase: 'https://dsa-api.vjspranav.dev', secureCookies: true, ...extra },
    db,
    fetch,
    secrets: { get: async (n) => SECRETS[n] },
    now: () => clock.t,
  });
  const call = (method, path, { body, cookies = [], origin = APP, query, ip = '1.2.3.4', headers = {} } = {}) =>
    handler({
      rawPath: path,
      headers: { ...(origin ? { origin } : {}), ...headers }, // origin: null sends none
      cookies,
      queryStringParameters: query,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      requestContext: { http: { method, sourceIp: ip } },
    });
  return { db, fetch, clock, call, handler };
}

export const cookieValue = (res, name) => {
  const c = (res.cookies || []).find((x) => x.startsWith(`${name}=`));
  return c ? c.slice(name.length + 1).split(';')[0] : null;
};

// Runs the start then callback flow for a provider; returns the callback response.
export async function login(t, provider = 'github', { session, link } = {}) {
  const start = await t.call('GET', `/auth/${provider}/${link ? 'link' : 'start'}`, { query: { return: '/problems' }, cookies: session ? [`dsa_session=${session}`] : [] });
  const state = cookieValue(start, 'dsa_state');
  return t.call('GET', `/auth/${provider}/callback`, {
    query: { code: 'abc', state },
    cookies: [`dsa_state=${state}`, ...(session ? [`dsa_session=${session}`] : [])],
  });
}

export async function signedIn(t) {
  const r = await login(t, 'github');
  return cookieValue(r, 'dsa_session');
}
