import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, login, signedIn, cookieValue, APP } from './helpers.mjs';
import { createHash } from 'node:crypto';
import { newSession, verify, sign, safeReturn } from '../src/lib/session.js';
import { createDb } from '../src/lib/db.js';

const jbody = (r) => JSON.parse(r.body);
const auth = (s) => [`dsa_session=${s}`];

test('session round-trip and expiry', () => {
  const tok = newSession('u1', 'k', 1000);
  assert.equal(verify(tok, 'k', 's', 1001).uid, 'u1');
  assert.equal(verify(tok, 'other', 's', 1001), null);
  assert.equal(verify(tok, 'k', 'st', 1001), null);
  assert.equal(verify(tok, 'k', 's', 1000 + 60 * 24 * 3600 + 1), null);
  assert.equal(verify(tok.slice(0, -2) + 'xx', 'k', 's', 1001), null);
  assert.equal(verify(sign({ t: 's', uid: 'u', exp: 5 }, 'k'), 'k', 's', 10), null);
});

test('state mismatch rejected', async () => {
  const t = setup();
  const start = await t.call('GET', '/auth/github/start', { query: { return: '/' } });
  assert.equal(start.statusCode, 302);
  assert.match(start.headers.location, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  const state = cookieValue(start, 'dsa_state');
  const bad = await t.call('GET', '/auth/github/callback', { query: { code: 'x', state }, cookies: ['dsa_state=different'] });
  assert.equal(bad.statusCode, 400);
  const none = await t.call('GET', '/auth/github/callback', { query: { code: 'x', state } });
  assert.equal(none.statusCode, 400);
  const wrongProvider = await t.call('GET', '/auth/google/callback', { query: { code: 'x', state }, cookies: [`dsa_state=${state}`] });
  assert.equal(wrongProvider.statusCode, 400);
  assert.equal(t.fetch.calls.length, 0);
});

test('github callback creates user and identity', async () => {
  const t = setup();
  const r = await login(t, 'github');
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.location, `${APP}/problems`);
  const session = cookieValue(r, 'dsa_session');
  assert.ok(session);
  assert.ok(r.cookies.find((c) => c.startsWith('dsa_session=') && c.includes('HttpOnly') && c.includes('Secure') && c.includes('SameSite=Lax')));
  const ident = await t.db.get('IDENT#github#42', 'IDENT');
  assert.ok(ident.uid);
  const me = jbody(await t.call('GET', '/me', { cookies: auth(session) }));
  assert.equal(me.user.name, 'Octo Cat');
  assert.deepEqual(me.user.providers, ['github']);
  assert.equal(me.user.onboarded, false);
  // second login reuses the same user
  const again = cookieValue(await login(t, 'github'), 'dsa_session');
  assert.equal(jbody(await t.call('GET', '/me', { cookies: auth(again) })).user.id, me.user.id);
  const unauth = await t.call('GET', '/me');
  assert.equal(unauth.statusCode, 401);
});

test('google callback links when signed in via /link', async () => {
  const t = setup();
  const session = await signedIn(t);
  const uid = jbody(await t.call('GET', '/me', { cookies: auth(session) })).user.id;
  const r = await login(t, 'google', { session, link: true });
  assert.equal(r.statusCode, 302);
  assert.equal((await t.db.get('IDENT#google#g-99', 'IDENT')).uid, uid);
  const me = jbody(await t.call('GET', '/me', { cookies: auth(session) }));
  assert.deepEqual(me.user.providers.sort(), ['github', 'google']);
  // plain google login now lands on the same user
  const g = cookieValue(await login(t, 'google'), 'dsa_session');
  assert.equal(jbody(await t.call('GET', '/me', { cookies: auth(g) })).user.id, uid);
  // /link needs a session
  assert.equal((await t.call('GET', '/auth/google/link')).statusCode, 401);
});

test('patch me sets onboarded', async () => {
  const t = setup();
  const s = await signedIn(t);
  assert.equal((await t.call('PATCH', '/me', { cookies: auth(s), body: { onboarded: false } })).statusCode, 400);
  assert.equal((await t.call('PATCH', '/me', { cookies: auth(s), body: { onboarded: true } })).statusCode, 200);
  assert.equal(jbody(await t.call('GET', '/me', { cookies: auth(s) })).user.onboarded, true);
});

