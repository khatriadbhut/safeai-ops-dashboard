export const METRICS = ['errorRate', 'p95Ms', 'costPerDay'];
export const LABELS = { errorRate: 'Error rate', p95Ms: 'p95 latency', costPerDay: 'Spend / day' };
export function format(metric, value, daily = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (metric === 'errorRate') return `${(value * 100).toFixed(2)}%`;
  if (metric === 'p95Ms') return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
  if (metric === 'requestsPerDay') return new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(value).replace('K', 'k');
  return `$${Math.round(value).toLocaleString('en-US')}${daily ? '/day' : ''}`;
}
export function dateLabel(iso, options = {}) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...options });
}
export function rangeLabel(range) {
  if (!range) return '';
  const first = dateLabel(range.from);
  const last = dateLabel(range.to);
  return first.split(' ')[1] === last.split(' ')[1] ? `${Number(range.from.slice(8))}–${last}` : `${first}–${last}`;
}
export function changeChip(metric, previous, change, comparable = true) {
  if (!comparable || !change?.direction || previous === null) return '—';
  if (metric !== 'costPerDay') return `${{ up: '↑', down: '↓', flat: '→' }[change.direction]} from ${format(metric, previous)}`;
  const percent = change.percent;
  return percent === null ? '—' : `${percent >= 0 ? '+' : ''}${percent}%`;
}
// These helpers touch the DOM only when called, so pure exports remain usable in Node.
export function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}
export function svg(tag, attrs = {}, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}
