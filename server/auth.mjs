import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import argon2 from 'argon2';
import sql from 'mssql';
import { createDeviceClient, devicePrefix, deviceTarget } from './device-api.mjs';

const sessionPath = '/api/session';
const usersPath = '/api/users';
const localOrigin = 'http://127.0.0.1:5174';
const sessionLifetime = 8 * 60 * 60;
const attemptWindow = 60_000;
const maxAttempts = 20;
const maxConcurrentChecks = 4;
const maxBodyBytes = 4096;
const passwordHashOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

// Gửi phản hồi JSON hoặc phản hồi rỗng cho frontend.
function respond(response, status, body) {
  response.setHeader('Cache-Control', 'no-store');
  if (body) response.setHeader('Content-Type', 'application/json');
  response.writeHead(status).end(body ? JSON.stringify(body) : undefined);
}

// Đọc nội dung yêu cầu trước khi xử lý đăng nhập hoặc tạo tài khoản.
async function readJson(request, response) {
  if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    respond(response, 415);
    return;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      response.setHeader('Connection', 'close');
      respond(response, 413);
      return;
    }
    chunks.push(chunk);
  }

  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Report invalid JSON through the same response as other invalid input.
  }
  respond(response, 400);
}

// Lấy và kiểm tra định dạng thông tin tài khoản từ biểu mẫu.
async function readCredentials(request, response) {
  const body = await readJson(request, response);
  if (!body) return;
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = body.password;
  if (!username || username.length > 128 || username.includes('\0') ||
      typeof password !== 'string' || !password || password.length > 1024) {
    respond(response, 400);
    return;
  }
  return { username, password };
}

// Quản lý phiên web, tạo tài khoản và chuyển tiếp yêu cầu thiết bị.
export async function createAuthServer({ findAccount, findSessionAccount, createMember, device, origin = localOrigin }) {
  const appOrigin = new URL(origin);
  const secure = appOrigin.protocol === 'https:';
  if (origin !== appOrigin.origin ||
      (!secure && !(appOrigin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(appOrigin.hostname)))) {
    throw new Error('AUTH_ORIGIN must be an HTTPS origin or an HTTP localhost origin.');
  }

  const cookieName = secure ? '__Host-smart-garden-session' : 'smart-garden-session';
  const cookieOptions = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  const sessionPattern = new RegExp(`(?:^|;\\s*)${cookieName}=([A-Za-z0-9_-]{43})(?=;|$)`);
  const dummyHash = await argon2.hash(randomBytes(32), passwordHashOptions);
  const sessions = new Map();
  const attempts = [];
  let checksInProgress = 0;

  // Điều phối yêu cầu đăng nhập, quản lý phiên và tạo tài khoản.
  async function handle(request, response) {
    const { method } = request;
    const token = sessionPattern.exec(request.headers.cookie ?? '')?.[1];
    const session = sessions.get(token);
    if (request.url.startsWith(devicePrefix)) {
      const target = deviceTarget(method, request.url);
      if (!target) return respond(response, 404);
      if (method !== 'GET' && request.headers.origin !== appOrigin.origin) return respond(response, 403);

      const active = () => session?.expires > Date.now() && sessions.get(token) === session;
      if (!active() || !await findSessionAccount(session.accountId) || !active()) return respond(response, 401);
      if (!device) return respond(response, 503, { message: 'Chưa đặt tài khoản FastAPI trong file .env.' });
      const body = method === 'GET' ? undefined : await readJson(request, response);
      if (method !== 'GET' && !body) return;
      try {
        if (!active()) return respond(response, 401);
        const result = await device(target, method, body, active);
        return respond(response, result.status, result.status === 204 || result.status === 401 ? undefined : await result.json());
      } catch {
        return respond(response, 503, { message: 'Chưa kết nối được FastAPI bằng tài khoản đã cấu hình.' });
      }
    }

    const createUser = request.url === usersPath;
    if (!createUser && request.url !== sessionPath) return respond(response, 404);

    const allowed = createUser ? ['POST'] : ['GET', 'POST', 'DELETE'];
    if (!allowed.includes(method)) {
      response.setHeader('Allow', allowed.join(', '));
      return respond(response, 405);
    }
    if (method !== 'GET' && request.headers.origin !== appOrigin.origin) return respond(response, 403);

    if (method === 'DELETE') {
      sessions.delete(token);
      response.setHeader('Set-Cookie', `${cookieName}=; Max-Age=0; ${cookieOptions}`);
      return respond(response, 204);
    }

    if (createUser || method === 'GET') {
      const account = session?.expires > Date.now() && await findSessionAccount(session.accountId);
      if (!account || sessions.get(token) !== session || session.expires <= Date.now()) {
        sessions.delete(token);
        return respond(response, 401);
      }
      if (method === 'GET') return respond(response, 200, account);
      if (account.role !== 'admin') return respond(response, 403);
    }

    const now = Date.now();
    while (attempts[0] <= now - attemptWindow) attempts.shift();
    if (attempts.length >= maxAttempts || checksInProgress >= maxConcurrentChecks) {
      const seconds = attempts.length >= maxAttempts ? Math.ceil((attempts[0] + attemptWindow - now) / 1000) : 1;
      response.setHeader('Retry-After', seconds);
      return respond(response, 429);
    }
    attempts.push(now);
    checksInProgress += 1;
    try {
      const credentials = await readCredentials(request, response);
      if (!credentials) return;
      const { username, password } = credentials;
      if (createUser) {
        if ([...password].length < 8) return respond(response, 400);
        const hash = await argon2.hash(password, passwordHashOptions);
        if (sessions.get(token) !== session || session.expires <= Date.now()) return respond(response, 401);
        return respond(response, await createMember(session.accountId, username, hash));
      }
      const account = await findAccount(username);
      const valid = await argon2.verify(account?.password_hash ?? dummyHash, password);
      if (!account || !valid) return respond(response, 401);

      sessions.delete(token);
      const newToken = randomBytes(32).toString('base64url');
      sessions.set(newToken, { accountId: account.id, expires: Date.now() + sessionLifetime * 1000 });
      response.setHeader('Set-Cookie', `${cookieName}=${newToken}; Max-Age=${sessionLifetime}; ${cookieOptions}`);
      respond(response, 200, { username: account.username, role: account.role });
    } finally {
      checksInProgress -= 1;
    }
  }

  const server = createServer({ requestTimeout: 10_000, headersTimeout: 10_000, connectionsCheckingInterval: 1000 },
    (request, response) => {
      void handle(request, response).catch(() => {
        if (!response.destroyed) respond(response, 503);
      });
    });
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expires <= now) sessions.delete(token);
    }
  }, attemptWindow).unref();
  server.once('close', () => clearInterval(cleanup));
  return server;
}

