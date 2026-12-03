import { HttpError, badRequest, json, unauthorized, tooLarge } from './lib/errors.js';
import { corsHeaders, isAllowedOrigin, parseOrigins } from './lib/cors.js';
import { createDb } from './lib/db.js';
import { createOAuth } from './lib/oauth.js';
import { createSecrets } from './lib/secrets.js';
import { SESSION_COOKIE, SESSION_SECONDS, cookie, parseCookies, shouldRefresh, newSession, verify } from './lib/session.js';
import * as auth from './routes/auth.js';
import * as me from './routes/me.js';
import * as sync from './routes/sync.js';
import * as requests from './routes/requests.js';

const ROUTES = [
  ['GET', /^\/auth\/([^/]+)\/start$/, 'auth.start', (c) => auth.start(c, { link: false })],
  ['GET', /^\/auth\/([^/]+)\/callback$/, 'auth.callback', auth.callback],
  ['GET', /^\/auth\/([^/]+)\/link$/, 'auth.link', (c) => auth.start(c, { link: true })],
  ['POST', /^\/auth\/signout$/, 'auth.signout', auth.signout],
  ['GET', /^\/me$/, 'me.get', me.get],
  ['PATCH', /^\/me$/, 'me.patch', me.patch],
  ['DELETE', /^\/me$/, 'me.delete', me.del],
  ['GET', /^\/sync$/, 'sync.get', sync.get],
  ['PUT', /^\/sync$/, 'sync.put', sync.put],
  ['POST', /^\/requests$/, 'requests.post', requests.post],
];

export function createHandler(deps) {
  const { config, db, secrets } = deps;
  const allowed = parseOrigins(config.allowedOrigins);
  const fetchFn = deps.fetch || globalThis.fetch;
  const oauth = deps.oauth || createOAuth({ fetch: fetchFn, secrets, apiBase: config.apiBase });
  const clock = deps.now || Date.now;

  return async function handler(event) {
    const method = event.requestContext.http.method;
    const path = event.rawPath || '/';
    const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const origin = headers.origin;
    const extraCookies = [];
    let routeName = 'none';
    let response;

    try {
      if (method === 'OPTIONS') {
        response = { statusCode: 204, headers: {}, body: '' };
      } else {
        const cookies = parseCookies(event.cookies, headers.cookie);
        // State-changing requests must come from an allowed origin. With a session cookie, an Origin is required.
        if (method !== 'GET' && method !== 'HEAD') {
          if (origin ? !isAllowedOrigin(origin, allowed) : Boolean(cookies[SESSION_COOKIE])) {
            throw new HttpError(403, 'This origin is not allowed.');
          }
        }
        let match = null;
        let pathMatched = false;
        for (const [m, re, name, fn] of ROUTES) {
          const r = re.exec(path);
          if (!r) continue;
          pathMatched = true;
          if (m === method) {
            let provider;
            try {
              provider = r[1] ? decodeURIComponent(r[1]) : undefined;
            } catch {
              throw badRequest('Bad request path.');
            }
            match = { name, fn, params: provider ? { provider } : {} };
            break;
          }
        }
        if (!match) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'Method not allowed.' : 'Not found.');
        routeName = match.name;

        let authCache;
        const ctx = {
          config,
          db,
          oauth,
          params: match.params,
          query: event.queryStringParameters || {},
          headers,
          cookies,
          ip: event.requestContext.http.sourceIp,
          now: clock,
          nowSec: () => Math.floor(clock() / 1000),
          sessionKey: () => secrets.get('session-key'),
          body(maxBytes) {
            const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '';
            if (Buffer.byteLength(raw) > maxBytes) throw tooLarge('That request is too large.');
            let parsed;
            try {
              parsed = JSON.parse(raw);
            } catch {
              throw badRequest('The request body must be JSON.');
            }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw badRequest('The request body must be a JSON object.');
            return parsed;
          },
          // The signed-in user ({ uid, profile }) or null. A valid token whose profile is gone (deleted) is signed out.
          async auth() {
            if (authCache !== undefined) return authCache;
            authCache = null;
            const token = cookies[SESSION_COOKIE];
            if (!token) return null;
            const key = await secrets.get('session-key');
            const p = verify(token, key, 's', Math.floor(clock() / 1000));
            if (!p) return null;
            const profile = await db.get(`USER#${p.uid}`, 'PROFILE');
            if (!profile || (p.v || 0) !== (profile.sessionVersion || 0)) return null;
            authCache = { uid: p.uid, profile };
            if (shouldRefresh(p, Math.floor(clock() / 1000))) {
              extraCookies.push(
                cookie(SESSION_COOKIE, newSession(p.uid, key, Math.floor(clock() / 1000), p.v || 0), {
                  maxAge: SESSION_SECONDS,
                  secure: config.secureCookies,
                }),
              );
            }
            return authCache;
          },
          async requireUser() {
            const u = await ctx.auth();
            if (!u) throw unauthorized();
            return u;
          },
        };
        response = await match.fn(ctx);
      }
    } catch (e) {
      if (e instanceof HttpError) {
        response = json(e.status, { error: e.message });
      } else {
        // Log only the error class. Messages can echo request content.
        console.error('unhandled error', e && e.name);
        response = json(500, { error: 'Something went wrong. Try again.' });
      }
    }

    response.headers = { ...(response.headers || {}), ...corsHeaders(origin, allowed) };
    // A response that sets or clears the session cookie itself must not be overridden by a refresh cookie.
    const own = response.cookies || [];
    if (extraCookies.length && !own.some((c) => c.startsWith(`${SESSION_COOKIE}=`))) response.cookies = [...own, ...extraCookies];
    console.log(JSON.stringify({ method, route: routeName, status: response.statusCode }));
    return response;
  };
}

let cached;
export async function handler(event) {
  if (!cached) {
    const stage = process.env.STAGE;
    cached = createHandler({
      config: {
        stage,
        appOrigin: process.env.APP_ORIGIN,
        allowedOrigins: process.env.ALLOWED_ORIGINS,
        apiBase: process.env.API_BASE,
        secureCookies: String(process.env.APP_ORIGIN).startsWith('https://'),
      },
      db: createDb({ table: process.env.TABLE_NAME }),
      secrets: createSecrets({ stage }),
    });
  }
  return cached(event);
}
