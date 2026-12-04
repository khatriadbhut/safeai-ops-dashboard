import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanRecords } from '../src/data/clean.js';
import { addDays } from '../src/data/dates.js';
import { dataRange, listServices, overview, selectRows, summarise, weekOverWeek } from '../src/data/metrics.js';

function history(makeValues = () => ({}), length = 14) {
  return Array.from({ length }, (_, index) => ({
    date: addDays('2024-01-01', index), service: 'alpha', region: 'r-one',
    requests: 1000, errors: 10, p95_ms: 100, cost_usd: 10,
    ...makeValues(index),
  }));
}

test('summaries use inclusive filters, fraction rates and request-weighted non-null latency', () => {
  const rows = history((index) => [
    { requests: 100, errors: 1, p95_ms: 100, cost_usd: 1.001 },
    { requests: 300, errors: 9, p95_ms: 200, cost_usd: 2.002 },
    { requests: 900, errors: 3, p95_ms: null, cost_usd: null },
    { service: 'beta', requests: 10, errors: 0, p95_ms: 50 },
  ][index], 4);
  const before = structuredClone(rows);
  const { costUsd, ...totals } = summarise(rows, { service: 'alpha', from: '2024-01-01', to: '2024-01-03' });
  assert.deepEqual(totals, {
    requests: 1300, errors: 13, errorRate: 0.01, p95Ms: 175,
  });
  assert.ok(Math.abs(costUsd - 3.003) < 1e-12);
  assert.notEqual(costUsd, 3);
  assert.equal(summarise(rows, { from: '2024-01-02', to: '2024-01-02' }).requests, 300);
  assert.deepEqual(listServices(rows), ['alpha', 'beta']);
  assert.deepEqual(dataRange([...rows].reverse()), { from: '2024-01-01', to: '2024-01-04' });
  assert.deepEqual(rows, before);
});

test('empty and unavailable summaries distinguish no values from zero', () => {
  assert.deepEqual(summarise([]), { requests: 0, errors: 0, errorRate: null, costUsd: 0, p95Ms: null });
  assert.deepEqual(summarise(history(() => ({ requests: 0, errors: 0, p95_ms: null, cost_usd: null }), 1)), {
    requests: 0, errors: 0, errorRate: null, costUsd: null, p95Ms: null,
  });
  assert.deepEqual(weekOverWeek([]), []);
  assert.deepEqual(dataRange([]), { from: null, to: null });
});

test('usage search is case-insensitive over service and region and intersects filters', () => {
  const rows = history((index) => index === 0 ? { region: 'EU-West-1' } : {}, 3);
  assert.equal(selectRows(rows, { q: ' EU-WEST ' }).length, 1);
  assert.equal(selectRows(rows, { q: 'ALP' }).length, 3);
  assert.equal(selectRows(rows, { q: 'missing' }).length, 0);
  assert.equal(selectRows(rows, { q: 'EU', from: '2024-01-02' }).length, 0);
  assert.equal(selectRows(rows, { service: 'beta' }).length, 0);
});

test('D5: a degrading service is worse, with plain-language reasons and onset', () => {
  const rows = history((index) => index < 7 ? {} : { errors: 30, p95_ms: 200 });
  const [trend] = weekOverWeek(rows);
  assert.equal(trend.status, 'worse');
  assert.equal(trend.asOf, '2024-01-14');
  assert.equal(trend.since, '2024-01-14');
  assert.equal(trend.reasons.length, 2);
  assert.match(trend.reasons[0], /Error rate rose/);
  assert.match(trend.reasons[1], /latency rose/);
  assert.deepEqual(trend.current.range, { from: '2024-01-08', to: '2024-01-14' });
  assert.deepEqual(trend.previous.range, { from: '2024-01-01', to: '2024-01-07' });
});

test('D5: a stable-but-slow service is steady', () => {
  const [trend] = weekOverWeek(history(() => ({ p95_ms: 1100 })));
  assert.equal(trend.status, 'steady');
  assert.equal(trend.since, null);
});

test('R6: full-week comparisons do not flag weekend traffic dips', () => {
  const rows = history((index) => {
    const weekend = index % 7 >= 5;
    return { requests: weekend ? 500 : 1000, errors: weekend ? 5 : 10, cost_usd: weekend ? 5 : 10 };
  }, 28);
  for (let day = 13; day < 28; day += 1) {
    assert.equal(weekOverWeek(rows, { asOf: addDays('2024-01-01', day) })[0].status, 'steady');
  }
});

