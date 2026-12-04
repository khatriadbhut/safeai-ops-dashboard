import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanRecords } from '../src/data/clean.js';
import { addDays } from '../src/data/dates.js';
import { dataRange, listServices, selectRows, summarise, weekOverWeek, baseline, view } from '../src/data/metrics.js';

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

test('D53: requests/day uses observed days in each service window; gaps, zero and no comparison stay distinct', () => {
  const rows = history((index) => ({ requests: index < 7 ? 100 : index === 7 ? 0 : 300, errors: 0 }))
    .filter((row) => row.date !== '2024-01-09');
  const service = view(rows, []).ringServices[0];
  assert.equal(service.period.requestsPerDay, 250);
  assert.equal(service.previous.requestsPerDay, 100);
  const gap = view(rows, [], { from: '2024-01-09', to: '2024-01-09' }).services[0];
  assert.equal(gap.period.requestsPerDay, null);
  assert.equal(gap.previous.requestsPerDay, 0);
  const first = view(rows, [], { from: '2024-01-01', to: '2024-01-01' }).services[0];
  assert.equal(first.period.requestsPerDay, 100);
  assert.equal(first.previous, null);
});

test('comparison gaps count missing service-days across both windows and only services in view', () => {
  const rows = ['alpha', 'beta'].flatMap((service) => history(() => ({ service }), 28))
    .filter((row) => !((row.service === 'alpha' && ['2024-01-17', '2024-01-23'].includes(row.date)) ||
      (row.service === 'beta' && ['2024-01-03', '2024-01-24'].includes(row.date))));
  const fleet = view(rows, []).summary.comparisonCoverage;
  const selected = view(rows, [], { service: 'alpha' }).summary.comparisonCoverage;
  for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
    assert.equal(fleet[metric].gaps, 3);
    assert.equal(selected[metric].gaps, 2);
    assert.equal(selected[metric].observedDays, 6);
    assert.equal(selected[metric].expectedDays, 7);
  }
  assert.deepEqual(view(rows, []).summary.comparisonNotes, [
    { service: 'alpha', date: '2024-01-17', metric: null, observed: 6, expected: 7 },
    { service: 'alpha', date: '2024-01-23', metric: null, observed: 6, expected: 7 },
    { service: 'beta', date: '2024-01-24', metric: null, observed: 6, expected: 7 },
  ]);
  assert.deepEqual(view(rows, [], { service: 'alpha' }).summary.comparisonNotes, [
    { service: 'alpha', date: '2024-01-17', metric: null, observed: 6, expected: 7 },
    { service: 'alpha', date: '2024-01-23', metric: null, observed: 6, expected: 7 },
  ]);
  assert.deepEqual(view(rows, [], { q: 'absent' }).summary.comparisonNotes, []);
  assert.deepEqual(view(rows, [], { from: '2024-01-01', to: '2024-01-07' }).summary.comparisonNotes, []);
  assert.deepEqual(view(history(() => ({}), 28), []).summary.comparisonNotes, []);
});

test('usage search is case-insensitive over service and region and intersects filters', () => {
  const rows = history((index) => index === 0 ? { region: 'EU-West-1' } : {}, 3);
  assert.equal(selectRows(rows, { q: ' EU-WEST ' }).length, 1);
  assert.equal(selectRows(rows, { q: 'ALP' }).length, 3);
  assert.equal(selectRows(rows, { q: 'missing' }).length, 0);
  assert.equal(selectRows(rows, { q: 'EU', from: '2024-01-02' }).length, 0);
  assert.equal(selectRows(rows, { service: 'beta' }).length, 0);
});

test('D5: a degrading service is worse, with structured reasons and onset', () => {
  const rows = history((index) => index < 7 ? {} : { errors: 30, p95_ms: 200 });
  const [trend] = weekOverWeek(rows);
  assert.equal(trend.status, 'worse');
  assert.equal(trend.asOf, '2024-01-14');
  assert.equal(trend.onset, '2024-01-08');
  assert.equal('since' in trend, false);
  assert.equal(trend.reasons.length, 2);
  assert.deepEqual(trend.reasons, [{ metric: 'errorRate', before: .01, after: .03 }, { metric: 'p95Ms', before: 100, after: 200 }]);
  assert.deepEqual(trend.current.range, { from: '2024-01-08', to: '2024-01-14' });
  assert.deepEqual(trend.previous.range, { from: '2024-01-01', to: '2024-01-07' });
});

