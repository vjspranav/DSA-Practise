// Smoke test for a deployed stage:
//   (dev stage: also set APP_ORIGIN=http://localhost:5173)
//   API_URL=https://... SESSION=$(node scripts/mint-session.mjs dev) node scripts/api-smoke.mjs
// Ends with DELETE /me, so mint a new session for the next run.
const base = process.env.API_URL;
const session = process.env.SESSION;
if (!base || !session) { console.error('Set API_URL and SESSION.'); process.exit(2); }

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const call = (method, path, body, cookie = true) =>
  fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', origin: process.env.APP_ORIGIN || 'https://dsa.vjspranav.dev', ...(cookie ? { cookie: `dsa_session=${session}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });

check('GET /me without cookie is 401', (await call('GET', '/me', undefined, false)).status === 401);
check('GET /me is 200', (await call('GET', '/me')).status === 200);
const put = (changes) => call('PUT', '/sync', { device: 'smoke', changes }).then((r) => r.json().then((j) => [r.status, j]));
const [s1, j1] = await put({ 'dsa-code': { value: '{"n":1}', baseRev: 0 } });
check('first write creates rev 1', s1 === 200 && j1.revs['dsa-code'] === 1);
const [, j2] = await put({ 'dsa-code': { value: '{"n":2}', baseRev: 0 } });
check('stale baseRev is a conflict', j2.conflicts.includes('dsa-code'));
const got = await (await call('GET', '/sync')).json();
check('conflicting write left value unchanged', got.keys['dsa-code'].value === '{"n":1}');
const [s3] = await put({ 'dsa-code': { value: 'x'.repeat(301 * 1024), baseRev: 1 } });
check('301 KB value is 413', s3 === 413);
check('PATCH /me onboarded', (await call('PATCH', '/me', { onboarded: true })).status === 200);
check('DELETE /me is 200', (await call('DELETE', '/me')).status === 200);
check('session is dead after DELETE /me', (await call('GET', '/me')).status === 401);
process.exit(failed ? 1 : 0);