test('D5: each indicator requires both its relative and absolute threshold', () => {
  const cases = [
    { name: 'error ratio only', baseline: { errors: 1 }, current: { errors: 2 }, status: 'steady' },
    { name: 'error absolute only', baseline: { errors: 100 }, current: { errors: 103 }, status: 'steady' },
    { name: 'error boundary', baseline: { errors: 4 }, current: { errors: 6 }, status: 'worse' },
    { name: 'latency ratio only', baseline: { p95_ms: 100 }, current: { p95_ms: 140 }, status: 'steady' },
    { name: 'latency absolute only', baseline: { p95_ms: 1000 }, current: { p95_ms: 1050 }, status: 'steady' },
    { name: 'latency boundary', baseline: { p95_ms: 200 }, current: { p95_ms: 260 }, status: 'worse' },
    { name: 'zero error baseline', baseline: { errors: 0 }, current: { errors: 2 }, status: 'worse' },
  ];
  for (const fixture of cases) {
    const [trend] = weekOverWeek(history((index) => index < 7 ? fixture.baseline : fixture.current));
    assert.equal(trend.status, fixture.status, fixture.name);
  }
});

test('D5: better reverses the same thresholds, while worse takes priority for mixed indicators', () => {
  const [better] = weekOverWeek(history((index) => index < 7 ? { errors: 30, p95_ms: 200 } : {}));
  assert.equal(better.status, 'better');
  assert.equal(better.since, null);
  assert.match(better.reasons[0], /fell/);
  const [mixed] = weekOverWeek(history((index) => index < 7 ? { errors: 30 } : { p95_ms: 200 }));
  assert.equal(mixed.status, 'worse');
});

test('missing dates explain insufficient coverage; null latency can still permit error detection', () => {
  const rows = history((index) => index < 7 ? {} : { errors: 30, p95_ms: 200 });
  const [incomplete] = weekOverWeek(rows.filter((_, index) => index !== 3));
  assert.equal(incomplete.status, 'steady');
  assert.equal(incomplete.previous.days, 6);
  assert.match(incomplete.reasons[0], /not two complete/);
  const [noLatency] = weekOverWeek(rows.map((entry) => ({ ...entry, p95_ms: null })));
  assert.equal(noLatency.status, 'worse');
  assert.equal(noLatency.reasons.length, 1);
});

test('since tracks a continuous run and resets when a comparison is no longer worse', () => {
  const rows = history((index) => ({ errors: index >= 15 ? 50 : 10 }), 21);
  const before = structuredClone(rows);
  assert.equal(weekOverWeek(rows)[0].since, '2024-01-16');
  assert.equal(weekOverWeek(rows, { asOf: '2024-01-15' })[0].status, 'steady');
  const twoRuns = history((index) => ({ errors: index >= 30 || (index >= 14 && index < 21) ? 50 : 10 }), 35);
  assert.equal(weekOverWeek(twoRuns, { asOf: '2024-02-02' })[0].status, 'steady');
  assert.equal(weekOverWeek(twoRuns)[0].since, '2024-02-03');
  assert.deepEqual(rows, before);
});

test('overview ranges affect totals while trends retain the latest dataset asOf', () => {
  const rows = history((index) => index >= 7 ? { errors: 30 } : {});
  const result = overview(rows, { from: '2024-01-01', to: '2024-01-01' });
  assert.equal(result.totals.requests, 1000);
  assert.equal(result.asOf, '2024-01-14');
  assert.equal(result.alerts[0].service, 'alpha');
  assert.equal(result.services[0].weekOverWeek.asOf, '2024-01-14');
});

test('real file: search is worse and no other service is worse', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { rows } = cleanRecords(raw);
  const trends = weekOverWeek(rows);
  assert.equal(trends.length, 8);
  assert.deepEqual(trends.filter((trend) => trend.status === 'worse').map((trend) => trend.service), ['search']);
  assert.equal(trends.find((trend) => trend.service === 'search').since, '2026-10-23');
  assert.equal(trends.find((trend) => trend.service === 'reports').status, 'steady');
  assert.equal(trends.find((trend) => trend.service === 'web-gateway').previous.days, 6);
  assert.ok(trends.every((trend) => trend.asOf === '2026-10-30'));
});