test('D5: a stable-but-slow service is steady', () => {
  const [trend] = weekOverWeek(history(() => ({ p95_ms: 1100 })));
  assert.equal(trend.status, 'steady');
  assert.equal(trend.onset, null);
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
  assert.equal(better.onset, null);
  assert.deepEqual(better.reasons[0], { metric: 'errorRate', before: .03, after: .01 });
  const [mixed] = weekOverWeek(history((index) => index < 7 ? { errors: 30 } : { p95_ms: 200 }));
  assert.equal(mixed.status, 'worse');
});

test('D22: missing dates retain comparisons and report coverage; null latency can still permit error detection', () => {
  const rows = history((index) => index < 7 ? {} : { errors: 30, p95_ms: 200 });
  const [incomplete] = weekOverWeek(rows.filter((_, index) => index !== 3));
  assert.equal(incomplete.status, 'worse');
  assert.equal(incomplete.insufficient, false);
  assert.equal(incomplete.previous.days, 6);
  assert.equal(incomplete.previous.expectedDays, 7);
  assert.equal(incomplete.current.expectedDays, 7);
  const [noLatency] = weekOverWeek(rows.map((entry) => ({ ...entry, p95_ms: null })));
  assert.equal(noLatency.status, 'worse');
  assert.equal(noLatency.reasons.length, 1);
});

test('D23: onset tracks the daily unbroken run independently of the rolling detector', () => {
  const rows = history((index) => ({ errors: index >= 15 ? 50 : 10 }), 21);
  const before = structuredClone(rows);
  assert.equal(weekOverWeek(rows)[0].onset, '2024-01-16');
  assert.equal(weekOverWeek(rows, { asOf: '2024-01-15' })[0].status, 'steady');
  const twoRuns = history((index) => ({ errors: index >= 30 || (index >= 14 && index < 21) ? 50 : 10 }), 35);
  assert.equal(weekOverWeek(twoRuns, { asOf: '2024-02-02' })[0].status, 'steady');
  assert.equal(weekOverWeek(twoRuns)[0].onset, '2024-01-31');
  assert.deepEqual(rows, before);
});

test('view ranges affect totals while the headline retains the latest dataset date', () => {
  const rows = history((index) => index >= 7 ? { errors: 30 } : {});
  const result = view(rows, [], { from: '2024-01-01', to: '2024-01-01' });
  assert.equal(result.summary.requests, 1000);
  assert.equal(result.asOf, '2024-01-14');
  assert.equal(result.headline.kind, 'worse');
  assert.deepEqual(result.headline.services, ['alpha']);
});

test('real file: search is worse and no other service is worse', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { rows } = cleanRecords(raw);
  const trends = weekOverWeek(rows);
  assert.equal(trends.length, 8);
  assert.deepEqual(trends.filter((trend) => trend.status === 'worse').map((trend) => trend.service), ['search']);
  assert.equal(trends.find((trend) => trend.service === 'search').onset, '2026-10-21');
  assert.equal(trends.find((trend) => trend.service === 'reports').status, 'steady');
  assert.equal(trends.find((trend) => trend.service === 'web-gateway').previous.days, 6);
  assert.ok(trends.every((trend) => trend.asOf === '2026-10-30'));
});


test('D22: four available days suffice; three in either window are insufficient', () => {
  const rows = history((i) => i < 7 ? {} : { errors: 40, p95_ms: 240 });
  for (const window of ['current', 'previous']) {
    const sparse = rows.filter((_, i) => window === 'current' ? i < 11 : i >= 3);
    assert.equal(weekOverWeek(sparse, { asOf: '2024-01-14' })[0].status, 'worse');
    const fewer = sparse.filter((row) => row.date !== (window === 'current' ? '2024-01-11' : '2024-01-04'));
    const [trend] = weekOverWeek(fewer, { asOf: '2024-01-14' });
    assert.equal(trend.insufficient, true);
    assert.equal(trend.status, 'insufficient');
    assert.deepEqual(trend.reasons, []);
    assert.equal(trend[window].days, 3);
    assert.equal(trend[window].expectedDays, 7);
  }
});

