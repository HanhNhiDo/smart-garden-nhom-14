import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Sprout } from 'lucide-react';
import App from './App';
import Plant from './Plant';
import { apiBase, isMock } from './api';

const demoSession = 'smart-garden.demo.session';
const demoUser = 'nhom14';
const demoPassword = 'vuon14';

async function sessionRequest(method: 'GET' | 'POST' | 'DELETE', body?: object) {
  const response = await fetch(`${apiBase}/session`, {
    method, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000),
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok && response.status !== 401) throw new Error('Không kết nối được với máy chủ. Bạn thử lại nhé.');
  return response.ok;
}

export default function SignIn() {
  const [state, setState] = useState<'checking' | 'guest' | 'signedIn'>('checking');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    async function restore() {
      try {
        const valid = isMock ? sessionStorage.getItem(demoSession) === 'active' : await sessionRequest('GET');
        if (mounted) setState(valid ? 'signedIn' : 'guest');
      } catch {
        if (mounted) { setState('guest'); setError('Chưa kiểm tra được phiên đăng nhập. Vui lòng thử lại.'); }
      }
    }
    function expired() {
      setState('guest');
      setError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    void restore();
    window.addEventListener('garden-session-expired', expired);
    return () => { mounted = false; window.removeEventListener('garden-session-expired', expired); };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const valid = isMock ? username.trim() === demoUser && password === demoPassword
        : await sessionRequest('POST', { username: username.trim(), password });
      if (!valid) { setError('Tên đăng nhập hoặc mật khẩu chưa đúng.'); return; }
      if (isMock) sessionStorage.setItem(demoSession, 'active');
      setPassword(''); setVisible(false); setState('signedIn');
    } catch { setError('Chưa đăng nhập được. Vui lòng thử lại.'); }
    finally { setBusy(false); }
  }

  async function signOut() {
    if (isMock) sessionStorage.removeItem(demoSession);
    else await sessionRequest('DELETE');
    setError(''); setState('guest');
  }

  if (state === 'signedIn') return <App onSignOut={signOut} />;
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
    {state === 'checking' ? <p role="status">Đang kiểm tra phiên đăng nhập…</p> :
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
        {isMock && <p className="demo-account">Tài khoản mẫu <b>{demoUser}</b> · Mật khẩu <b>{demoPassword}</b></p>}
      </form>}
    </div>
  </section></div>;
}
