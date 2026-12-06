const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const vietnamOffset = 7 * hour;

const clock = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const calendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
});

export function formatTime(value: string | number, withDate = false) {
  const instant = new Date(value);
  const time = clock.format(instant);
  return withDate ? `${calendar.format(instant)} · ${time}` : time;
}

export function chartAxis(start: number, end: number, width: number) {
  const span = Math.max(end - start, minute);
  const capacity = Math.max(4, Math.min(8, Math.floor((width - 60) / 60)));
  const steps = [minute, 5 * minute, 15 * minute, 30 * minute, hour, 2 * hour,
    3 * hour, 6 * hour, 12 * hour, day, 2 * day, 5 * day, 7 * day, 10 * day, 14 * day];
  const step = steps.find(interval => span / interval <= capacity) ?? 14 * day;
  const first = Math.ceil((start + vietnamOffset) / step) * step - vietnamOffset;
  const ticks: number[] = [];
  for (let time = first; time <= end; time += step) ticks.push(time);
  return {
    ticks,
    label: (time: number) => step >= day ? calendar.format(time) : clock.format(time),
  };
}
