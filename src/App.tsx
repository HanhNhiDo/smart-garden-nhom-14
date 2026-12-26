import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Activity as ActivityIcon, ArrowDownToLine, ArrowRight, Bell, Check, ChevronLeft, ChevronRight, CircleHelp, Clock3, Droplets, History, LayoutDashboard, LogOut, LoaderCircle, Menu, MoreHorizontal, Radio, RefreshCw, Settings2, ShieldCheck, SlidersHorizontal, Sprout, Square, TriangleAlert, UserPlus, Wifi, WifiOff, X } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, blockedReason, formatTime, isMock, mockApi, zoneConfig } from './api';
import type { Command, Garden, Reading, Scenario, SessionAccount, Zone, ZoneConfig } from './types';
import Plant from './Plant';
import AlertCenter from './AlertCenter';
import GardenOverview from './GardenOverview';
import { chartAxis } from './time';

const pages = [{ id: 'overview', label: 'Tổng quan', icon: LayoutDashboard }, { id: 'history', label: 'Lịch sử dữ liệu', icon: History }, { id: 'alerts', label: 'Cảnh báo', icon: Bell }, { id: 'settings', label: 'Cài đặt', icon: Settings2 }] as const;
type Page = typeof pages[number]['id'];
const colors = ['#2e7655', '#d59a43', '#87a5a0'];
const errorMessage = (e: unknown) => e instanceof Error ? e.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
const dateLabel = () => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

