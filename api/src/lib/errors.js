// Errors carry a status and a plain sentence. Nothing here ever includes request content.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export const badRequest = (m) => new HttpError(400, m);
export const unauthorized = (m = 'Sign in first.') => new HttpError(401, m);
export const forbidden = (m) => new HttpError(403, m);
export const notFound = (m = 'Not found.') => new HttpError(404, m);
export const tooLarge = (m) => new HttpError(413, m);
export const tooMany = (m) => new HttpError(429, m);

export function json(status, data, extra = {}) {
  return {
    statusCode: status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(extra.headers || {}) },
    ...(extra.cookies && extra.cookies.length ? { cookies: extra.cookies } : {}),
    body: JSON.stringify(data),
  };
}

export function redirect(location, cookies = []) {
  return {
    statusCode: 302,
    headers: { location, 'cache-control': 'no-store' },
    ...(cookies.length ? { cookies } : {}),
    body: '',
  };
}
