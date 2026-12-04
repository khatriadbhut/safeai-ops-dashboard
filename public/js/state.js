export const DEFAULTS = Object.freeze({ q: '', service: '', from: '', to: '', metric: 'errorRate' });
const KEYS = Object.keys(DEFAULTS);
export function selectedPeriod(state, dataRange) {
  const start = new Date(`${dataRange.to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  const defaultFrom = start.toISOString().slice(0, 10);
  return {
    from: state.from || (defaultFrom < dataRange.from ? dataRange.from : defaultFrom),
    to: state.to || dataRange.to,
  };
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
export function readState(search = '') {
  const params = new URLSearchParams(search);
  const state = { ...DEFAULTS };
  state.q = params.get('q') || '';
  const service = (params.get('service') || '').trim().toLowerCase();
  state.service = /^[a-z0-9][a-z0-9-]*$/.test(service) ? service : '';
  for (const key of ['from', 'to']) {
    const value = params.get(key) || '';
    state[key] = validDate(value) ? value : '';
  }
  if (state.from && state.to && state.from > state.to) state.from = state.to = '';
  const metric = params.get('metric');
  if (['errorRate', 'p95Ms', 'costPerDay'].includes(metric)) state.metric = metric;
  return state;
}
export function stateSearch(state) {
  const params = new URLSearchParams();
  for (const key of KEYS) if (state[key] && state[key] !== DEFAULTS[key]) params.set(key, state[key]);
  return params.toString();
}
export function createState({ location, history, events }) {
  let current = readState(location.search);
  const listeners = new Set();
  const notify = (source) => listeners.forEach((listener) => listener({ ...current }, source));
  const pop = () => { current = readState(location.search); notify('popstate'); };
  events.addEventListener('popstate', pop);
  return {
    get: () => ({ ...current }),
    set(patch, source = 'user') {
      const next = readState(stateSearch({ ...current, ...patch }));
      if (KEYS.every((key) => next[key] === current[key])) return;
      current = next;
      const search = stateSearch(current);
      history.pushState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash || ''}`);
      notify(source);
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    destroy() { events.removeEventListener('popstate', pop); listeners.clear(); },
  };
}
