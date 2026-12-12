import { Droplet, LockKeyhole, Power, Sun, Thermometer, Waves, WifiOff } from 'lucide-react';
import type { Garden } from './types';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function pumpStatus(garden: Garden, connected: boolean) {
  if (!connected) return { icon: WifiOff, title: 'Mất kết nối', detail: 'Kiểm tra nguồn điện và Wi-Fi của thiết bị.', tone: 'offline' };
  if (!garden.device.waterOk) return { icon: Waves, title: 'Bình cạn nước', detail: 'Thêm nước rồi gạt công tắc ARM tắt rồi bật lại.', tone: 'locked' };
  if (!garden.device.armed) return { icon: LockKeyhole, title: 'Tưới đang khóa', detail: 'Bình đủ nước. Gạt công tắc ARM tắt rồi bật lại để cho phép tưới.', tone: 'locked' };
  const running = garden.zones.find(zone => zone.pump === 'running');
  if (running) return { icon: Droplet, title: `Đang tưới vùng ${running.id}`, detail: running.name, tone: 'ready' };
  return { icon: Power, title: 'Sẵn sàng tưới', detail: 'Bình đủ nước', tone: 'ready' };
}

export default function GardenOverview({ garden, connected }: { garden: Garden; connected: boolean }) {
  const sensors = [
    { label: 'Nhiệt độ', value: garden.environment.temperature, unit: '°C', Icon: Thermometer, color: '#ad5c3b' },
    { label: 'Độ ẩm không khí', value: garden.environment.humidity, unit: '%', Icon: Droplet, color: '#35758a' },
    { label: 'Ánh sáng', value: garden.environment.light, unit: '/100', Icon: Sun, color: '#91691c' },
  ];
  const status = pumpStatus(garden, connected);
  return <section className="garden-overview" aria-label="Môi trường và thiết bị">
    <dl className="sensor-strip">
      {sensors.map(({ label, value, unit, Icon, color }) => <div className="sensor" key={label}>
        <dt><Icon size={20} color={color} aria-hidden="true" />{label}</dt>
        <dd>{value === null ? '—' : number.format(value)}{value !== null && <small>{unit}</small>}</dd>
      </div>)}
    </dl>
    <div className="pump-summary" data-tone={status.tone}>
      <div className="pump-heading"><span>Hệ thống tưới</span><status.icon size={19} aria-hidden="true" /></div>
      <strong>{status.title}</strong>
      <p>{status.detail}</p>
    </div>
  </section>;
}
