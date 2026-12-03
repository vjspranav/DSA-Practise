import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, login, signedIn, cookieValue, APP } from './helpers.mjs';
import { newSession, verify, sign } from '../src/lib/session.js';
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