test('cas conflict', async () => {
  const t = setup();
  const s = await signedIn(t);
  const put = (changes) => t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'dev1', changes } });
  let r = jbody(await put({ 'dsa-code': { value: '{"a":1}', baseRev: 0 } }));
  assert.deepEqual(r, { revs: { 'dsa-code': 1 }, conflicts: [] });
  r = jbody(await put({ 'dsa-code': { value: '{"a":2}', baseRev: 0 }, 'dsa-status': { value: '{}', baseRev: 0 } }));
  assert.deepEqual(r.conflicts, ['dsa-code']);
  assert.deepEqual(r.revs, { 'dsa-status': 1 });
  const got = jbody(await t.call('GET', '/sync', { cookies: auth(s) }));
  assert.equal(got.keys['dsa-code'].value, '{"a":1}');
  assert.equal(got.keys['dsa-code'].rev, 1);
  r = jbody(await put({ 'dsa-code': { value: '{"a":3}', baseRev: 1 } }));
  assert.equal(r.revs['dsa-code'], 2);
  assert.equal((await put({ 'not-synced': { value: 'x', baseRev: 0 } })).statusCode, 400);
  const me = jbody(await t.call('GET', '/me', { cookies: auth(s) }));
  assert.equal(me.devices[0].id, 'dev1');
});

test('size limits', async () => {
  const t = setup();
  const s = await signedIn(t);
  const big = 'x'.repeat(301 * 1024);
  const r = await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'dsa-code': { value: big, baseRev: 0 } } } });
  assert.equal(r.statusCode, 413);
  const ok = await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'dsa-code': { value: 'x'.repeat(300 * 1024), baseRev: 0 } } } });
  assert.equal(ok.statusCode, 200);
  // total: the account already holds 1.9 MB under other keys, one more 300 KB key passes the 2 MB cap
  const uid = jbody(await t.call('GET', '/me', { cookies: auth(s) })).user.id;
  for (const key of ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-status']) {
    await t.db.put({ pk: `USER#${uid}`, sk: `KEY#${key}`, value: 'v', rev: 1, at: 1, size: 450 * 1024 });
  }
  const over = await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'dsa-settings': { value: 'x'.repeat(200 * 1024), baseRev: 0 } } } });
  assert.equal(over.statusCode, 413);
  assert.match(jbody(over).error, /2 MB/);
});

test('delete me removes all items', async () => {
  const t = setup();
  const s = await signedIn(t);
  await login(t, 'google', { session: s, link: true });
  await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'dsa-code': { value: 'v', baseRev: 0 } } } });
  await t.call('PATCH', '/me', { cookies: auth(s), body: { onboarded: true } });
  const other = setup();
  const r = await t.call('DELETE', '/me', { cookies: auth(s) });
  assert.equal(r.statusCode, 200);
  assert.ok(r.cookies[0].includes('Max-Age=0'));
  assert.equal(t.db.m.size, 0);
  assert.equal((await t.call('GET', '/me', { cookies: auth(s) })).statusCode, 401);
  assert.ok(other);
});

test('requests rate limit', async () => {
  const t = setup();
  const post = (ip) => t.call('POST', '/requests', { ip, body: { text: 'Add graphs', goals: ['rust'] } });
  for (let i = 0; i < 10; i++) assert.equal((await post('9.9.9.9')).statusCode, 200);
  assert.equal((await post('9.9.9.9')).statusCode, 429);
  assert.equal((await post('8.8.8.8')).statusCode, 200);
  const stored = [...t.db.m.values()].filter((i) => i.pk.startsWith('REQ#'));
  assert.equal(stored.length, 11);
  assert.ok([...t.db.m.values()].find((i) => i.pk.startsWith('RATE#ip#')).ttl > 0);
  assert.equal((await t.call('POST', '/requests', { ip: '7.7.7.7', body: { text: 'x'.repeat(1001) } })).statusCode, 400);
  assert.equal((await t.call('POST', '/requests', { ip: '7.7.7.7', body: { text: '  ' } })).statusCode, 400);
});

test('cors only app origin', async () => {
  const t = setup();
  const ok = await t.call('GET', '/me', { origin: APP });
  assert.equal(ok.headers['access-control-allow-origin'], APP);
  assert.equal(ok.headers['access-control-allow-credentials'], 'true');
  const evil = await t.call('GET', '/me', { origin: 'https://evil.example' });
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
  const pre = await t.call('OPTIONS', '/sync', { origin: APP });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers['access-control-allow-origin'], APP);
  const preEvil = await t.call('OPTIONS', '/sync', { origin: 'https://evil.example' });
  assert.equal(preEvil.headers['access-control-allow-origin'], undefined);
  const post = await t.call('POST', '/requests', { origin: 'https://evil.example', body: { text: 'hi' } });
  assert.equal(post.statusCode, 403);
});

