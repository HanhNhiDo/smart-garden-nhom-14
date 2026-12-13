import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockedReason, createMockApi, validConfig } from './api';
import type { ZoneConfig } from './types';

describe('Luồng điều khiển mô phỏng', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it('chờ xác nhận, chạy và hoàn tất một xung', async () => {
    const api = createMockApi();
    const c = await api.sendCommand(1, 'water');
    expect(c.status).toBe('pending');
    expect((await api.getGarden()).zones[0].pump).toBe('idle');
    vi.advanceTimersByTime(800);
    expect((await api.getCommand(c.id)).status).toBe('running');
    expect((await api.getGarden()).zones[0].pump).toBe('running');
    vi.advanceTimersByTime(3000);
    expect((await api.getCommand(c.id)).status).toBe('completed');
    expect((await api.getGarden()).zones[0].pump).toBe('idle');
  });
  it('khóa lệnh trùng trong lúc chờ và khi một bơm đang chạy', async () => {
    const api = createMockApi();
    await api.sendCommand(1, 'water');
    await expect(api.sendCommand(2, 'water')).rejects.toThrow('chờ xử lý');
    vi.advanceTimersByTime(800);
    await expect(api.sendCommand(2, 'water')).rejects.toThrow('Đang tưới');
  });
  it('dừng hủy lệnh chờ và không tự chạy lại', async () => {
    const api = createMockApi();
    const c = await api.sendCommand(1, 'water');
    await api.sendCommand(1, 'stop');
    vi.advanceTimersByTime(1000);
    expect((await api.getCommand(c.id)).status).toBe('completed');
    expect((await api.getGarden()).zones.every(z => z.pump === 'idle')).toBe(true);
  });
  it.each(['empty', 'offline', 'sensor'] as const)('khóa tưới trong tình huống %s', async scenario => {
    const api = createMockApi(); api.setScenario(scenario);
    const g = await api.getGarden();
    expect(blockedReason(g, 3)).toBeTruthy();
    await expect(api.sendCommand(3, 'water')).rejects.toThrow();
  });
  it('công tắc AUTO tắt vẫn cho tưới tay', async () => {
    const api = createMockApi(); api.setScenario('locked');
    const g = await api.getGarden();
    expect(g.device.armed).toBe(false);
    expect(blockedReason(g, 1)).toBeNull();
    expect((await api.sendCommand(1, 'water')).status).toBe('pending');
  });
  it('cạn nước khi đang chạy dẫn đến lệnh thất bại và bơm tắt', async () => {
    const api = createMockApi(); const c = await api.sendCommand(1, 'water');
    vi.advanceTimersByTime(800); await api.getCommand(c.id);
    api.setScenario('empty');
    expect((await api.getCommand(c.id)).status).toBe('failed');
    expect((await api.getGarden()).zones[0].pump).toBe('idle');
  });
  it('mô phỏng phản hồi lệnh thất bại', async () => {
    const api = createMockApi(); api.setScenario('failure');
    const c = await api.sendCommand(1, 'water');
    expect((await api.getCommand(c.id)).status).toBe('failed');
  });
  it('lịch sử có giới hạn điểm và lọc đúng vùng', async () => {
    const api = createMockApi();
    const to = new Date().toISOString(), from = new Date(Date.now() - 30 * 86400000).toISOString();
    const rows = await api.getHistory(from, to, 2);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(121);
    expect(rows.every(r => r.zoneId === 2 && r.timestamp >= from && r.timestamp <= to)).toBe(true);
    await expect(api.getHistory(to, from)).rejects.toThrow();
  });
  it('từ chối cấu hình vượt giới hạn', () => {
    const c: ZoneConfig = { name: 'Cây', plant: 'Bạc hà', location: 'Ban công', mode: 'auto', threshold: 35, pulseSeconds: 3, soakSeconds: 60, maxPulses: 3 };
    expect(validConfig(c)).toBe(true);
    expect(validConfig({ ...c, pulseSeconds: 4 })).toBe(false);
    expect(validConfig({ ...c, threshold: Number.NaN })).toBe(false);
    expect(validConfig({ ...c, name: ' ' })).toBe(false);
    expect(validConfig({ ...c, soakSeconds: 0 })).toBe(false);
  });
});
