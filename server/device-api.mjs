const routes = {
  GET: /^\/(garden|readings|commands\/[a-f0-9]{32})$/,
  POST: /^\/(commands|alerts\/[a-f0-9]{32}\/acknowledge)$/,
  PUT: /^\/zones\/[1-3]\/config$/,
};

export const devicePrefix = '/device-api/';

// Ánh xạ đường dẫn web sang các API thiết bị được phép chuyển tiếp.
export function deviceTarget(method, requestUrl) {
  const url = new URL(requestUrl, 'http://127.0.0.1:3001');
  const path = url.pathname.slice(devicePrefix.length - 1);
  if (!url.pathname.startsWith(devicePrefix) || !routes[method]?.test(path)) return null;
  return '/api' + path + url.search;
}

// Dùng phiên FastAPI riêng để chuyển tiếp yêu cầu thiết bị từ backend đăng nhập.
export function createDeviceClient({ username, password, origin }) {
  let cookie;
  let pendingLogin;

  // Dùng lại phiên FastAPI hoặc chia sẻ một lần đăng nhập đang chờ.
  function login() {
    if (cookie) return Promise.resolve(cookie);
    pendingLogin ??= (async () => {
      const response = await fetch('http://127.0.0.1:3001/api/session', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      });
      const sessionCookie = response.headers.getSetCookie()
        .map(value => value.split(';', 1)[0]).find(value => /^sg_session=[^;\s]+$/.test(value));
      if (response.status !== 204 || !sessionCookie) throw new Error('FastAPI sign-in failed');
      cookie = sessionCookie;
      return sessionCookie;
    })().finally(() => { pendingLogin = undefined; });
    return pendingLogin;
  }

  // Chuyển tiếp yêu cầu thiết bị và thử lại sau khi làm mới phiên FastAPI.
  return async function requestDevice(path, method, body, active) {
    // Kiểm tra phiên web trước khi gọi API thiết bị.
    async function send(session) {
      if (!active()) return new Response(null, { status: 401 });
      return fetch('http://127.0.0.1:3001' + path, {
        method,
        headers: { Origin: origin, Cookie: session, ...(body && { 'Content-Type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(9000),
      });
    }

    const session = await login();
    let response = await send(session);
    if (response.status !== 401 || !active()) return response;
    await response.body?.cancel();
    if (cookie === session) cookie = undefined;
    // FastAPI rejects an invalid session before handling the operation.
    const renewedSession = await login();
    response = await send(renewedSession);
    if (response.status === 401 && active()) {
      if (cookie === renewedSession) cookie = undefined;
      await response.body?.cancel();
      throw new Error('FastAPI rejected renewed session');
    }
    return response;
  };
}