test('no body logging', async () => {
  const t = setup();
  const spies = [];
  const orig = {};
  for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
    orig[m] = console[m];
    console[m] = (...a) => spies.push(a.map(String).join(' '));
  }
  try {
    const s = await signedIn(t);
    await t.call('POST', '/requests', { body: { text: 'SECRET-REQUEST-TEXT' } });
    await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'dsa-code': { value: 'SECRET-USER-CODE', baseRev: 0 } } } });
    await t.call('PUT', '/sync', { cookies: auth(s), body: 'SECRET-BAD-JSON{' });
  } finally {
    Object.assign(console, orig);
  }
  assert.ok(spies.length > 0);
  for (const line of spies) assert.ok(!/SECRET|gh-token|test-session-key|gh-secret/.test(line), line);
});

test('return path cannot redirect off site', async () => {
  const t = setup();
  const start = await t.call('GET', '/auth/github/start', { query: { return: '//evil.example' } });
  const state = cookieValue(start, 'dsa_state');
  const r = await t.call('GET', '/auth/github/callback', { query: { code: 'a', state }, cookies: [`dsa_state=${state}`] });
  assert.equal(r.headers.location, `${APP}/`);
});

test('db wrapper builds conditional writes', async () => {
  const sent = [];
  const client = { send: async (c) => { sent.push(c); if (c.input.ConditionExpression === '#rev = :base') { const e = new Error('x'); e.name = 'ConditionalCheckFailedException'; throw e; } return {}; } };
  const db = createDb({ table: 'dsa-test', client });
  assert.equal(await db.casPut({ pk: 'a', sk: 'b', rev: 2 }, 1), false);
  assert.equal(await db.casPut({ pk: 'a', sk: 'b', rev: 1 }, 0), true);
  assert.equal(sent[1].input.ConditionExpression, 'attribute_not_exists(pk)');
  assert.equal(sent[0].input.TableName, 'dsa-test');
});

test('safeReturn allowlist', () => {
  for (const bad of ['/\t/evil.com', '/%09/evil.com'.replace('%09', '\t'), '/\n/evil.com', '/\r/evil.com', '/\0', '//evil', '/\\evil', 'https://evil', 'evil', '/a b', '/a//b']) {
    assert.equal(safeReturn(bad), '/', JSON.stringify(bad));
  }
  assert.equal(safeReturn('/ok#x'), '/ok#x');
  assert.equal(safeReturn('/problems?a=1&b=2'), '/problems?a=1&b=2');
  assert.equal(safeReturn('/%09/evil.com'), '/%09/evil.com'); // literal percent text stays on origin
  assert.equal(new URL(safeReturn('/%09/evil.com'), APP).origin, APP);
});

test('tab in return never leaves the app origin', async () => {
  for (const ret of ['/\t/evil.com', '/\n/evil.com', 'https://evil.example', '/%09/evil.com']) {
    const t = setup();
    const start = await t.call('GET', '/auth/github/start', { query: { return: ret } });
    const state = cookieValue(start, 'dsa_state');
    const r = await t.call('GET', '/auth/github/callback', { query: { code: 'a', state }, cookies: [`dsa_state=${state}`] });
    assert.equal(new URL(r.headers.location).origin, APP, JSON.stringify(ret));
  }
});

test('pkce S256 on both providers, verifier never in the URL', async () => {
  for (const provider of ['github', 'google']) {
    const t = setup();
    const start = await t.call('GET', `/auth/${provider}/start`);
    const url = new URL(start.headers.location);
    const challenge = url.searchParams.get('code_challenge');
    assert.ok(challenge);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    const state = cookieValue(start, 'dsa_state');
    await t.call('GET', `/auth/${provider}/callback`, { query: { code: 'abc', state }, cookies: [`dsa_state=${state}`] });
    const tokenCall = t.fetch.calls.find((c) => /access_token|oauth2\.googleapis\.com\/token/.test(c.url));
    const verifier = new URLSearchParams(tokenCall.init.body).get('code_verifier');
    assert.ok(verifier && verifier.length >= 43);
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge);
    assert.ok(!start.headers.location.includes(verifier));
    assert.ok(!Buffer.from(state.split('.')[0], 'base64url').toString().includes(verifier));
  }
});