function Modal({ title, children, close }: { title: string; children: ReactNode; close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={close} onClick={e => { if (e.target === ref.current) close(); }} aria-labelledby="modal-title"><div className="modal-heading"><h2 id="modal-title">{title}</h2><button className="icon-btn" onClick={close} aria-label="Đóng"><X size={20} /></button></div>{children}</dialog>;
}

function AccountForm({ create, close, saved }: {
  create(username: string, password: string): Promise<void>;
  close(): void;
  saved(username: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const username = String(fields.get('username') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    if (!username) { setError('Nhập tên đăng nhập.'); return; }
    if ([...password].length < 8) { setError('Mật khẩu cần ít nhất 8 ký tự.'); return; }
    if (password !== fields.get('confirmation')) { setError('Hai mật khẩu chưa khớp.'); return; }

    setBusy(true);
    setError('');
    try {
      await create(username, password);
      saved(username);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <form className="config-form" onSubmit={submit}>
    <label>Tên đăng nhập<input name="username" autoComplete="username" autoCapitalize="none" maxLength={128} required /></label>
    <label>Mật khẩu<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={1024} required /><small>Ít nhất 8 ký tự</small></label>
    <label>Nhập lại mật khẩu<input name="confirmation" type="password" autoComplete="new-password" maxLength={1024} required /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="modal-actions">
      <button type="button" className="btn secondary" disabled={busy} onClick={close}>Hủy</button>
      <button className="btn primary" disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo tài khoản'}</button>
    </div>
  </form>;
}

function ZoneChoice({ label, value, options, onChange }: {
  label: string; value: string; options: string[]; onChange(value: string): void;
}) {
  const [custom, setCustom] = useState(Boolean(value && !options.includes(value)));
  return <div>
    <label>{label}
      <select aria-label={label} value={custom ? '__custom' : value} onChange={event => {
        const selected = event.target.value;
        setCustom(selected === '__custom');
        onChange(selected === '__custom' ? '' : selected);
      }}>
        <option value="" disabled>Chọn {label.toLowerCase()}</option>
        {options.map(option => <option key={option}>{option}</option>)}
        <option value="__custom">Nhập tên khác…</option>
      </select>
    </label>
    {custom && <input aria-label={label + ' khác'} required maxLength={40} value={value} onChange={e => onChange(e.target.value)} />}
  </div>;
}

function ConfigForm({ zone, close, saved }: { zone: Zone; close(): void; saved(): Promise<void> }) {
  const [config, setConfig] = useState<ZoneConfig>(() => zoneConfig(zone));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function submit(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api.updateZone(zone.id, { ...config, name: config.name.trim(), plant: config.plant.trim(), location: config.location.trim() }); await saved(); close(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  return <form onSubmit={submit} className="config-form"><p className="muted">Vùng {zone.id} · {zone.name}</p>
    <label>Ngưỡng tưới (0–100)<input type="number" required min="0" max="100" step="1" value={Number.isNaN(config.threshold) ? '' : config.threshold} onChange={e => setConfig({ ...config, threshold: e.target.valueAsNumber })} /><small>Ở chế độ tự động, vùng này bắt đầu tưới khi độ ẩm đất thấp hơn ngưỡng đã đặt.</small></label>
    <label>Tên vùng<input required maxLength={40} value={config.name} onChange={e => setConfig({ ...config, name: e.target.value })} /></label>
    <div className="form-grid">
      <ZoneChoice label="Loại cây" value={config.plant} options={['Húng quế', 'Trầu bà', 'Lưỡi hổ', 'Bạc hà', 'Xà lách', 'Cà chua']} onChange={plant => setConfig({ ...config, plant })} />
      <ZoneChoice label="Vị trí" value={config.location} options={['Ban công', 'Bệ cửa sổ', 'Phòng khách', 'Sân thượng', 'Sân vườn', 'Nhà bếp']} onChange={location => setConfig({ ...config, location })} />
    </div>
    <label>Chế độ tưới<select value={config.mode} onChange={e => setConfig({ ...config, mode: e.target.value as Zone['mode'] })}><option value="auto">Tự động theo ngưỡng</option><option value="manual">Thủ công</option></select></label>
    <div className="form-grid"><label>Mỗi lần bật bơm (giây)<input type="number" required min="1" max="3" value={config.pulseSeconds} onChange={e => setConfig({ ...config, pulseSeconds: +e.target.value })} /></label><label>Chờ nước ngấm (giây)<input type="number" required min="60" max="600" value={config.soakSeconds} onChange={e => setConfig({ ...config, soakSeconds: +e.target.value })} /></label></div>
    <label>Số lần bật bơm tối đa mỗi lượt<input type="number" required min="1" max="3" value={config.maxPulses} onChange={e => setConfig({ ...config, maxPulses: +e.target.value })} /></label>
    <p className="helper"><ShieldCheck size={17} /> Mỗi lần bật bơm tối đa 3 giây, chờ ít nhất 60 giây cho nước ngấm. Mỗi lượt bật bơm tối đa 3 lần.</p>
    {error && <p className="error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="btn secondary" disabled={busy} onClick={close}>Hủy</button><button className="btn primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} {busy ? 'Đang lưu…' : 'Lưu cấu hình'}</button></div>
  </form>;
}

function HistoryPanel({ full, garden, initialZone = 'all' }: { full?: boolean; garden: Garden; initialZone?: string }) {
  const [zone, setZone] = useState(initialZone), [range, setRange] = useState('24'), [metric, setMetric] = useState('moisture');
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [readings, setReadings] = useState<Reading[]>([]), [busy, setBusy] = useState(true), [error, setError] = useState(''), [page, setPage] = useState(0), [retry, setRetry] = useState(0);
  const [domain, setDomain] = useState<[number, number]>([0, 1]);
  const [chartWidth, setChartWidth] = useState(400);
  const axis = chartAxis(domain[0], domain[1], chartWidth);
  const tick = Math.floor(Date.parse(garden.device.lastSeen) / 300_000);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setBusy(true); setError(''); setPage(0);
      const end = range === 'custom' && to ? new Date(`${to}+07:00`) : new Date();
      const start = range === 'custom' && from ? new Date(`${from}+07:00`) : new Date(end.getTime() - +range * 3_600_000);
      if (!Number.isFinite(+start) || !Number.isFinite(+end) || +start >= +end || +end - +start > 31 * 86_400_000) { setError('Chọn giờ bắt đầu và kết thúc trong khoảng tối đa 31 ngày.'); setBusy(false); return; }
      try { const data = await api.getHistory(start.toISOString(), end.toISOString(), zone === 'all' ? undefined : +zone); if (!cancelled) { setDomain([+start, +end]); setReadings(data); } } catch (e) { if (!cancelled) { setReadings([]); setError(errorMessage(e)); } } finally { if (!cancelled) setBusy(false); }
    }
    void load(); return () => { cancelled = true; };
  }, [zone, range, from, to, tick, retry]);
  const grouped = new Map<string, Record<string, number | string | null>>();
  readings.forEach(r => { const row = grouped.get(r.timestamp) || { timestamp: Date.parse(r.timestamp) }; row[`zone${r.zoneId}`] = r.moisture; row.temperature = r.temperature; row.humidity = r.humidity; row.light = r.light; grouped.set(r.timestamp, row); });
  const data = [...grouped.values()].sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  const sorted = [...readings].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || a.zoneId - b.zoneId);
  const maxPage = Math.max(0, Math.ceil(sorted.length / 10) - 1);
  const units: Record<string, string> = { moisture: 'Chỉ số ẩm đất · 0–100', temperature: 'Nhiệt độ · °C', humidity: 'Độ ẩm không khí · %', light: 'Mức sáng tương đối · 0–100' };
  function exportCsv() {
    const csv = '\uFEFF' + ['Thời gian (giờ Việt Nam),Vùng,Ẩm đất tương đối,Nhiệt độ (°C),Độ ẩm không khí (%),Sáng tương đối', ...sorted.map(r => `${new Date(r.timestamp).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })},${r.zoneId},${r.moisture ?? ''},${r.temperature},${r.humidity},${r.light}`)].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' })); const a = document.createElement('a'); a.href = url; a.download = 'smart-garden-lich-su.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="panel chart-panel"><div className="section-heading"><div><h2>Số liệu theo thời gian</h2><p className="muted">{units[metric]} · Giờ Việt Nam</p></div>{full && <button className="btn secondary compact" onClick={exportCsv} disabled={busy || !readings.length || !!error}><ArrowDownToLine size={16} /> Xuất CSV</button>}</div>
    <div className="chart-controls"><div className="segmented">{[['24', '24 giờ'], ['168', '7 ngày'], ['720', '30 ngày']].map(([v, label]) => <button key={v} aria-pressed={range === v} className={range === v ? 'selected' : ''} onClick={() => setRange(v)}>{label}</button>)}{full && <button className={range === 'custom' ? 'selected' : ''} aria-pressed={range === 'custom'} onClick={() => setRange('custom')}>Tùy chọn</button>}</div><div className="filter-group"><select aria-label="Chọn vùng biểu đồ" value={zone} onChange={e => setZone(e.target.value)}><option value="all">Tất cả vùng</option>{garden.zones.map(z => <option key={z.id} value={z.id}>Vùng {z.id}</option>)}</select>{full && <select aria-label="Chọn chỉ số" value={metric} onChange={e => setMetric(e.target.value)}><option value="moisture">Ẩm đất</option><option value="temperature">Nhiệt độ</option><option value="humidity">Độ ẩm không khí</option><option value="light">Ánh sáng</option></select>}</div></div>
    {range === 'custom' && <div className="custom-dates"><label>Từ ngày giờ (VN)<input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></label><label>Đến ngày giờ (VN)<input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></label></div>}
    <div className="chart-wrap" aria-label="Biểu đồ dữ liệu cảm biến" aria-busy={busy}>{busy ? <div className="empty"><LoaderCircle className="spin" /> Đang tải dữ liệu…</div> : error ? <div className="empty"><TriangleAlert /><p role="alert">{error}</p><button className="btn secondary" onClick={() => setRetry(v => v + 1)}>Thử lại</button></div> : !data.length ? <div className="empty"><History /><p>Chưa có dữ liệu trong khoảng thời gian này.</p></div> : <ResponsiveContainer width="100%" height="100%" onResize={width => setChartWidth(width)}><ComposedChart data={data} margin={{ top: 16, right: 22, left: -16, bottom: 0 }}><defs>{colors.map((c, i) => <linearGradient key={c} id={`fill${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={c} stopOpacity={.15} /><stop offset="100%" stopColor={c} stopOpacity={0} /></linearGradient>)}</defs><CartesianGrid vertical={false} stroke="#e9ece5" strokeDasharray="4 4" /><XAxis dataKey="timestamp" type="number" scale="time" domain={domain} ticks={axis.ticks} interval={0} tickFormatter={axis.label} tickMargin={8} axisLine={false} tickLine={false} tick={{ fill: "#526457", fontSize: 14 }} /><YAxis domain={metric === 'temperature' ? ['auto', 'auto'] : [0, 100]} axisLine={false} tickLine={false} tick={{ fill: '#526457', fontSize: 14 }} /><Tooltip labelFormatter={v => formatTime(Number(v), true)} contentStyle={{ borderRadius: 12, border: '1px solid #e3e8dc', fontSize: 14 }} /><Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: 14, paddingTop: 18 }} />{metric === 'moisture' ? garden.zones.filter(z => zone === 'all' || z.id === +zone).map(z => <Area key={z.id} type="monotone" dataKey={`zone${z.id}`} name={z.name} stroke={colors[z.id - 1]} fill={`url(#fill${z.id - 1})`} strokeWidth={2.5} dot={false} isAnimationActive={false} connectNulls={false} />) : <Line type="monotone" dataKey={metric} name={units[metric]} stroke={colors[0]} strokeWidth={2.5} dot={false} isAnimationActive={false} />}{metric === 'moisture' && zone !== 'all' && <ReferenceLine y={garden.zones.find(z => z.id === +zone)?.threshold} stroke="#c88849" strokeDasharray="5 5" label={{ value: 'Ngưỡng', fill: '#9a713c', fontSize: 14 }} />}</ComposedChart></ResponsiveContainer>}</div>
    
    {full && !busy && !error && <><div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Vùng</th><th>Ẩm đất (/100)</th><th>Nhiệt độ</th><th>Độ ẩm không khí</th><th>Mức sáng (/100)</th></tr></thead><tbody>{sorted.slice(page * 10, page * 10 + 10).map(r => <tr key={`${r.timestamp}-${r.zoneId}`}><td>{formatTime(r.timestamp, true)}</td><td>Vùng {r.zoneId}</td><td>{r.moisture ?? 'Lỗi'}</td><td>{r.temperature} °C</td><td>{r.humidity}%</td><td>{r.light}</td></tr>)}</tbody></table></div><div className="pagination"><span>{sorted.length} dòng dữ liệu · Trang {page + 1}/{maxPage + 1}</span><div><button className="icon-btn" aria-label="Trang trước" disabled={!page} onClick={() => setPage(p => p - 1)}><ChevronLeft size={18} /></button><button className="icon-btn" aria-label="Trang sau" disabled={page >= maxPage} onClick={() => setPage(p => p + 1)}><ChevronRight size={18} /></button></div></div></>}
  </section>;
}

export default function App({ account, onSignOut, onCreateAccount }: {
  account: SessionAccount;
  onSignOut(): Promise<void>;
  onCreateAccount?(username: string, password: string): Promise<void>;
}) {
  const initialPage = () => pages.find(p => p.id === window.location.hash.slice(1))?.id || 'overview';
  const [page, setPage] = useState<Page>(initialPage), [garden, setGarden] = useState<Garden | null>(null), [error, setError] = useState(''), [refreshing, setRefreshing] = useState(false);
  const [configZone, setConfigZone] = useState<Zone | null>(null), [waterZone, setWaterZone] = useState<Zone | null>(null), [command, setCommand] = useState<Command | null>(null), [sending, setSending] = useState(false), [toast, setToast] = useState('');
  const [scenario, setScenario] = useState<Scenario>('normal'), [demoOpen, setDemoOpen] = useState(false), [mobileOpen, setMobileOpen] = useState(false), [help, setHelp] = useState(false), [historyZone, setHistoryZone] = useState('all');
  const [accountFormOpen, setAccountFormOpen] = useState(false);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const sendLock = useRef(false);
  const refresh = useCallback(async () => { try { const data = await api.getGarden(); setGarden(data); setError(''); } catch (e) { setError(errorMessage(e)); } }, []);
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 3000); return () => clearInterval(timer); }, [refresh]);
  useEffect(() => { const onHash = () => { setPage(initialPage()); setMobileOpen(false); }; window.addEventListener('hashchange', onHash); return () => window.removeEventListener('hashchange', onHash); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    if (!command || !['pending', 'running'].includes(command.status)) return;
    let cancelled = false, querying = false;
    const start = Date.now();
    const timer = setInterval(async () => {
      if (querying) return; querying = true;
      try {
        if (Date.now() - start > 15_000) throw new Error('Thiết bị chưa phản hồi. Kiểm tra trạng thái bơm trước khi thử lại.');
        const c = await api.getCommand(command.id);
        if (!cancelled) { setCommand(c); if (c.status === 'completed') setToast(c.action === 'stop' ? 'Đã dừng tưới.' : 'Đã tưới xong.'); if (c.status === 'failed') setToast(c.message || 'Lệnh thất bại.'); await refresh(); }
      } catch (e) { if (!cancelled) { setCommand({ ...command, status: 'failed', message: errorMessage(e) }); setToast(errorMessage(e)); } } finally { querying = false; }
    }, 800);
    return () => { cancelled = true; clearInterval(timer); };
  }, [command?.id, command?.status, refresh]);
  const navigate = (next: Page) => { window.location.hash = next; setPage(next); setMobileOpen(false); window.scrollTo({ top: 0 }); };
  async function send(zoneId: number, action: 'water' | 'stop') {
    if (sendLock.current) return; sendLock.current = true; setSending(true);
    try { const c = await api.sendCommand(zoneId, action); setCommand(c); setWaterZone(null); if (c.status === 'completed') setToast('Đã dừng tưới.'); await refresh(); } catch (e) { setToast(errorMessage(e)); } finally { setSending(false); sendLock.current = false; }
  }
  const activeAlerts = garden?.alerts.filter(a => !a.acknowledged) || [];
  const pending = !!command && ['pending', 'running'].includes(command.status);
  const stale = !!garden && Date.now() - Date.parse(garden.device.lastSeen) > 10 * 60_000;
  const available = !!garden && garden.device.online && !stale && !error;
  const ack = async (id: string) => { try { await api.acknowledgeAlert(id); await refresh(); setToast('Đã đọc cảnh báo.'); } catch (e) { setToast(errorMessage(e)); } };
  return <div className="app-shell">
    {mobileOpen && <button className="sidebar-overlay" aria-label="Đóng menu" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}><a className="brand" href="#overview" onClick={() => navigate('overview')}><span className="brand-icon"><Sprout size={26} /></span><span>smart<span className="brand-light">garden</span></span></a><div className="garden-identity"><strong>Vườn nhóm 14</strong>{garden && <span>{garden.zones.length} vùng tưới</span>}</div><nav aria-label="Điều hướng chính">{pages.map(p => <a href={`#${p.id}`} key={p.id} className={page === p.id ? 'nav-item active' : 'nav-item'} aria-current={page === p.id ? 'page' : undefined} onClick={() => navigate(p.id)}><p.icon size={19} /><span>{p.label}</span>{p.id === 'alerts' && activeAlerts.length > 0 && <span className="nav-count">{activeAlerts.length}</span>}</a>)}<button className="nav-item help-nav" onClick={() => { setMobileOpen(false); setHelp(true); }}><CircleHelp size={19} />Hướng dẫn sử dụng</button></nav><div className="sidebar-bottom"><div className="profile"><span>N14</span><div><b>Nhóm 14</b></div></div></div></aside>
    <div className="workspace"><header className="topbar"><div className="breadcrumb"><button className="icon-btn mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Mở menu"><Menu size={21} /></button><span>Smart Garden</span><ChevronRight size={14} /><b>{pages.find(p => p.id === page)?.label}</b></div><div className="topbar-right"><span className={`connection ${available ? '' : 'disconnected'}`}>{available ? <Wifi size={14} /> : <WifiOff size={14} />}{available ? 'Đã kết nối thiết bị' : 'Chưa kết nối thiết bị'}</span><button className="notification icon-btn" aria-label={`Cảnh báo: ${activeAlerts.length} chưa xem`} onClick={() => navigate('alerts')}><Bell size={19} />{activeAlerts.length > 0 && <i />}</button>
      <details className="account-menu" ref={accountMenu}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}
        onKeyDown={e => {
          if (e.key !== 'Escape' || !e.currentTarget.open) return;
          e.currentTarget.open = false;
          e.currentTarget.querySelector('summary')?.focus();
        }}>
        <summary className="user-avatar" aria-label="Tài khoản">{account.username === 'Nhóm 14' ? '14' : [...account.username].slice(0, 2).join('').toUpperCase()}</summary>
        <div className="account-menu-panel">
          <div className="account-menu-identity"><b>{account.username}</b><small>{account.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}</small></div>
          {onCreateAccount && <button type="button" onClick={() => {
            if (accountMenu.current) accountMenu.current.open = false;
            setAccountFormOpen(true);
          }}><UserPlus size={17} /> Thêm tài khoản mới</button>}
          <button type="button" onClick={() => {
            if (accountMenu.current) accountMenu.current.open = false;
            void onSignOut().catch(() => setToast('Chưa đăng xuất được. Vui lòng thử lại.'));
          }}><LogOut size={17} /> Đăng xuất</button>
        </div>
      </details>
    </div></header>
      <main><div className="page-heading"><div><h1>{page === 'overview' ? 'Khu vườn của bạn' : page === 'history' ? 'Lịch sử theo dõi' : page === 'alerts' ? 'Cảnh báo' : 'Cài đặt khu vườn'}</h1><p className="page-subtitle">{page === 'overview' ? 'Theo dõi độ ẩm đất và điều khiển tưới cho từng vùng.' : page === 'history' ? 'Xem lại số liệu cảm biến và các lần tưới.' : page === 'alerts' ? 'Theo dõi các cảnh báo và sự cố cần xử lý.' : 'Đặt ngưỡng độ ẩm và chọn chế độ tưới cho từng vùng.'}</p></div><div className="heading-actions"><span className="date-label">{dateLabel()}</span><button className="btn secondary compact" disabled={refreshing} onClick={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }}><RefreshCw size={15} className={refreshing ? 'spin' : ''} /> Làm mới</button></div></div>
      {isMock && <div className="demo-strip"><button onClick={() => setDemoOpen(!demoOpen)} aria-expanded={demoOpen}><SlidersHorizontal size={15} /> Thử tình huống <ChevronRight size={14} className={demoOpen ? 'rotate' : ''} /></button></div>}
      {demoOpen && isMock && <div className="demo-options"><label>Tình huống kiểm thử<select value={scenario} onChange={async e => { const s = e.target.value as Scenario; setScenario(s); mockApi.setScenario(s); await refresh(); }}><option value="normal">Hoạt động bình thường</option><option value="empty">Bình cạn nước</option><option value="offline">Mất kết nối</option><option value="locked">Công tắc tự tưới tắt</option><option value="sensor">Lỗi cảm biến vùng 3</option><option value="failure">Lệnh tưới thất bại</option></select></label></div>}
      {error && <div className="alert-banner critical" role="alert"><WifiOff size={19} /><div><b>Không tải được dữ liệu hệ thống</b><p>{error} {garden ? 'Đang hiển thị số liệu nhận được trước đó. Tạm thời chưa thể gửi yêu cầu tưới.' : 'Không kết nối được máy chủ. Vui lòng thử lại sau.'}</p></div><button onClick={() => void refresh()}>Thử lại</button></div>}
      {!garden ? <div className="panel empty initial-loading">{error ? <WifiOff size={32} /> : <LoaderCircle className="spin" size={32} />}<h2>{error ? 'Chưa có dữ liệu khu vườn' : 'Đang tải dữ liệu…'}</h2><p className="muted">{error ? 'Số liệu sẽ xuất hiện khi kết nối lại được với hệ thống.' : 'Đang lấy số liệu và trạng thái thiết bị.'}</p></div> : <>
      {page !== 'alerts' && garden.alerts.filter(a => !a.resolvedAt && a.severity === 'critical').slice(0, 1).map(a => <div key={a.id} className="alert-banner critical"><TriangleAlert size={21} /><div><b>{a.title}</b><p>{a.description}</p></div><button onClick={() => navigate('alerts')}>Xem chi tiết <ArrowRight size={15} /></button></div>)}
      {pending && <div className="command-strip" role="status"><LoaderCircle size={18} className="spin" /><span><b>{command.status === 'pending' ? 'Đã gửi yêu cầu, đang chờ thiết bị' : command.action === 'stop' ? 'Đang dừng tưới' : 'Đang tưới'}</b> · Vùng {command.zoneId}</span><button className="btn secondary compact" disabled={sending} onClick={() => void send(command.zoneId, 'stop')}><Square size={13} /> Dừng</button></div>}
      {command?.status === 'failed' && <div className="alert-banner critical" role="alert"><TriangleAlert size={19} /><div><b>Không thực hiện được yêu cầu</b><p>{command.message || 'Thiết bị chưa phản hồi. Kiểm tra bơm trước khi thử lại.'}</p></div><button aria-label="Đóng thông báo lệnh" onClick={() => setCommand(null)}><X size={17} /></button></div>}
      {page === 'overview' && <>
        <GardenOverview garden={garden} connected={available} />
        <section id="zones"><div className="section-heading zones-heading"><div><h2>Các vùng trồng <span className="count-label">03</span></h2><p className="muted">Theo dõi độ ẩm và tưới riêng cho từng vùng.</p></div><button className="text-btn" onClick={() => navigate('settings')}>Cài đặt tưới <ArrowRight size={16} /></button></div><div className="zones-grid">{garden.zones.map(z => {
          const dry = z.moisture !== null && z.moisture < z.threshold;
          const reason = error ? 'Không kết nối được máy chủ. Chưa thể gửi yêu cầu tưới.' : blockedReason(garden, z.id);
          const running = z.pump === 'running';
          return <article className={`zone-card ${dry ? 'needs-water' : ''}`} key={z.id}><div className="zone-card-top"><span className="zone-number">VÙNG 0{z.id}</span><button className="icon-btn" aria-label={`Cấu hình vùng ${z.id}`} onClick={() => setConfigZone(z)}><MoreHorizontal size={20} /></button></div><div className="zone-plant-area"><div className={`plant-backdrop plant-bg-${z.id}`} /><Plant variant={z.id} /><span className={`status-pill ${running ? 'watering' : z.moisture === null ? 'danger' : dry ? 'warning' : 'healthy'}`}><i />{running ? 'Đang tưới' : z.moisture === null ? 'Lỗi cảm biến' : dry ? 'Cần tưới' : 'Ổn định'}</span></div><div className="zone-info"><div className="zone-title"><div><h3>{z.name}</h3><p>{[z.plant, z.location].filter(Boolean).join(' · ')}</p></div><span className="mode-pill">{z.mode === 'auto' ? <><RefreshCw size={11} /> Tự động</> : <><SlidersHorizontal size={11} /> Thủ công</>}</span></div><div className="moisture-row"><span><Droplets size={14} /> Độ ẩm đất</span><b>{z.moisture ?? '—'}<small>/100</small></b></div><div className="moisture-track"><div style={{ width: `${z.moisture ?? 0}%`, background: dry ? '#d0a04b' : colors[z.id - 1] }} /><span style={{ left: `${z.threshold}%` }} title={`Ngưỡng ${z.threshold}`} /></div><div className="moisture-caption"><span>Ngưỡng tưới <b>{z.threshold}/100</b></span><button className="threshold-edit" aria-label={`Chỉnh ngưỡng vùng ${z.id}`} onClick={() => setConfigZone(z)}>Chỉnh ngưỡng</button></div><div className="zone-last"><Clock3 size={13} /><span>Tưới gần nhất: {z.lastWatered ? formatTime(z.lastWatered, true) : 'Chưa có'}</span></div><div className="zone-actions"><button className={`btn ${running ? 'stop-btn' : 'water-btn'}`} disabled={sending || (!running && (!!reason || pending)) || (running && !available)} title={!running ? reason || undefined : undefined} onClick={() => running ? void send(z.id, 'stop') : setWaterZone(z)}>{running ? <Square size={15} /> : <Droplets size={15} />}{running ? 'Dừng tưới' : 'Tưới ngay'}</button><button className="btn zone-history" aria-label={`Lịch sử vùng ${z.id}`} onClick={() => { setHistoryZone(String(z.id)); navigate('history'); }}><History size={17} /></button></div>{reason && !running && <p className="lock-reason">{reason}</p>}</div></article>;
        })}</div></section>
        <div className="dashboard-bottom"><HistoryPanel garden={garden} /><section className="panel activity-panel"><div className="section-heading"><div><h2>Nhật ký hoạt động</h2><p className="muted">Các lần tưới và thay đổi gần đây</p></div><ActivityIcon size={19} className="muted" /></div><div className="activity-list">{garden.activities.slice(0, 4).map(a => <div className="activity-item" key={a.id}><span className={`activity-icon ${a.status}`}>{a.status === 'success' ? <Check size={15} /> : a.status === 'failed' ? <TriangleAlert size={15} /> : <Radio size={15} />}</span><div><b>{a.zoneId ? garden.zones.find(z => z.id === a.zoneId)?.name : 'Hệ thống'}</b><p>{a.message}</p><small>{formatTime(a.timestamp, true)}</small></div></div>)}</div><button className="text-btn activity-link" onClick={() => navigate('history')}>Xem lịch sử theo dõi <ArrowRight size={15} /></button></section></div>
      </>}
      {page === 'history' && <><HistoryPanel key={historyZone} full garden={garden} initialZone={historyZone} /><section className="panel all-activity"><div className="section-heading"><div><h2>Lịch sử tưới và cài đặt</h2><p className="muted">Các lần tưới và thay đổi cài đặt gần đây.</p></div></div><div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Vùng</th><th>Hoạt động</th><th>Kết quả</th></tr></thead><tbody>{garden.activities.map(a => <tr key={a.id}><td>{formatTime(a.timestamp, true)}</td><td>{a.zoneId ? `Vùng ${a.zoneId}` : 'Hệ thống'}</td><td>{a.message}</td><td><span className={`status-pill ${a.status === 'failed' ? 'danger' : 'healthy'}`}>{a.status === 'success' ? 'Thành công' : a.status === 'failed' ? 'Thất bại' : 'Ghi nhận'}</span></td></tr>)}</tbody></table></div></section></>}
      {page === 'alerts' && <AlertCenter alerts={garden.alerts} acknowledge={ack} />}
      {page === 'settings' && <div className="settings-layout"><section className="panel"><div className="section-heading"><div><h2>Cài đặt tưới theo vùng</h2><p className="muted">Đặt ngưỡng độ ẩm và thời gian tưới cho từng vùng.</p></div><SlidersHorizontal size={21} className="muted" /></div>{garden.zones.map(z => <div className="settings-zone" key={z.id}><div className="settings-plant"><Plant variant={z.id} /></div><div><h3>{z.name}</h3><p>{[z.plant, z.location].filter(Boolean).join(' · ')} · Vùng {z.id}</p><span>Ngưỡng {z.threshold}/100 · {z.mode === 'auto' ? 'Tự động' : 'Thủ công'}</span></div><button className="btn secondary compact" onClick={() => setConfigZone(z)}><Settings2 size={15} /> Chỉnh sửa</button></div>)}</section><div className="settings-side"><section className="panel"><h2>Thông tin thiết bị</h2><dl className="device-details"><div><dt>Mã thiết bị</dt><dd>{garden.device.id}</dd></div><div><dt>Tự tưới (công tắc AUTO)</dt><dd>{garden.device.armed ? 'Bật' : 'Tắt · chỉ tưới tay'}</dd></div><div><dt>Mực nước</dt><dd>{garden.device.waterOk ? 'Đủ nước' : 'Cạn nước hoặc đứt dây'}</dd></div><div><dt>Cập nhật gần nhất</dt><dd>{formatTime(garden.device.lastSeen, true)}</dd></div><div><dt>Múi giờ</dt><dd>Việt Nam · UTC+7</dd></div></dl></section><section className="safety-info"><ShieldCheck size={25} /><h3>Lưu ý khi sử dụng</h3><p>Công tắc AUTO trên thiết bị chỉ bật hoặc tắt tự tưới; tưới tay trên web vẫn chạy khi công tắc tắt. Khi bình cạn, mọi lần bơm đều bị chặn để bơm không chạy khô. Muốn chặn hẳn bơm, tắt nguồn thiết bị. Chỉ một bơm được chạy tại một thời điểm.</p><p>Ứng dụng hiển thị trạng thái do thiết bị gửi về. Hệ thống chưa đo được lượng nước thực tế đã tưới.</p></section></div></div>}
      <footer><span><Sprout size={14} /> Smart Garden <span className="footer-dot">·</span> Nhóm 14</span><span>Cập nhật lúc {formatTime(garden.device.lastSeen)}{stale && ' · Dữ liệu cũ'}</span></footer></>}
      </main>
    </div>
    {toast && <div className="toast" role="status"><Bell size={18} /><span>{toast}</span><button aria-label="Đóng thông báo" onClick={() => setToast('')}><X size={17} /></button></div>}
    {accountFormOpen && onCreateAccount && <Modal title="Thêm tài khoản mới" close={() => setAccountFormOpen(false)}>
      <AccountForm create={onCreateAccount} close={() => setAccountFormOpen(false)} saved={username => {
        setAccountFormOpen(false);
        setToast(`Đã tạo tài khoản ${username}.`);
      }} />
    </Modal>}
    {configZone && <Modal title={`Cấu hình vùng ${configZone.id}`} close={() => setConfigZone(null)}><ConfigForm zone={configZone} close={() => setConfigZone(null)} saved={async () => { await refresh(); setToast('Đã lưu cài đặt.'); }} /></Modal>}
    {waterZone && garden && <Modal title={`Tưới vùng ${waterZone.id}?`} close={() => { if (!sending) setWaterZone(null); }}><div className="water-confirm"><p><strong>{waterZone.plant}</strong>{waterZone.location && ` · ${waterZone.location}`}</p><p>Thời gian tưới: {waterZone.pulseSeconds} giây.</p>{blockedReason(garden, waterZone.id) && <p className="error">{blockedReason(garden, waterZone.id)}</p>}<div className="modal-actions"><button className="btn secondary" onClick={() => setWaterZone(null)} disabled={sending}>Hủy</button><button className="btn primary" disabled={sending || pending || !!error || !!blockedReason(garden, waterZone.id)} onClick={() => void send(waterZone.id, 'water')}>{sending ? <LoaderCircle className="spin" size={16} /> : <Droplets size={16} />} Bắt đầu tưới</button></div></div></Modal>}
    {help && <Modal title="Hướng dẫn sử dụng" close={() => setHelp(false)}>
      <div className="help-content">
        <p>Smart Garden theo dõi ba vùng trồng và chỉ chạy một bơm tại mỗi thời điểm. Để tưới thủ công, chọn “Tưới ngay” ở vùng cần tưới.</p>

        <h3>Chu kỳ cập nhật</h3>
        <p>ESP32 đọc mực nước mỗi 2 giây, đọc độ ẩm đất mỗi 2 giây khi bơm đang nghỉ và đọc cảm biến môi trường mỗi 10 giây. Khi kết nối MQTT, board gửi số đo mỗi 30 giây và gửi trạng thái khi có thay đổi. Web làm mới tổng quan mỗi 3 giây.</p>
        <h3>Cách đọc các chỉ số</h3>
        <p><strong>Độ ẩm đất (0–100).</strong> Mỗi vùng có một đầu dò riêng. Chỉ số càng thấp thì đất càng khô theo mốc hiệu chuẩn của đầu dò. ESP32 so chỉ số này với ngưỡng của vùng để quyết định có tự tưới hay không.</p>
        <p><strong>Ánh sáng (0–100).</strong> Chỉ số càng cao thì vị trí đặt cảm biến càng sáng. Web hiển thị mức sáng tương đối được quy đổi từ số đo lux.</p>
        <p><strong>Nhiệt độ (°C).</strong> Cho biết nhiệt độ không khí tại vị trí đặt cảm biến.</p>
        <p><strong>Độ ẩm không khí (%).</strong> Cho biết độ ẩm tương đối của không khí quanh cảm biến. Giá trị càng cao thì không khí càng ẩm.</p>
        <p>Xem số đo mới nhất ở mục Tổng quan hoặc chọn từng chỉ số trong mục Lịch sử để theo dõi biến động.</p>

        <h3>Tưới tự động</h3>
        <p>Bật công tắc AUTO trên ESP32 và chọn chế độ Tự động cho vùng trong Cài đặt. Vùng chỉ tự tưới khi độ ẩm đọc được hợp lệ và thấp hơn ngưỡng, bình còn đủ nước và không có bơm nào đang chạy.</p>
        <p>Mặc định trên ESP32, cả ba vùng dùng chế độ Tự động với ngưỡng lần lượt là <strong>45, 35 và 20 trên 100</strong>. Mỗi lần bơm chạy <strong>3 giây</strong>, chờ nước ngấm <strong>120 giây</strong> và tối đa <strong>3 lần mỗi lượt</strong>. Nếu đã tưới đủ số lần mà đất vẫn khô, vùng đó nghỉ 30 phút.</p>
        <p>Nếu đã chỉnh thông số, xem giá trị đang áp dụng cho từng vùng ở mục Cài đặt.</p>

        <h3>Báo cạn nước</h3>
        <p>Khi thiết bị đang chạy, <strong>3 lần đọc liên tiếp dưới 300</strong> theo giá trị thô của cảm biến sẽ báo cạn, dừng bơm đang chạy và khóa cả tưới tay lẫn tự động. Sau khi thêm nước, <strong>3 lần đọc liên tiếp trên 450</strong> sẽ cho phép tưới lại. Từ 300 đến 450, thiết bị giữ trạng thái trước đó.</p>
        <p>Khi khởi động, ESP32 dùng lần đọc đầu tiên. Giá trị dưới 300 sẽ báo cạn ngay. Nếu đã thêm nước mà vẫn báo cạn, kiểm tra dây cảm biến và nguồn điện của thiết bị.</p>
        <button className="btn primary" onClick={() => setHelp(false)}>Đã hiểu <Check size={16} /></button>
      </div>
    </Modal>}
  </div>;
}
