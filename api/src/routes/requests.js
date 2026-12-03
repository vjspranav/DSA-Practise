import { createHmac, randomBytes } from 'node:crypto';
import { badRequest, tooMany, json } from '../lib/errors.js';

export const MAX_TEXT = 1000;
export const LIMIT_ANON_PER_DAY = 10;
export const LIMIT_USER_PER_DAY = 30;

// POST /requests { text, goals }. Allowed signed out; limited per IP (or per user when signed in) per day.
export async function post(ctx) {
  const me = await ctx.auth();
  const body = ctx.body(20 * 1024);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw badRequest('Write what you would like added.');
  if (text.length > MAX_TEXT) throw badRequest(`Keep it under ${MAX_TEXT} characters.`);
  let goals = [];
  if (body.goals !== undefined) {
    if (!Array.isArray(body.goals) || body.goals.length > 10 || body.goals.some((g) => typeof g !== 'string' || g.length > 60)) {
      throw badRequest('goals must be up to 10 short strings.');
    }
    goals = body.goals;
  }

  const now = ctx.now();
  const iso = new Date(now).toISOString();
  const subject = me ? `user#${me.uid}` : `ip#${createHmac('sha256', await ctx.sessionKey()).update(`ip:${ctx.ip}`).digest('hex').slice(0, 32)}`;
  const count = await ctx.db.incr(`RATE#${subject}`, `DAY#${iso.slice(0, 10)}`, Math.floor(now / 1000) + 2 * 24 * 3600);
  if (count > (me ? LIMIT_USER_PER_DAY : LIMIT_ANON_PER_DAY)) throw tooMany('Too many requests today. Try again tomorrow.');

  await ctx.db.put({
    pk: `REQ#${iso.slice(0, 7)}`,
    sk: `${iso}#${randomBytes(4).toString('hex')}`,
    text,
    goals,
    uid: me ? me.uid : null,
    createdAt: now,
  });
  return json(200, { ok: true });
}
