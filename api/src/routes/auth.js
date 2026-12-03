import { randomBytes } from 'node:crypto';
import { HttpError, badRequest, notFound, json, redirect } from '../lib/errors.js';
import { isProvider } from '../lib/oauth.js';
import {
  SESSION_COOKIE,
  SESSION_SECONDS,
  STATE_COOKIE,
  STATE_SECONDS,
  cookie,
  clearCookie,
  newSession,
  newState,
  pkceChallenge,
  pkceVerifier,
  safeReturn,
  verify,
} from '../lib/session.js';

const newUserId = () => randomBytes(12).toString('base64url');

function providerOr404(ctx) {
  const p = ctx.params.provider;
  if (!isProvider(p)) throw notFound('Unknown sign-in provider.');
  return p;
}

function backToApp(ctx, ret, authError, cookies) {
  let url = new URL(ret, ctx.config.appOrigin);
  // Second guard: whatever the path looks like, never leave the app origin.
  if (url.origin !== ctx.config.appOrigin) url = new URL('/', ctx.config.appOrigin);
  if (authError) url.searchParams.set('auth_error', authError);
  return redirect(url.toString(), cookies);
}

// GET /auth/{provider}/start and /link. Link mode needs a session and attaches the provider to that user.
export async function start(ctx, { link }) {
  const provider = providerOr404(ctx);
  let uid = null;
  if (link) uid = (await ctx.requireUser()).uid;
  const key = await ctx.sessionKey();
  const { token: state, nonce } = newState({ provider, ret: safeReturn(ctx.query.return), mode: link ? 'link' : 'login', uid }, key, ctx.nowSec());
  const url = await ctx.oauth.authorizeUrl(provider, state, pkceChallenge(pkceVerifier(key, nonce)));
  return redirect(url, [cookie(STATE_COOKIE, state, { maxAge: STATE_SECONDS, secure: ctx.config.secureCookies })]);
}

export async function callback(ctx) {
  const provider = providerOr404(ctx);
  const key = await ctx.sessionKey();
  const given = ctx.query.state;
  const st = ctx.cookies[STATE_COOKIE];
  const payload = typeof given === 'string' && given === st ? verify(given, key, 'st', ctx.nowSec()) : null;
  if (!payload || payload.p !== provider) throw badRequest('Sign-in expired or did not start here. Try again.');

  const secure = ctx.config.secureCookies;
  const ret = safeReturn(payload.r);
  const clearState = clearCookie(STATE_COOKIE, secure);

  if (ctx.query.error || typeof ctx.query.code !== 'string' || !ctx.query.code) {
    return backToApp(ctx, ret, 'denied', [clearState]);
  }

  let profile;
  try {
    profile = await ctx.oauth.exchange(provider, ctx.query.code, pkceVerifier(key, payload.n));
  } catch (e) {
    console.error('oauth exchange failed', provider, e && e.name);
    return backToApp(ctx, ret, 'provider', [clearState]);
  }

  const { db } = ctx;
  const identKey = `IDENT#${provider}#${profile.id}`;
  const now = ctx.now();
  let ident = await db.get(identKey, 'IDENT');
  let owner = null;
  if (ident) {
    owner = await db.get(`USER#${ident.uid}`, 'PROFILE');
    if (!owner) {
      // Stale identity: its user was deleted. Drop it and treat the identity as new.
      await db.deleteKeys([{ pk: identKey, sk: 'IDENT' }]);
      ident = null;
    }
  }

  if (payload.m === 'link') {
    const me = await ctx.auth();
    if (!me || me.uid !== payload.u) throw badRequest('Sign in again before linking another account.');
    if (ident && ident.uid !== me.uid) return backToApp(ctx, ret, 'linked_elsewhere', [clearState]);
    if (!ident) {
      const won = await db.putIfAbsent({ pk: identKey, sk: 'IDENT', uid: me.uid, createdAt: now });
      if (!won) {
        const o = await db.get(identKey, 'IDENT');
        if (!o || o.uid !== me.uid) return backToApp(ctx, ret, 'linked_elsewhere', [clearState]);
      } else {
        const providers = [...new Set([...(me.profile.providers || []), provider])];
        const identities = [...new Set([...(me.profile.identities || []), `${provider}#${profile.id}`])];
        await db.patch(`USER#${me.uid}`, 'PROFILE', { providers, identities });
      }
    }
    return backToApp(ctx, ret, null, [clearState]);
  }

  let uid;
  let version = 0;
  if (ident) {
    uid = ident.uid;
    version = owner.sessionVersion || 0;
    await db.patch(`USER#${uid}`, 'PROFILE', { name: profile.name, avatar: profile.avatar });
  } else {
    uid = newUserId();
    const created = await db.putIfAbsent({ pk: identKey, sk: 'IDENT', uid, createdAt: now });
    if (!created) {
      // Lost a race with a parallel first sign-in. Use the winner's user.
      ident = await db.get(identKey, 'IDENT');
      if (!ident) throw new HttpError(500, 'Could not finish sign-in.');
      uid = ident.uid;
      const winner = await db.get(`USER#${uid}`, 'PROFILE');
      version = (winner && winner.sessionVersion) || 0;
    } else {
      await db.put({
        pk: `USER#${uid}`,
        sk: 'PROFILE',
        name: profile.name,
        avatar: profile.avatar,
        providers: [provider],
        identities: [`${provider}#${profile.id}`],
        onboarded: false,
        sessionVersion: 0,
        createdAt: now,
      });
    }
  }

  const token = newSession(uid, key, ctx.nowSec(), version);
  return backToApp(ctx, ret, null, [
    clearState,
    cookie(SESSION_COOKIE, token, { maxAge: SESSION_SECONDS, secure }),
  ]);
}

// Clears the cookie and bumps the profile's sessionVersion, so a copied token stops working too.
export async function signout(ctx) {
  const u = await ctx.auth();
  if (u) await ctx.db.patch(`USER#${u.uid}`, 'PROFILE', { sessionVersion: (u.profile.sessionVersion || 0) + 1 });
  return json(200, { ok: true }, { cookies: [clearCookie(SESSION_COOKIE, ctx.config.secureCookies)] });
}