test('D22: rates and p95 use available data, costs compare as daily averages', () => {
  const rows = history((i) => ({ requests: i === 13 ? 3000 : 1000, errors: i === 13 ? 90 : 10,
    p95_ms: i === 13 ? 300 : 100 })).filter((_, i) => i !== 8);
  const [trend] = weekOverWeek(rows);
  assert.equal(trend.current.days, 6);
  assert.equal(trend.current.totals.errorRate, 140 / 8000);
  assert.equal(trend.current.totals.p95Ms, 175);
  assert.equal(trend.current.totals.costUsd, 60);
  assert.equal(trend.previous.totals.costUsd, 70);
  assert.equal(trend.current.costPerDay, trend.previous.costPerDay);
});

test('D23: onset requires ratio AND absolute threshold and resets at gaps or a normal day', () => {
  for (const metric of ['errors', 'p95_ms']) {
    const initial = metric === 'errors' ? { errors: 0, p95_ms: 100 } : { errors: 0, p95_ms: 100 };
    const ratioOnly = metric === 'errors' ? { errors: 1 } : { p95_ms: 140 };
    const abnormal = metric === 'errors' ? { errors: 4 } : { p95_ms: 240 };
    const rows = history((i) => ({ ...initial, ...(i >= 21 ? abnormal : i >= 14 ? ratioOnly : {}) }), 28);
    assert.equal(weekOverWeek(rows)[0].onset, '2024-01-22');
    const gap = rows.filter((_, i) => i !== 24);
    assert.equal(weekOverWeek(gap)[0].onset, '2024-01-26');
    const normal = rows.map((row, i) => i === 24 ? { ...row, ...initial } : row);
    assert.equal(weekOverWeek(normal)[0].onset, '2024-01-26');
    assert.equal(weekOverWeek(rows.filter((_, i) => i !== 27), { asOf: '2024-01-28' })[0].onset, null);
  }
});

test('D15: baseline is a median of daily metrics in the first fourteen calendar days', () => {
  const rows = history((i) => ({ errors: i < 7 ? 0 : 20, p95_ms: i === 0 ? null : 100 + i, cost_usd: i === 1 ? null : 10 }), 30);
  assert.deepEqual(baseline(rows), { errorRate: .01, p95Ms: 107, costUsd: 10 });
  assert.deepEqual(baseline([]), { errorRate: null, p95Ms: null, costUsd: null });
});

test('D25: scoped totals, previous windows, full null-filled histories and immutable global alerts', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { rows, issues } = cleanRecords(raw);
  const before = structuredClone(rows);
  const all = view(rows, issues);
  assert.deepEqual(all.period, { from: '2026-10-24', to: '2026-10-30', days: 7 });
  assert.deepEqual(all.previous, { from: '2026-10-17', to: '2026-10-23', days: 7 });
  assert.equal(all.summary.needAction, 1);
  const filtered = view(rows, issues, { q: 'WEB-GATE', from: '2026-10-17', to: '2026-10-23' });
  assert.equal(filtered.summary.servicesInView, 1);
  assert.equal(filtered.summary.needAction, 0);
  assert.deepEqual(filtered.alerts, all.alerts);
  assert.equal(filtered.alerts[0].onset, '2026-10-21');
  assert.equal(filtered.services[0].days.length, 30);
  assert.deepEqual(filtered.services[0].days[18], { date: '2026-10-19', requests: null, errors: null,
    errorRate: null, p95Ms: null, costUsd: null, costPerDay: null,
    pastThreshold: { errorRate: false, p95Ms: false }, noteIds: ['issue-5', 'issue-6'] });
  assert.deepEqual(filtered.summary.coverage, [{ service: 'web-gateway', days: 6, expectedDays: 7 }]);
  assert.equal(filtered.summary.costPerDay, filtered.summary.costUsd / 6);
  assert.equal(filtered.services[0].period.costPerDay, filtered.summary.costPerDay);
  assert.equal(filtered.issues.length, 6);
  const early = view(rows, issues, { from: '2026-10-01', to: '2026-10-07' });
  assert.equal(early.previous, null);
  assert.equal(early.summary.needAction, 0);
  assert.ok(early.services.every((service) => service.status === 'insufficient'));
  assert.deepEqual(early.alerts, all.alerts);
  assert.equal(early.summary.previousErrorRate, null);
  assert.equal(early.summary.previousCostPerDay, null);
  assert.ok(early.services.every((service) => service.previous === null));
  const none = view(rows, issues, { q: 'absent' });
  assert.equal(none.summary.servicesInView, 0);
  assert.equal(none.summary.errorRate, null);
  assert.equal(none.summary.costUsd, 0);
  assert.equal(none.summary.costPerDay, 0);
  assert.deepEqual(none.alerts, all.alerts);
  assert.deepEqual(rows, before);
});

