// Plain fetch to the GitHub and Google endpoints. Only the provider's stable user id, name and avatar are used.
const CONFIG = {
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    user: 'https://api.github.com/user',
    scope: 'read:user',
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    user: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
  },
};

export const PROVIDERS = Object.keys(CONFIG);
export const isProvider = (p) => Object.hasOwn(CONFIG, p);

export function createOAuth({ fetch, secrets, apiBase }) {
  const redirectUri = (provider) => `${apiBase}/auth/${provider}/callback`;

  return {
    async authorizeUrl(provider, state, challenge) {
      const c = CONFIG[provider];
      const q = new URLSearchParams({
        client_id: await secrets.get(`${provider}-id`),
        redirect_uri: redirectUri(provider),
        scope: c.scope,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      if (provider === 'google') q.set('response_type', 'code');
      return `${c.authorize}?${q}`;
    },

    // Returns { id, name, avatar }. Throws a plain Error (no response text) on any failure.
    async exchange(provider, code, verifier) {
      const c = CONFIG[provider];
      const params = {
        client_id: await secrets.get(`${provider}-id`),
        client_secret: await secrets.get(`${provider}-secret`),
        code,
        redirect_uri: redirectUri(provider),
        code_verifier: verifier,
      };
      if (provider === 'google') params.grant_type = 'authorization_code';
      const tokenRes = await fetch(c.token, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
      if (!tokenRes.ok) throw new Error(`${provider} token exchange failed (${tokenRes.status})`);
      const tok = await tokenRes.json();
      if (!tok || typeof tok.access_token !== 'string') throw new Error(`${provider} returned no access token`);

      const userRes = await fetch(c.user, {
        headers: {
          authorization: `Bearer ${tok.access_token}`,
          accept: 'application/json',
          'user-agent': 'dsa-practice-api',
        },
      });
      if (!userRes.ok) throw new Error(`${provider} profile fetch failed (${userRes.status})`);
      const u = await userRes.json();
      if (provider === 'github') {
        if (u.id == null) throw new Error('github profile has no id');
        return { id: String(u.id), name: String(u.name || u.login || 'GitHub user').slice(0, 100), avatar: u.avatar_url || '' };
      }
      if (!u.sub) throw new Error('google profile has no id');
      return { id: String(u.sub), name: String(u.name || 'Google user').slice(0, 100), avatar: u.picture || '' };
    },
  };
}
