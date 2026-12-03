import { badRequest, tooLarge, json } from '../lib/errors.js';

export const SYNC_KEYS = ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status', 'dsa-settings'];
export const MAX_VALUE_BYTES = 300 * 1024;
export const MAX_USER_BYTES = 2 * 1024 * 1024;
const MAX_BODY_BYTES = 3 * 1024 * 1024;

const sizeOf = (v) => Buffer.byteLength(typeof v === 'string' ? v : JSON.stringify(v), 'utf8');

function deviceLabel(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function deviceId(v) {
  const id = v && typeof v === 'object' ? v.id : v;
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

async function touchDevice(ctx, uid, id) {
  if (!id) return;
  await ctx.db.put({
    pk: `USER#${uid}`,
    sk: `DEVICE#${id}`,
    label: deviceLabel(ctx.headers['user-agent']),
    lastSeen: ctx.now(),
  });
}

export async function get(ctx) {
  const { uid } = await ctx.requireUser();
  const items = await ctx.db.query(`USER#${uid}`, { skPrefix: 'KEY#' });
  const keys = {};
  for (const i of items) keys[i.sk.slice('KEY#'.length)] = { value: i.value, rev: i.rev, at: i.at };
  await touchDevice(ctx, uid, deviceId(ctx.query.device));
  return json(200, { keys });
}

export async function put(ctx) {
  const { uid } = await ctx.requireUser();
  const body = ctx.body(MAX_BODY_BYTES);
  const changes = body.changes;
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw badRequest('changes must be an object.');

  const entries = Object.entries(changes);
  const sizes = {};
  for (const [key, c] of entries) {
    if (!SYNC_KEYS.includes(key)) throw badRequest(`"${key}" is not a synced key.`);
    if (!c || typeof c !== 'object' || c.value === undefined || c.value === null) throw badRequest(`"${key}" needs a value.`);
    if (!Number.isInteger(c.baseRev) || c.baseRev < 0) throw badRequest(`"${key}" needs a baseRev of 0 or more.`);
    sizes[key] = sizeOf(c.value);
    if (sizes[key] > MAX_VALUE_BYTES) throw tooLarge(`"${key}" is too large to sync (limit ${MAX_VALUE_BYTES / 1024} KB).`);
  }

  const existing = await ctx.db.query(`USER#${uid}`, { skPrefix: 'KEY#', projection: ['sk', 'size'] });
  let total = 0;
  for (const e of existing) if (!(e.sk.slice(4) in sizes)) total += e.size || 0;
  for (const k of Object.keys(sizes)) total += sizes[k];
  if (total > MAX_USER_BYTES) throw tooLarge('Your synced data would go over the 2 MB account limit.');

  const revs = {};
  const conflicts = [];
  const now = ctx.now();
  for (const [key, c] of entries) {
    const rev = c.baseRev + 1;
    const ok = await ctx.db.casPut(
      { pk: `USER#${uid}`, sk: `KEY#${key}`, value: c.value, rev, at: now, size: sizes[key] },
      c.baseRev,
    );
    if (ok) revs[key] = rev;
    else conflicts.push(key);
  }
  await touchDevice(ctx, uid, deviceId(body.device));
  return json(200, { revs, conflicts });
}