test('D25: fleet daily cost sums per-service averages and excludes null costs from denominators', () => {
  const alpha = history((i) => ({ cost_usd: i === 20 ? null : 10 }), 28).filter((_, i) => i !== 18);
  const beta = history(() => ({ service: 'beta', cost_usd: 20 }), 28);
  const result = view([...alpha, ...beta], [], { from: '2024-01-15', to: '2024-01-21' });
  assert.equal(result.summary.costUsd, 190);
  assert.equal(result.summary.costPerDay, 30);
  assert.equal(result.summary.previousCostPerDay, 30);
});


test('D25: action counts and service status follow the selected period; latest alerts stay anchored', () => {
  const rows = history((i) => ({ errors: i >= 21 ? 50 : 10 }), 28);
  const latest = view(rows, []);
  const earlier = view(rows, [], { from: '2024-01-15', to: '2024-01-21' });
  assert.equal(latest.summary.needAction, 1);
  assert.equal(latest.services[0].status, 'worse');
  assert.equal(earlier.summary.needAction, 0);
  assert.equal(earlier.services[0].status, 'steady');
  assert.equal(earlier.services[0].onset, null);
  assert.deepEqual(earlier.alerts, latest.alerts);
});

test('short selections expose insufficient assessment instead of a steady fleet', () => {
  const rows = history(() => ({}), 28);
  for (const length of [1, 2, 3]) {
    const result = view(rows, [], { from: addDays('2024-01-28', 1 - length), to: '2024-01-28' });
    assert.equal(result.services[0].status, 'insufficient');
    assert.equal(result.summary.assessedServices, 0);
    assert.equal(result.summary.insufficientServices, 1);
  }
  const enough = view(rows, [], { from: '2024-01-25', to: '2024-01-28' });
  assert.equal(enough.summary.assessedServices, 1);
  assert.equal(enough.summary.insufficientServices, 0);
  assert.equal(enough.services[0].status, 'steady');
});

test('unavailable service costs never turn into zero or apparent fleet savings', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { rows, issues } = cleanRecords(raw);
  const unknownCost = view(rows, issues, { from: '2026-10-09', to: '2026-10-09' });
  assert.equal(unknownCost.summary.costComparisonServices, 7);
  assert.equal(unknownCost.summary.costComparisonComplete, false);
  assert.equal(unknownCost.summary.costPerDay, null);
  assert.ok(unknownCost.summary.previousCostPerDay > 0);
  const missingDay = view(rows, issues, { q: 'web-gateway', from: '2026-10-19', to: '2026-10-19' });
  assert.equal(missingDay.services[0].period.costUsd, null);
  assert.equal(missingDay.summary.costUsd, null);
  assert.equal(missingDay.summary.costPerDay, null);
  assert.equal(missingDay.summary.costComparisonComplete, false);
  const previousMissing = view(rows, issues, { from: '2026-10-10', to: '2026-10-10' });
  assert.equal(previousMissing.summary.previousCostPerDay, null);
  assert.equal(previousMissing.summary.costComparisonComplete, false);
  const validZero = view(history(() => ({ cost_usd: 0 }), 28), []);
  assert.equal(validZero.summary.costPerDay, 0);
  assert.equal(validZero.summary.costComparisonComplete, true);
});

