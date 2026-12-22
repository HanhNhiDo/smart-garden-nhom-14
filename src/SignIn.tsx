import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Sprout } from 'lucide-react';
import App from './App';
import Plant from './Plant';
import { apiBase, isMock, liveMode } from './api';
import type { SessionAccount } from './types';

const demoSession = 'smart-garden.demo.session';
const rateLimitMessage = 'Đã thử đăng nhập quá nhiều lần. Vui lòng đợi một phút rồi thử lại.';
const demoCredentials = import.meta.env.MODE !== 'auth' && import.meta.env.VITE_AUTH_MODE !== 'api'
  ? { username: 'nhom14', password: 'vuon14' }
  : undefined;
const demoAuth = isMock && demoCredentials !== undefined;
const defaultAccount: SessionAccount = { username: 'Nhóm 14', role: 'member' };
const sessionBase = liveMode ? '/api' : (import.meta.env.VITE_AUTH_BASE_URL || (isMock ? '/api' : apiBase)).replace(/\/$/, '');

// Gửi yêu cầu phiên hoặc tạo tài khoản đến backend xác thực đang dùng.
async function authRequest(path: '/session' | '/users', method: 'GET' | 'POST' | 'DELETE', body?: object) {
  return fetch(`${sessionBase}${path}`, {
    method, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000),
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
}

// Chuyển phản hồi đăng nhập hoặc kiểm tra phiên thành tài khoản cho giao diện.
async function readSession(method: 'GET' | 'POST', body?: object): Promise<SessionAccount | null> {
  const response = await authRequest('/session', method, body);
  if (response.status === 429) throw new Error(rateLimitMessage);
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Không kết nối được với máy chủ. Bạn thử lại nhé.');
  if (response.status === 204 || !response.headers.get('content-type')?.includes('application/json')) {
    if (liveMode) throw new Error('Phản hồi đăng nhập web không hợp lệ.');
    return defaultAccount;
  }
  const bodyText = await response.text();
  if (!bodyText.trim() && !liveMode) return defaultAccount;
  const account = JSON.parse(bodyText);
  if (typeof account?.username !== 'string') {
    if (liveMode) throw new Error('Phản hồi đăng nhập web không hợp lệ.');
    return defaultAccount;
  }
  return { username: account.username, role: account.role === 'admin' ? 'admin' : 'member' };
}

// Hiển thị màn hình đăng nhập hoặc giao diện vườn theo trạng thái phiên.
export default function SignIn() {
  const [session, setSession] = useState<SessionAccount | null>();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    // Khôi phục phiên khi mở hoặc tải lại trang.
    async function restore() {
      try {
        const account = demoAuth
          ? (sessionStorage.getItem(demoSession) === 'active' ? defaultAccount : null)
          : await readSession('GET');
        if (mounted) setSession(account);
      } catch {
        if (mounted) { setSession(null); setError('Chưa kiểm tra được phiên đăng nhập. Vui lòng thử lại.'); }
      }
    }
    // Đưa người dùng về màn hình đăng nhập khi phiên hết hạn.
    function expired() {
      setSession(null);
      setError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    void restore();
    window.addEventListener('garden-session-expired', expired);
    return () => { mounted = false; window.removeEventListener('garden-session-expired', expired); };
  }, []);

  const signedIn = Boolean(session);
  useEffect(() => {
    if (demoAuth || !signedIn) return;
    let active = true;
    // Kiểm tra định kỳ xem phiên trên backend còn hiệu lực.
    async function checkSession() {
      try {
        const account = await readSession('GET');
        if (!active) return;
        setSession(account);
        if (!account) setError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      } catch { /* Keep the current view during a temporary connection failure. */ }
    }
    const timer = window.setInterval(() => void checkSession(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [signedIn]);

  // Gửi biểu mẫu đăng nhập và mở giao diện vườn khi xác thực thành công.
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const account = demoAuth
        ? (username.trim() === demoCredentials?.username && password === demoCredentials?.password ? defaultAccount : null)
        : await readSession('POST', { username: username.trim(), password });
      if (!account) { setError('Tên đăng nhập hoặc mật khẩu chưa đúng.'); return; }
      if (demoAuth) sessionStorage.setItem(demoSession, 'active');
      setPassword(''); setVisible(false); setSession(account);
    } catch (cause) { setError(cause instanceof Error && cause.message === rateLimitMessage ? rateLimitMessage : 'Chưa đăng nhập được. Vui lòng thử lại.'); }
    finally { setBusy(false); }
  }

  // Kết thúc phiên và đưa giao diện về màn hình đăng nhập.
  async function signOut() {
    if (demoAuth) sessionStorage.removeItem(demoSession);
    else {
      const response = await authRequest('/session', 'DELETE');
      if (!response.ok && response.status !== 401) throw new Error('Không thể đăng xuất.');
    }
    setError(''); setSession(null);
  }

  // Gửi yêu cầu tạo thành viên và chuyển lỗi API thành thông báo cho biểu mẫu.
  async function createAccount(username: string, password: string) {
    const response = await authRequest('/users', 'POST', { username, password });
    if (response.status === 201) return;
    if (response.status === 401) {
      const message = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
      setSession(null);
      setError(message);
      throw new Error(message);
    }
    if (response.status === 400) throw new Error('Nhập tên đăng nhập và mật khẩu có ít nhất 8 ký tự.');
    if (response.status === 403) throw new Error('Bạn cần quyền quản trị để thêm tài khoản.');
    if (response.status === 409) throw new Error('Tên đăng nhập này đã được sử dụng.');
    if (response.status === 429) throw new Error('Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.');
    throw new Error('Chưa tạo được tài khoản. Vui lòng thử lại.');
  }

  if (session) return <App account={session} onSignOut={signOut} onCreateAccount={session.role === 'admin' ? createAccount : undefined} />;
  return <div className="signin-page"><section className="signin-card" aria-labelledby="signin-title">
    <div className="signin-garden">
      <div className="signin-brand"><Sprout size={26} aria-hidden="true" />Smart Garden</div>
      <div className="signin-plants" aria-hidden="true">
        <div className="garden-window" />
        <Plant variant={1} /><Plant variant={2} /><Plant variant={3} />
      </div>
    </div>
    <div className="signin-form-panel">
    <h1 id="signin-title">Đăng nhập</h1>
    {session === undefined ? <p role="status">Đang kiểm tra phiên đăng nhập…</p> :
      <form onSubmit={submit}>
        <label htmlFor="signin-user">Tên đăng nhập</label>
        <input id="signin-user" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={e => setUsername(e.target.value)} />
        <label htmlFor="signin-password">Mật khẩu</label>
        <div className="signin-secret">
          <input id="signin-password" name="password" autoComplete="current-password" type={visible ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} />
          <button type="button" className="icon-btn" aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary signin-submit" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}<ArrowRight size={17} /></button>
      </form>}
    </div>
  </section></div>;
}
