import { badRequest, json } from '../lib/errors.js';
import { SESSION_COOKIE, clearCookie } from '../lib/session.js';

export async function get(ctx) {
  const { uid, profile } = await ctx.requireUser();
  const devices = (await ctx.db.query(`USER#${uid}`, { skPrefix: 'DEVICE#' })).map((d) => ({
    id: d.sk.slice('DEVICE#'.length),
    label: d.label,
    lastSeen: d.lastSeen,
  }));
  return json(200, {
    user: {
      id: uid,
      name: profile.name,
      avatar: profile.avatar,
      providers: profile.providers || [],
      onboarded: profile.onboarded === true,
    },
    devices,
  });
}

// PATCH /me { onboarded: true }
export async function patch(ctx) {
  const { uid } = await ctx.requireUser();
  const body = ctx.body(1024);
  if (body.onboarded !== true) throw badRequest('Only { "onboarded": true } can be set.');
  await ctx.db.patch(`USER#${uid}`, 'PROFILE', { onboarded: true });
  return json(200, { ok: true });
}

// DELETE /me removes every item of the user and the identity records that point to them, then signs out.
export async function del(ctx) {
  const { uid, profile } = await ctx.requireUser();
  const pk = `USER#${uid}`;
  const items = await ctx.db.query(pk, { projection: ['pk', 'sk'] });
  const keys = items.map((i) => ({ pk: i.pk, sk: i.sk }));
  for (const id of profile.identities || []) keys.push({ pk: `IDENT#${id}`, sk: 'IDENT' });
  await ctx.db.deleteKeys(keys);
  return json(200, { ok: true }, { cookies: [clearCookie(SESSION_COOKIE, ctx.config.secureCookies)] });
}