test('v4: scoped daily series use weighted rates/p95 and preserve missing spend as a gap', () => {
  const rows = ['alpha', 'beta'].flatMap((service) => history((index) => ({
    service, requests: service === 'alpha' ? 1000 : 3000,
    errors: service === 'alpha' ? 10 : 60, p95_ms: service === 'alpha' ? 100 : 300,
    cost_usd: service === 'beta' && index === 2 ? null : service === 'alpha' ? 10 : 20,
  }), 28)).filter((row) => !(row.service === 'beta' && row.date === '2024-01-05'));
  const fleet = view(rows, []);
  assert.equal(fleet.days.length, 28);
  assert.equal(fleet.days[0].errorRate, 70 / 4000);
  assert.equal(fleet.days[0].p95Ms, 250);
  assert.equal(fleet.days[0].costPerDay, 30);
  assert.equal(fleet.days[2].costPerDay, null);
  assert.equal(fleet.days[4].costPerDay, null);
  const selected = view(rows, [], { service: 'beta' });
  assert.equal(selected.days[0].p95Ms, 300);
  assert.equal(selected.days[4].errorRate, null);
  assert.equal(selected.days[4].p95Ms, null);
  assert.equal(selected.days[4].costPerDay, null);
  const none = view(rows, [], { q: 'no-match' });
  assert.ok(none.days.every((day) => day.errorRate === null && day.p95Ms === null && day.costPerDay === null));
});

test('v4: rankings sort each selected-period metric independently with server bar proportions', () => {
  const rows = ['alpha', 'beta', 'gamma'].flatMap((service) => history(() => ({
    service, errors: service === 'alpha' ? 30 : service === 'beta' ? 20 : 10,
    p95_ms: service === 'beta' ? 300 : service === 'gamma' ? 200 : 100,
    cost_usd: service === 'gamma' ? 30 : service === 'alpha' ? 20 : 10,
  }), 28));
  const data = view(rows, []);
  assert.deepEqual(data.ranking.errorRate.map((row) => row.service), ['alpha', 'beta', 'gamma']);
  assert.deepEqual(data.ranking.p95Ms.map((row) => row.service), ['beta', 'gamma', 'alpha']);
  assert.deepEqual(data.ranking.costPerDay.map((row) => row.service), ['gamma', 'alpha', 'beta']);
  for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
    assert.equal(data.ranking[metric][0].proportion, 1);
    assert.ok(Math.abs(data.ranking[metric][2].proportion - 1 / 3) < 1e-12);
    assert.ok(data.ranking[metric].every((entry) => entry.metric === metric && !entry.needsAction));
  }
  assert.deepEqual(view(rows, [], { service: 'beta' }).ranking, data.ranking);
  assert.deepEqual(view(rows, [], { q: 'beta', service: 'beta' }).ranking, data.ranking);
  assert.deepEqual(view(rows, [], { q: 'a', service: 'beta' }).ranking, data.ranking);
  assert.deepEqual(view(rows, [], { q: 'alph', service: 'beta' }).ranking.errorRate.map((row) => row.service), ['alpha']);
  assert.deepEqual(view(rows, [], { q: 'none' }).ranking.errorRate, []);
});

test('v4: fleet red daily flags come only from latest services needing action', () => {
  const rows = ['alpha', 'beta'].flatMap((service) => history((index) => ({
    service, errors: service === 'alpha' && index >= 20 ? 40 : 10,
    p95_ms: service === 'alpha' && index >= 20 ? 300 : 100,
  }), 30));
  const data = view(rows, []);
  assert.equal(data.days[0].pastThreshold.errorRate, false);
  assert.equal(data.days[29].pastThreshold.errorRate, true);
  assert.equal(data.days[29].pastThreshold.p95Ms, true);
  assert.equal(data.days[29].pastThreshold.costPerDay, false);
  assert.equal(view(rows, [], { service: 'beta' }).days[29].pastThreshold.errorRate, false);
});
