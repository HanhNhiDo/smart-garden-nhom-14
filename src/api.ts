import type { Activity, Command, Garden, Reading, Scenario, Zone, ZoneConfig } from './types';

export interface GardenApi {
  getGarden(): Promise<Garden>;
  getHistory(from: string, to: string, zoneId?: number): Promise<Reading[]>;
  sendCommand(zoneId: number, action: 'water' | 'stop'): Promise<Command>;
  getCommand(id: string): Promise<Command>;
  updateZone(id: number, config: ZoneConfig): Promise<void>;
  acknowledgeAlert(id: string): Promise<void>;
}
export const isMock = (import.meta.env.VITE_DATA_MODE || 'mock') === 'mock';
export { formatTime } from './time';
export function blockedReason(g: Garden, zoneId: number): string | null {
  if (!g.device.online || Date.now() - Date.parse(g.device.lastSeen) > 10 * 60_000) return 'Thiết bị mất kết nối hoặc dữ liệu đã cũ.';
  if (!g.device.waterOk) return 'Bình đã cạn. Thêm nước rồi gạt công tắc ARM tắt rồi bật lại.';
  if (!g.device.armed) return 'Chưa mở khóa tưới. Gạt công tắc ARM trên thiết bị tắt rồi bật lại để cho phép tưới.';
  const zone = g.zones.find(z => z.id === zoneId);
  if (!zone || zone.moisture === null) return 'Cảm biến vùng này chưa có dữ liệu hợp lệ.';
  if (g.zones.some(z => z.pump === 'running')) return 'Đang tưới vùng khác. Chờ tưới xong hoặc dừng trước khi tưới vùng này.';
  return null;
}
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const clone = <T,>(value: T): T => structuredClone(value);
// randomUUID is unavailable on plain HTTP LAN origins used for phone demos.
const newId = () => globalThis.crypto?.randomUUID?.() || Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
export function createMockApi() {
  let scenario: Scenario = 'normal';
  let g: Garden = {
    device: { id: 'SG-C3-014', online: true, armed: true, waterOk: true, lastSeen: ago(0) },
    environment: { temperature: 28.4, humidity: 72, light: 68 },
    zones: [
      { id: 1, name: 'Vườn rau nhỏ', plant: 'Húng quế', location: 'Bệ cửa sổ', moisture: 64, threshold: 35, mode: 'auto', pump: 'idle', lastWatered: ago(42), pulseSeconds: 3, soakSeconds: 60, maxPulses: 3 },
      { id: 2, name: 'Góc xanh', plant: 'Trầu bà', location: 'Phòng khách', moisture: 28, threshold: 35, mode: 'manual', pump: 'idle', lastWatered: ago(180), pulseSeconds: 3, soakSeconds: 60, maxPulses: 3 },
      { id: 3, name: 'Góc ban công', plant: 'Lưỡi hổ', location: 'Ban công', moisture: 48, threshold: 25, mode: 'auto', pump: 'idle', lastWatered: ago(90), pulseSeconds: 3, soakSeconds: 60, maxPulses: 3 },
    ],
    alerts: [{ id: 'demo-offline', condition: 'offline', severity: 'critical', title: 'Thiết bị mất kết nối', description: 'Kiểm tra nguồn điện và Wi-Fi của thiết bị.', timestamp: ago(125), resolvedAt: ago(120), acknowledged: true }, { condition: 'dry-2', id: 'dry-2', severity: 'warning', title: 'Góc xanh cần được tưới', description: 'Chỉ số ẩm đất 28 thấp hơn ngưỡng 35. Vùng đang ở chế độ thủ công.', timestamp: ago(6), acknowledged: false }],
    activities: [
      { id: 'a1', timestamp: ago(42), zoneId: 1, message: 'Đã tưới trong 3 giây', status: 'success' },
      { id: 'a2', timestamp: ago(90), zoneId: 3, message: 'Đã tưới trong 3 giây', status: 'success' },
      { id: 'a3', timestamp: ago(120), zoneId: null, message: 'Đã kết nối thiết bị và mở khóa tưới', status: 'info' },
    ],
  };
  try {
    const saved = JSON.parse(localStorage.getItem('sg-config-v1') || 'null') as Record<number, ZoneConfig> | null;
    if (saved) g.zones = g.zones.map(z => {
      const c = saved[z.id];
      if (!c) return z;
      const config = zoneConfig({ ...z, ...c });
      return validConfig(config) ? { ...z, ...config } : z;
    });
  } catch { /* A fresh demo works when storage is unavailable. */ }
  try {
    const stored = JSON.parse(localStorage.getItem('sg-alerts-v1') || 'null');
    if (Array.isArray(stored) && stored.every(a => a && typeof a.id === 'string' && Number.isFinite(Date.parse(a.timestamp)))) g.alerts = stored;
  } catch { /* Keep demo data when browser storage is unavailable. */ }
  function persistAlerts() {
    try { localStorage.setItem('sg-alerts-v1', JSON.stringify(g.alerts)); } catch { /* Session history remains available. */ }
  }
  const commands = new Map<string, Command & { created: number; seconds: number; prior: boolean }>();
  const addActivity = (zoneId: number | null, message: string, status: Activity['status']) => {
    g.activities.unshift({ id: newId(), timestamp: ago(0), zoneId, message, status });
    g.activities = g.activities.slice(0, 100);
  };
  const settle = () => {
    for (const c of commands.values()) {
      if (c.status === 'completed' || c.status === 'failed') continue;
      const z = g.zones.find(z => z.id === c.zoneId)!;
      if (scenario === 'failure' || !g.device.online || !g.device.waterOk || !g.device.armed) {
        c.status = 'failed'; c.message = 'Thiết bị không thực hiện được yêu cầu tưới.'; z.pump = 'idle';
        addActivity(z.id, c.message, 'failed');
      } else if (Date.now() - c.created >= c.seconds * 1000 + 700) {
        c.status = 'completed'; z.pump = 'idle';
        if (c.action === 'water') { z.lastWatered = ago(0); addActivity(z.id, `Đã tưới trong ${c.seconds} giây`, 'success'); }
      } else if (Date.now() - c.created >= 700) { c.status = 'running'; z.pump = 'running'; }
    }
  };
  const api: GardenApi & { setScenario(s: Scenario): void } = {
    setScenario(s) {
      scenario = s;
      g.device.online = s !== 'offline'; g.device.waterOk = s !== 'empty';
      g.device.armed = !['empty', 'locked'].includes(s);
      g.zones[2].moisture = s === 'sensor' ? null : 48;
      if (s === 'offline') g.device.lastSeen = ago(16);
      settle();
    },
    async getGarden() {
      settle();
      if (g.device.online) g.device.lastSeen = ago(0);
      const messages: Partial<Record<Scenario, [string, string]>> = {
        empty: ['Bình chứa đã cạn nước', 'Thêm nước vào bình, kiểm tra cảm biến mực nước rồi gạt công tắc ARM tắt rồi bật lại.'],
        offline: ['Thiết bị mất kết nối', 'Số liệu đang hiển thị là lần nhận cuối. Kiểm tra Wi-Fi và nguồn thiết bị.'],
        locked: ['Thiết bị chưa được mở khóa tưới', 'Gạt công tắc ARM trên thiết bị tắt rồi bật lại để cho phép tưới.'],
        sensor: ['Cảm biến vùng 3 không hợp lệ', 'Kiểm tra dây và cảm biến trước khi tưới vùng 3.'],
      };
      const conditions = new Map<string, Pick<Garden['alerts'][number], 'title' | 'description' | 'severity'>>();
      const incident = messages[scenario];
      if (incident) conditions.set(scenario, { title: incident[0], description: incident[1], severity: 'critical' });
      for (const zone of g.zones) {
        if (zone.moisture !== null && zone.moisture < zone.threshold) {
          conditions.set(`dry-${zone.id}`, {
            title: `Đất khô ở vùng ${zone.id} · ${zone.name}`,
            description: `Độ ẩm đất ${zone.moisture}/100, dưới ngưỡng tưới ${zone.threshold}/100.`,
            severity: 'warning',
          });
        }
      }
      const previous = JSON.stringify(g.alerts);
      for (const alert of g.alerts) {
        if (alert.resolvedAt) continue;
        const current = conditions.get(alert.condition || '');
        if (current) {
          Object.assign(alert, current);
          conditions.delete(alert.condition!);
        } else {
          alert.resolvedAt = ago(0);
        }
      }
      for (const [condition, detail] of conditions) {
        g.alerts.unshift({ id: newId(), condition, ...detail, timestamp: ago(0), acknowledged: false });
      }
      if (previous !== JSON.stringify(g.alerts)) persistAlerts();
      return clone(g);
    },
    async getHistory(from, to, zoneId) {
      const start = Date.parse(from), end = Date.parse(to);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) throw new Error('Khoảng thời gian không hợp lệ.');
      const result: Reading[] = [];
      const step = Math.max(5 * 60_000, Math.ceil((end - start) / 120 / 300_000) * 300_000);
      const cappedEnd = Math.min(end, Date.now());
      for (let t = Math.ceil((start + 25_200_000) / step) * step - 25_200_000; t <= cappedEnd; t += step) {
        for (const z of g.zones.filter(z => !zoneId || z.id === zoneId)) {
          const wave = Math.sin(t / 3_600_000 + z.id) * 6;
          result.push({ timestamp: new Date(t).toISOString(), zoneId: z.id, moisture: z.moisture === null ? null : Math.round(Math.max(0, Math.min(100, z.moisture + wave))), temperature: +(28.4 + Math.sin(t / 7_200_000) * 2).toFixed(1), humidity: Math.round(72 + wave), light: Math.round(68 + wave * 2) });
        }
      }
      return result;
    },
    async sendCommand(zoneId, action) {
      settle();
      const z = g.zones.find(z => z.id === zoneId);
      if (!z) throw new Error('Không tìm thấy vùng tưới.');
      if (action === 'stop') {
        for (const c of commands.values()) if (c.zoneId === zoneId && ['pending', 'running'].includes(c.status)) c.status = 'completed';
        z.pump = 'idle'; addActivity(zoneId, 'Đã dừng tưới', 'success');
        const c: Command & { created: number; seconds: number; prior: boolean } = { id: newId(), zoneId, action, status: 'completed', created: Date.now(), seconds: 0, prior: false };
        commands.set(c.id, c); return clone(c);
      }
      const reason = blockedReason(g, zoneId);
      if (reason) throw new Error(reason);
      if ([...commands.values()].some(c => ['pending', 'running'].includes(c.status))) throw new Error('Đang có một lệnh chờ xử lý.');
      const c = { id: newId(), zoneId, action, status: 'pending' as const, created: Date.now(), seconds: z.pulseSeconds, prior: false };
      commands.set(c.id, c); return clone(c);
    },
    async getCommand(id) { settle(); const c = commands.get(id); if (!c) throw new Error('Không tìm thấy lệnh.'); return clone(c); },
    async updateZone(id, config) {
      if (!validConfig(config)) throw new Error('Cấu hình không hợp lệ.');
      if (!g.device.online) throw new Error('Thiết bị mất kết nối. Chưa thể đồng bộ cấu hình.');
      if (g.zones.some(z => z.pump === 'running') || [...commands.values()].some(c => c.status === 'pending')) throw new Error('Chờ lệnh tưới hoàn tất trước khi đổi cấu hình.');
      g.zones = g.zones.map(z => z.id === id ? { ...z, ...config } : z);
      try { localStorage.setItem('sg-config-v1', JSON.stringify(Object.fromEntries(g.zones.map(z => [z.id, zoneConfig(z)])))); } catch { /* Session state is still usable. */ }
      addActivity(id, 'Đã cập nhật cài đặt tưới', 'info');
    },
    async acknowledgeAlert(id) { g.alerts = g.alerts.map(a => a.id === id ? { ...a, acknowledged: true } : a); persistAlerts(); },
  };
  return api;
}
export function zoneConfig(zone: Zone): ZoneConfig {
  const { name, plant, threshold, mode, pulseSeconds, soakSeconds, maxPulses } = zone;
  return { name, plant, location: zone.location ?? '', threshold, mode, pulseSeconds, soakSeconds, maxPulses };
}
export function validConfig(c: ZoneConfig) {
  if (!c.plant?.trim() || c.plant.length > 40 || typeof c.location !== 'string' || c.location.length > 40) return false;
  return typeof c.name === 'string' && c.name.trim().length > 0 && c.name.length <= 40 && ['auto', 'manual'].includes(c.mode) && Number.isInteger(c.threshold) && c.threshold >= 0 && c.threshold <= 100 && Number.isInteger(c.pulseSeconds) && c.pulseSeconds >= 1 && c.pulseSeconds <= 3 && Number.isInteger(c.soakSeconds) && c.soakSeconds >= 60 && c.soakSeconds <= 600 && Number.isInteger(c.maxPulses) && c.maxPulses >= 1 && c.maxPulses <= 3;
}
export const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, { credentials: 'include', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers }, signal: AbortSignal.timeout(8000) });
  if (response.status === 401) window.dispatchEvent(new Event('garden-session-expired'));
  if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.message || `Yêu cầu thất bại (${response.status}).`); }
  return response.status === 204 ? undefined as T : response.json();
}
const httpApi: GardenApi = {
  getGarden: () => request<Garden>('/garden'),
  getHistory: (from, to, zoneId) => request<Reading[]>(`/readings?${new URLSearchParams({ from, to, limit: '360', ...(zoneId ? { zoneId: String(zoneId) } : {}) })}`),
  sendCommand: (zoneId, action) => request<Command>('/commands', { method: 'POST', body: JSON.stringify({ zoneId, action, requestId: newId(), expiresAt: new Date(Date.now() + 5000).toISOString() }) }),
  getCommand: id => request<Command>(`/commands/${encodeURIComponent(id)}`),
  updateZone: (id, config) => request<void>(`/zones/${id}/config`, { method: 'PUT', body: JSON.stringify(config) }),
  acknowledgeAlert: id => request<void>(`/alerts/${encodeURIComponent(id)}/acknowledge`, { method: 'POST' }),
};
export const mockApi = createMockApi();
export const api: GardenApi = isMock ? mockApi : httpApi;
