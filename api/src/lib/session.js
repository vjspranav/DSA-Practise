import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'dsa_session';
export const STATE_COOKIE = 'dsa_state';
export const SESSION_SECONDS = 60 * 24 * 3600;
export const STATE_SECONDS = 600;
const REFRESH_AFTER_SECONDS = 24 * 3600;

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function mac(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

// Token = base64url(JSON payload) + '.' + base64url(HMAC-SHA256). The payload carries a type ('s' session,
// 'st' oauth state) so one kind can never be replayed as the other.
export function sign(payload, key) {
  const body = b64(JSON.stringify(payload));
  return `${body}.${b64(mac(key, body))}`;
}

export function verify(token, key, type, nowSec) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = mac(key, body);
  let given;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || payload.t !== type || typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  return payload;
}

// v is the profile's sessionVersion at issue time. Bumping it on the profile revokes every older token.
export const newSession = (uid, key, nowSec, v = 0) =>
  sign({ t: 's', uid, v, iat: nowSec, exp: nowSec + SESSION_SECONDS }, key);

export const shouldRefresh = (payload, nowSec) => nowSec - payload.iat > REFRESH_AFTER_SECONDS;

export const newNonce = () => randomBytes(16).toString('base64url');

// Returns { token, nonce }. The PKCE verifier is derived from the nonce and the key, so it never travels in the URL.
export function newState({ provider, ret, mode, uid }, key, nowSec) {
  const nonce = newNonce();
  const token = sign({ t: 'st', n: nonce, p: provider, r: ret, m: mode, u: uid || null, exp: nowSec + STATE_SECONDS }, key);
  return { token, nonce };
}

export const pkceVerifier = (key, nonce) => b64(mac(key, `pkce:${nonce}`));
export const pkceChallenge = (verifier) => createHash('sha256').update(verifier).digest('base64url');

export function cookie(name, value, { maxAge, secure }) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export const clearCookie = (name, secure) => cookie(name, '', { maxAge: 0, secure });

export function parseCookies(list, headerValue) {
  const out = {};
  const parts = [...(Array.isArray(list) ? list : []), ...(headerValue ? String(headerValue).split(';') : [])];
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i < 0) continue;
    const k = p.slice(0, i).trim();
    if (k && !(k in out)) out[k] = p.slice(i + 1).trim();
  }
  return out;
}

// Only same-app paths may be a post-login destination (no open redirect). An allowlist, because the URL parser
// strips tab, CR and LF anywhere, so a blocklist of "//" is not enough.
const SAFE_RETURN = /^\/[A-Za-z0-9\-._~/?#=&%]*$/;
export function safeReturn(value) {
  if (typeof value !== 'string' || value.length > 200 || !SAFE_RETURN.test(value)) return '/';
  if (value.includes('//') || value.includes('/\\')) return '/';
  return value;
}
