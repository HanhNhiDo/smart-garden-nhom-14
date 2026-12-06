import { useState } from 'react';
import { Bell, Check, CheckCheck, Clock3, History, Info, TriangleAlert } from 'lucide-react';
import type { GardenAlert } from './types';
import { formatTime } from './time';

export default function AlertCenter({ alerts, acknowledge }: {
  alerts: GardenAlert[];
  acknowledge(id: string): Promise<void>;
}) {
  const [history, setHistory] = useState(false);
  const [filter, setFilter] = useState('all');
  const active = alerts.filter(alert => !alert.resolvedAt);
  const list = (history ? alerts : active)
    .filter(alert => filter === 'all' || alert.acknowledged === (filter === 'seen'))
    .slice().sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  return <section className="incident-center">
    <div className="incident-toolbar">
      <div className="incident-tabs" aria-label="Danh sách cảnh báo">
        <button aria-pressed={!history} onClick={() => setHistory(false)}><Bell size={17} />Đang xảy ra ({active.length})</button>
        <button aria-pressed={history} onClick={() => setHistory(true)}><History size={17} />Lịch sử cảnh báo</button>
      </div>
      <select aria-label="Lọc cảnh báo" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">Tất cả</option><option value="new">Chưa đọc</option><option value="seen">Đã đọc</option>
      </select>
    </div>
    {list.length === 0 && <div className="incident-empty"><CheckCheck size={26} />
      <h3>{filter === 'all' && !history ? 'Vườn hiện không có cảnh báo' : 'Không có cảnh báo trong mục này'}</h3>
    </div>}
    {list.map(alert => {
      const Icon = alert.resolvedAt ? CheckCheck : alert.severity === 'info' ? Info : TriangleAlert;
      const label = alert.resolvedAt ? 'Đã kết thúc' : alert.severity === 'critical' ? 'Cần xử lý' : alert.severity === 'info' ? 'Thông tin' : 'Cần chú ý';
      return <article className="incident" key={alert.id} data-level={alert.resolvedAt ? 'resolved' : alert.severity}>
        <span className="incident-icon"><Icon size={21} /></span>
        <div className="incident-content">
          <span className="incident-label">{label}</span>
          <h3>{alert.title}</h3><p>{alert.description}</p>
          <div className="incident-times"><Clock3 size={15} />
            <time dateTime={alert.timestamp}>Bắt đầu {formatTime(alert.timestamp, true)}</time>
            {alert.resolvedAt && <time dateTime={alert.resolvedAt}>Kết thúc {formatTime(alert.resolvedAt, true)}</time>}
          </div>
        </div>
        {alert.acknowledged ? <span className="incident-read"><CheckCheck size={16} />Đã đọc</span> :
          <button className="incident-action" onClick={() => void acknowledge(alert.id)}><Check size={16} />Đánh dấu đã đọc</button>}
      </article>;
    })}
  </section>;
}