test('link refuses an identity owned by someone else and stale identities are replaced', async () => {
  const t = setup();
  const a = await signedIn(t); // github 42
  const aId = jbody(await t.call('GET', '/me', { cookies: auth(a) })).user.id;
  const b = cookieValue(await login(t, 'google'), 'dsa_session'); // google g-99, a different user
  const r = await login(t, 'github', { session: b, link: true });
  assert.match(r.headers.location, /auth_error=linked_elsewhere/);
  assert.equal((await t.db.get('IDENT#github#42', 'IDENT')).uid, aId);
  // user A's profile disappears but the identity stays: next login must not mint a session for a dead profile
  t.db.m.delete(`USER#${aId}\u0000PROFILE`);
  assert.equal((await t.call('GET', '/me', { cookies: auth(a) })).statusCode, 401);
  const again = cookieValue(await login(t, 'github'), 'dsa_session');
  const me = jbody(await t.call('GET', '/me', { cookies: auth(again) }));
  assert.notEqual(me.user.id, aId);
  assert.equal((await t.db.get('IDENT#github#42', 'IDENT')).uid, me.user.id);
});

test('sync error does not echo key names; device must be a string', async () => {
  const t = setup();
  const s = await signedIn(t);
  const r = await t.call('PUT', '/sync', { cookies: auth(s), body: { device: 'd', changes: { 'EVIL-KEY-NAME': { value: 'x', baseRev: 0 } } } });
  assert.equal(r.statusCode, 400);
  assert.ok(!r.body.includes('EVIL-KEY-NAME'));
  await t.call('PUT', '/sync', { cookies: auth(s), body: { device: { id: 'objdev' }, changes: { 'dsa-code': { value: 'x', baseRev: 0 } } } });
  assert.ok(![...t.db.m.values()].some((i) => i.sk === 'DEVICE#objdev'));
});

test('state-changing requests with a session cookie need an allowed Origin', async () => {
  const t = setup();
  const s = await signedIn(t);
  const noOrigin = await t.call('PUT', '/sync', { cookies: auth(s), origin: null, body: { device: 'd', changes: {} } });
  assert.equal(noOrigin.statusCode, 403);
  assert.equal((await t.call('PATCH', '/me', { cookies: auth(s), origin: null, body: { onboarded: true } })).statusCode, 403);
  assert.equal((await t.call('POST', '/requests', { origin: null, body: { text: 'curl user' } })).statusCode, 200);
  assert.equal((await t.call('GET', '/me', { cookies: auth(s), origin: null })).statusCode, 200);
});

test('a copied token fails after sign-out', async () => {
  const t = setup();
  const s = await signedIn(t);
  const copy = s;
  assert.equal((await t.call('GET', '/me', { cookies: auth(copy) })).statusCode, 200);
  const out = await t.call('POST', '/auth/signout', { cookies: auth(s) });
  assert.equal(out.statusCode, 200);
  assert.ok(out.cookies.every((c) => !c.startsWith('dsa_session=') || c.includes('Max-Age=0')));
  assert.equal((await t.call('GET', '/me', { cookies: auth(copy) })).statusCode, 401);
  const fresh = cookieValue(await login(t, 'github'), 'dsa_session');
  assert.equal((await t.call('GET', '/me', { cookies: auth(fresh) })).statusCode, 200);
  assert.equal((await t.call('GET', '/me', { cookies: auth(copy) })).statusCode, 401);
});

test('malformed path encoding is a 400, not a 500', async () => {
  const t = setup();
  assert.equal((await t.call('GET', '/auth/%E0/start')).statusCode, 400);
});

test('ip hash is keyed, not a bare sha256', async () => {
  const t = setup();
  await t.call('POST', '/requests', { ip: '5.5.5.5', body: { text: 'hi' } });
  const plain = createHash('sha256').update('5.5.5.5').digest('hex').slice(0, 32);
  const rate = [...t.db.m.values()].find((i) => i.pk.startsWith('RATE#ip#'));
  assert.notEqual(rate.pk, `RATE#ip#${plain}`);
  assert.ok(!rate.pk.includes('5.5.5.5'));
});
