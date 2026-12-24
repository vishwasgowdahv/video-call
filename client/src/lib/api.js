export class ApiError extends Error {
  constructor(message, status = 0, code = 'REQUEST_FAILED', data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/**
 * Small fetch wrapper. Session auth lives in an httpOnly cookie, so every
 * request is sent with credentials and no token is kept in JavaScript.
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'NETWORK_ERROR');
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const error = new ApiError(
      data?.error || `The request could not be completed (${response.status}).`,
      response.status,
      data?.code || 'REQUEST_FAILED',
      data,
    );
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event('cove:unauthorized'));
    }
    throw error;
  }

  return data;
}
