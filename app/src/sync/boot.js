// What the URL said when the page loaded, read once and then removed from the address bar. The server's sign-in
// callback sends the browser back to `return` (we ask for /?onboard=1 or /?settings=sync), with ?auth_error= on failure.
function read() {
  try {
    const q = new URLSearchParams(location.search)
    const out = { settings: q.get('settings'), onboard: q.has('onboard'), authError: q.get('auth_error') }
    if (out.settings || out.onboard || out.authError) {
      ['settings', 'onboard', 'auth_error'].forEach(k => q.delete(k))
      const rest = q.toString()
      history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash)
    }
    return out
  } catch { return { settings: null, onboard: false, authError: null } }
}
export const BOOT = read()

export const AUTH_ERRORS = {
  denied: 'Sign-in was cancelled.',
  provider: "The sign-in provider didn't finish. Try again.",
  linked_elsewhere: 'That account is already linked to a different user.',
}
