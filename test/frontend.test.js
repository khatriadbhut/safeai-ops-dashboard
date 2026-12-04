import test from 'node:test';
import assert from 'node:assert/strict';
import { format, dateLabel, rangeLabel, changeChip } from '../public/js/format.js';
import { readState, stateSearch, createState, DEFAULTS, selectedPeriod } from '../public/js/state.js';
import { coverageNote } from '../public/js/popovers.js';
import { createApi } from '../public/js/api.js';
import { chartScales, snapBand, linePath } from '../public/js/cards.js';

const response = (body, ok = true) => ({ ok, json: async () => body });
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('format: rates, latency units, spend and unavailable/zero remain distinct', () => {
  assert.equal(format('errorRate', .006), '0.60%');
  assert.equal(format('errorRate', 0), '0.00%');
  assert.equal(format('p95Ms', 245.3), '245 ms');
  assert.equal(format('p95Ms', 1108), '1.1 s');
  assert.equal(format('costPerDay', 1234.4, true), '$1,234/day');
  assert.equal(format('costPerDay', null), '—');
  assert.equal(format('requestsPerDay', 123456.7), '123k');
  assert.equal(format('requestsPerDay', 164123), '164k');
  assert.equal(format('requestsPerDay', 1200000), '1.2M');
  assert.equal(format('requestsPerDay', 0), '0');
  assert.equal(format('requestsPerDay', null), '—');
  assert.equal(format('p95Ms', NaN), '—');
});
test('format: UTC dates, same-month and cross-month ranges and comparison chips', () => {
  assert.equal(dateLabel('2026-10-21'), '21 Oct');
  assert.equal(rangeLabel({ from: '2026-10-24', to: '2026-10-30' }), '24–30 Oct');
  assert.equal(rangeLabel({ from: '2026-09-30', to: '2026-10-06' }), '30 Sept–6 Oct');
  assert.equal(changeChip('errorRate', .0035, { direction: 'up' }), '↑ from 0.35%');
  assert.equal(changeChip('p95Ms', 200, { direction: 'down' }), '↓ from 200 ms');
  assert.equal(changeChip('costPerDay', 558, { direction: 'up', percent: 2 }), '+2%');
  assert.equal(changeChip('costPerDay', 0, { direction: 'flat', percent: null }), '—');
  assert.equal(changeChip('costPerDay', null, { direction: null, percent: null }), '—');
  assert.equal(changeChip('p95Ms', 100, { direction: 'flat' }, false), '—');
});
test('state: defaults, URL round trip, encoded search and exact service', () => {
  assert.deepEqual(readState(), DEFAULTS);
  const state = { q: 'ap-south & west', service: 'search', from: '2026-10-17', to: '2026-10-23', metric: 'p95Ms' };
  assert.deepEqual(readState(stateSearch(state)), state);
  assert.equal(stateSearch(DEFAULTS), '');
  assert.equal(readState('?service=%20SEARCH%20').service, 'search');
  assert.equal(readState('?sort=old&expanded=search').service, '');
});
test('state: invalid dates, reversed dates, service syntax and metrics fall back', () => {
  assert.deepEqual(readState('?from=2026-02-30&to=no&metric=invalid&service=%3Cscript%3E'), DEFAULTS);
  assert.deepEqual(readState('?from=2026-10-30&to=2026-10-01'), DEFAULTS);
  assert.equal(readState('?from=2024-02-29').from, '2024-02-29');
});
test('D45: coverage wording distinguishes the default missing row from auth-api 15–21 Oct p95', () => {
  assert.equal(coverageNote({ service: 'web-gateway', date: '2026-10-19', metric: null, observed: 6, expected: 7 }),
    'web-gateway has no data for 19 Oct, so its comparison uses 6 of 7 days.');
  assert.equal(coverageNote({ service: 'auth-api', date: '2026-10-15', metric: 'p95Ms', observed: 6, expected: 7 }),
    'auth-api has no p95 for 15 Oct, so its p95 comparison uses 6 of 7 days.');
  assert.equal(coverageNote({ service: 'search', date: '2026-10-09', metric: 'costPerDay', observed: 6, expected: 7 }),
    'search has no spend figure for 9 Oct, so its spend comparison uses 6 of 7 days.');
});
test('D45: default period uses dataset bounds, including short and cross-year datasets', () => {
  assert.deepEqual(selectedPeriod(DEFAULTS, { from: '2026-10-01', to: '2026-10-30' }),
    { from: '2026-10-24', to: '2026-10-30' });
  assert.deepEqual(selectedPeriod(DEFAULTS, { from: '2026-12-01', to: '2027-01-03' }),
    { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(selectedPeriod(DEFAULTS, { from: '2026-10-28', to: '2026-10-30' }),
    { from: '2026-10-28', to: '2026-10-30' });
});
test('D45: Reset publishes default dates immediately while the earlier response is still current', () => {
  const events = new EventTarget();
  const location = { pathname: '/', search: '?from=2026-10-15&to=2026-10-21', hash: '' };
  const history = { pushState(_state, _title, url) { location.search = new URL(url, 'http://test').search; } };
  const store = createState({ location, history, events });
  const lastResponse = { dataRange: { from: '2026-10-01', to: '2026-10-30' }, period: { from: '2026-10-15', to: '2026-10-21' } };
  let bandPeriod;
  store.subscribe((state) => { bandPeriod = selectedPeriod(state, lastResponse.dataRange); });
  store.set({ from: '', to: '' }, 'range');
  assert.deepEqual(bandPeriod, { from: '2026-10-24', to: '2026-10-30' });
  assert.deepEqual(lastResponse.period, { from: '2026-10-15', to: '2026-10-21' });
  assert.equal(location.search, '');
  store.destroy();
});
test('state: user changes push, popstate restores without pushing, snapshots cannot mutate the owner', () => {
  const events = new EventTarget();
  const location = { pathname: '/', search: '', hash: '' };
  const pushed = [];
  const history = { pushState(_state, _title, url) { pushed.push(url); location.search = new URL(url, 'http://test').search; } };
  const store = createState({ location, history, events });
  const sources = []; store.subscribe((_state, source) => sources.push(source));
  store.set({ metric: 'p95Ms' }); store.set({ metric: 'p95Ms' });
  assert.deepEqual(pushed, ['/?metric=p95Ms']);
  store.get().metric = 'costPerDay'; assert.equal(store.get().metric, 'p95Ms');
  location.search = '?q=search'; events.dispatchEvent(new Event('popstate'));
  assert.equal(pushed.length, 1); assert.equal(store.get().q, 'search');
  assert.equal(store.get().metric, 'errorRate'); assert.deepEqual(sources, ['user', 'popstate']);
  store.destroy();
});
test('chart: linear scales include headroom and padding; snap nearest whole day at bounds', () => {
  const scales = chartScales(508, 84, 30, 100);
  assert.equal(scales.right, 504); assert.equal(scales.bottom, 76); assert.equal(scales.top, 8);
  assert.ok(Math.abs(scales.max - 110) < 1e-10);
  assert.equal(scales.x(0), 4); assert.equal(scales.x(29), 504); assert.equal(scales.y(0), 76);
  assert.ok(Math.abs(scales.y(110) - 8) < 1e-10);
  assert.equal(scales.index(255), 15); assert.equal(scales.index(-100), 0); assert.equal(scales.index(1000), 29);
  assert.equal(chartScales(200, 84, 1, 0).x(0), 100);
});
test('chart: moving preserves length, resize keeps at least one day, drawing sorts/clamps', () => {
  assert.deepEqual(snapBand(23, 29, 30, 'move', -5), [18, 24]);
  assert.deepEqual(snapBand(23, 29, 30, 'move', 5), [23, 29]);
  assert.deepEqual(snapBand(2, 8, 30, 'move', -50), [0, 6]);
  assert.deepEqual(snapBand(23, 29, 30, 'start', 20), [29, 29]);
  assert.deepEqual(snapBand(23, 29, 30, 'end', -20), [23, 23]);
  assert.deepEqual(snapBand(20.2, 8.8, 30, 'draw'), [9, 20]);
  assert.deepEqual(snapBand(-10, 50, 30, 'draw'), [0, 29]);
});
test('chart: missing metric values break the path instead of interpolating', () => {
  const path = linePath([{ p95Ms: 1 }, { p95Ms: null }, { p95Ms: 3 }, { p95Ms: 2 }], 'p95Ms', chartScales(396, 200, 4, 3));
  assert.equal((path.match(/M/g) || []).length, 2);
  assert.equal((path.match(/L/g) || []).length, 1);
});
test('api: a slower older response never overwrites a newer response even if abort is ignored', async () => {
  const first = deferred(), second = deferred();
  const calls = [];
  const api = createApi((url, options) => { calls.push({ url, options }); return calls.length === 1 ? first.promise : second.promise; });
  const old = api.load({ q: 'search' });
  const latest = api.load({ service: 'reports', metric: 'p95Ms' });
  assert.equal(calls[0].options.signal.aborted, true);
  assert.equal(calls[1].url, '/api/view?service=reports');
  second.resolve(response({ name: 'new' })); assert.deepEqual(await latest, { name: 'new' });
  first.resolve(response({ name: 'old' })); assert.equal(await old, undefined);
});
test('api: stale errors and explicit invalidation are ignored, current server errors are shown', async () => {
  const pending = deferred(); const api = createApi(() => pending.promise);
  const request = api.load({}); api.invalidate(); pending.reject(new Error('stale')); assert.equal(await request, undefined);
  const errors = createApi(async () => response({ error: 'Invalid date.' }, false));
  await assert.rejects(errors.load({}), /Invalid date/);
  const canceled = createApi(async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });
  assert.equal(await canceled.load({}), undefined);
});

test('D54: all eight ring gaps leave 8px after round caps, hit sectors cover full slices, and bottom labels reverse', async () => {
  const { segmentPath, hitSectorPath, labelReversed } = await import('../public/js/ring.js');
  assert.deepEqual(Array.from({ length: 8 }, (_, index) => labelReversed(index, 8)), [false, false, true, true, true, true, false, false]);
  assert.match(segmentPath(0, 8), /A168,168 0 0 1 /);
  assert.match(segmentPath(3, 8, 200, true), /A200,200 0 0 0 /);
  assert.ok(!segmentPath(0, 8).includes('Z'));
  const endpoints = Array.from({ length: 8 }, (_, index) => {
    const path = segmentPath(index, 8);
    const start = path.match(/^M([^,]+),([^ ]+)/).slice(1).map(Number);
    const end = path.match(/ ([^, ]+),([^, ]+)$/).slice(1).map(Number);
    const angle = ([x, y]) => (Math.atan2(x - 210, 210 - y) + 2 * Math.PI) % (2 * Math.PI);
    const hitStart = hitSectorPath(index, 8).match(/^M([^,]+),([^ ]+)/).slice(1).map(Number);
    assert.ok(Math.abs(angle(hitStart) - index * Math.PI / 4) < 1e-10);
    return { start: angle(start), end: angle(end) };
  });
  endpoints.forEach((endpointsAtIndex, index) => {
    const gap = (endpoints[(index + 1) % 8].start - endpointsAtIndex.end + 2 * Math.PI) % (2 * Math.PI);
    assert.ok(Math.abs(gap * 168 - 20 - 8) < 1e-10);
  });
  assert.match(hitSectorPath(0, 8), /A200,200 0 0 1 .* L.* A131\.42857142857142,131\.42857142857142 0 0 0 .* Z$/);
});