// Kết nối SQL Server, chuẩn bị truy vấn tài khoản và mở API đăng nhập.
async function main() {
  const { MSSQL_HOST, MSSQL_DATABASE, MSSQL_USER, MSSQL_PASSWORD } = process.env;
  if (!MSSQL_HOST || !MSSQL_DATABASE || !MSSQL_USER || !MSSQL_PASSWORD) {
    throw new Error('Set MSSQL_HOST, MSSQL_DATABASE, MSSQL_USER and MSSQL_PASSWORD for SQL Server.');
  }
  const port = Number(process.env.MSSQL_PORT || '1433');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('MSSQL_PORT must be a valid TCP port.');
  const trustServerCertificate = process.env.MSSQL_TRUST_SERVER_CERTIFICATE === 'true';
  if (trustServerCertificate && !['127.0.0.1', 'localhost', '::1'].includes(MSSQL_HOST)) {
    throw new Error('MSSQL_TRUST_SERVER_CERTIFICATE is only supported for local SQL Server.');
  }

  const db = new sql.ConnectionPool({
    server: MSSQL_HOST,
    port,
    database: MSSQL_DATABASE,
    user: MSSQL_USER,
    password: MSSQL_PASSWORD,
    connectionTimeout: 5000,
    requestTimeout: 4000,
    pool: { max: maxConcurrentChecks },
    options: { encrypt: true, trustServerCertificate },
  });
  db.on('error', (error) => console.error('SQL Server connection error:', error.code ?? error.name));
  try {
    await db.connect();
    await db.request().query('SELECT TOP (0) id, username, password_hash, role FROM dbo.users');
    const server = await createAuthServer({
      origin: process.env.AUTH_ORIGIN,
      device: process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD ? createDeviceClient({
        username: process.env.ADMIN_USERNAME,
        password: process.env.ADMIN_PASSWORD,
        origin: process.env.AUTH_ORIGIN || localOrigin,
      }) : undefined,
      // Lấy dữ liệu tài khoản để đối chiếu mật khẩu khi đăng nhập.
      async findAccount(username) {
        const result = await db.request().input('username', sql.NVarChar(128), username)
          .query('SELECT id, username, password_hash, role FROM dbo.users WHERE username = @username');
        return result.recordset[0];
      },
      // Đọc lại tài khoản và vai trò khi kiểm tra phiên hiện tại.
      async findSessionAccount(id) {
        const result = await db.request().input('id', sql.BigInt, id)
          .query('SELECT username, role FROM dbo.users WHERE id = @id');
        return result.recordset[0];
      },
      // Tạo tài khoản thành viên khi người yêu cầu vẫn có quyền quản trị.
      async createMember(adminId, username, hash) {
        try {
          const result = await db.request().input('adminId', sql.BigInt, adminId)
            .input('username', sql.NVarChar(128), username).input('hash', sql.VarChar(255), hash)
            .query(`INSERT INTO dbo.users (username, password_hash, role)
              SELECT @username, @hash, 'member'
              WHERE EXISTS (SELECT 1 FROM dbo.users WHERE id = @adminId AND role = 'admin')`);
          return result.rowsAffected[0] === 1 ? 201 : 403;
        } catch (error) {
          if (error.number === 2601 || error.number === 2627) return 409;
          throw error;
        }
      },
    });
    server.listen(3000, '127.0.0.1');
    await once(server, 'listening');
    console.log(`Authentication API ready at http://127.0.0.1:3000${sessionPath} (sqlserver)`);
    server.once('close', () => void db.close());
  } catch (error) {
    await db.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error('Could not start authentication:', error.code ?? error.message);
    process.exitCode = 1;
  });
}
