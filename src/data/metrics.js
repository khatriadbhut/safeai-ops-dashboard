import { addDays } from './dates.js';

export const THRESHOLDS = Object.freeze({
  errorRate: Object.freeze({ ratio: 1.5, increase: 0.002 }),
  p95Ms: Object.freeze({ ratio: 1.3, increase: 50 }),
});

/** Return service names in alphabetical order. */
export function listServices(rows) {
  return [...new Set(rows.map((row) => row.service))].sort();
}

/** Return the dataset's calendar bounds, or null bounds for an empty dataset. */
export function dataRange(rows) {
  let from = null;
  let to = null;
  for (const row of rows) {
    if (from === null || row.date < from) from = row.date;
    if (to === null || row.date > to) to = row.date;
  }
  return { from, to };
}

/** Select inclusive dates, a service, and optional case-insensitive service/region text. */
export function selectRows(rows, { service, from, to, q = '' } = {}) {
  const query = q.trim().toLowerCase();
  return rows.filter((row) => {
    if (service && row.service !== service) return false;
    if (from && row.date < from) return false;
    if (to && row.date > to) return false;
    return row.service.toLowerCase().includes(query) || row.region.toLowerCase().includes(query);
  });
}

/** Sum selected rows; p95Ms is a request-weighted average of reported daily p95s. */
export function summarise(rows, options = {}) {
  const selected = selectRows(rows, options);
  let requests = 0;
  let errors = 0;
  let costUsd = 0;
  let costObservations = 0;
  let weightedLatency = 0;
  let latencyRequests = 0;
  for (const row of selected) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null) {
      costUsd += row.cost_usd;
      costObservations += 1;
    }
    if (row.p95_ms !== null) {
      weightedLatency += row.p95_ms * row.requests;
      latencyRequests += row.requests;
    }
  }
  return {
    requests,
    errors,
    errorRate: requests > 0 ? errors / requests : null,
    costUsd: selected.length > 0 && costObservations === 0 ? null : costUsd,
    p95Ms: latencyRequests > 0 ? weightedLatency / latencyRequests : null,
  };
}

/** Inclusive calendar days, including dates with no source row. */
export function datesInRange(from, to) {
  if (!from || !to) return [];
  const dates = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function costPerDay(rows) {
  const costs = rows.filter((row) => row.cost_usd !== null);
  return costs.length ? costs.reduce((sum, row) => sum + row.cost_usd, 0) / costs.length : null;
}

function windowSummary(rows, from, to) {
  const selected = selectRows(rows, { from, to });
  const observedDays = new Set(selected.map((row) => row.date)).size;
  return {
    range: { from, to },
    observedDays, days: observedDays,
    observations: observationCounts(selected),
    expectedDays: datesInRange(from, to).length,
    totals: summarise(selected),
    costPerDay: costPerDay(selected),
  };
}

function exceeds(current, previous, ratio, increase) {
  if (current === null || previous === null) return false;
  return current >= previous * ratio && current - previous >= increase - 1e-12;
}

export function crossedThresholds(current, previous) {
  return Object.fromEntries(Object.entries(THRESHOLDS).map(([metric, rule]) =>
    [metric, Boolean(current && previous && exceeds(current[metric], previous[metric], rule.ratio, rule.increase))]));
}

function changeReasons(current, previous, improving = false) {
  return Object.entries(THRESHOLDS)
    .filter(([metric, rule]) => improving
      ? previous[metric] !== null && current[metric] !== null &&
        previous[metric] >= current[metric] * rule.ratio && previous[metric] - current[metric] >= rule.increase - 1e-12
      : exceeds(current[metric], previous[metric], rule.ratio, rule.increase))
    .map(([metric]) => ({ metric, before: previous[metric], after: current[metric] }));
}

function classifyWindows(current, previous) {
  const insufficient = !previous || current.observedDays < 4 || previous.observedDays < 4;
  const worse = insufficient ? [] : changeReasons(current.totals, previous.totals);
  const better = insufficient ? [] : changeReasons(current.totals, previous.totals, true);
  return {
    status: insufficient ? 'insufficient' : worse.length ? 'worse' : better.length ? 'better' : 'steady',
    insufficient,
    reasons: worse.length ? worse : better,
    current, previous,
  };
}

function compareWindows(rows, asOf) {
  return classifyWindows(
    windowSummary(rows, addDays(asOf, -6), asOf),
    windowSummary(rows, addDays(asOf, -13), addDays(asOf, -7)),
  );
}

function median(values) {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Daily medians over the service's first fourteen calendar days, ignoring absent values. */
export function baseline(rows) {
  const first = dataRange(rows).from;
  const initial = first ? selectRows(rows, { to: addDays(first, 13) }) : [];
  return {
    errorRate: median(initial.map((row) => row.requests ? row.errors / row.requests : null)),
    p95Ms: median(initial.map((row) => row.p95_ms)),
    costUsd: median(initial.map((row) => row.cost_usd)),
  };
}

/** Compare available days; onset describes the current daily run against the initial median. */
export function weekOverWeek(rows, { asOf = dataRange(rows).to } = {}) {
  if (!asOf) return [];
  return listServices(rows).map((service) => {
    const history = selectRows(rows, { service });
    const comparison = compareWindows(history, asOf);
    const normal = baseline(history);
    const byDate = new Map(history.map((row) => [row.date, row]));
    let onset = null;
    if (comparison.status === 'worse') {
      for (let date = asOf; date >= dataRange(history).from; date = addDays(date, -1)) {
        const row = byDate.get(date);
        if (!row || !changeReasons({
          errorRate: row.requests ? row.errors / row.requests : null, p95Ms: row.p95_ms,
        }, normal).length) break;
        onset = date;
      }
    }
    return { service, asOf, ...comparison, onset };
  });
}

/** Full preceding windows only; display dates never alter the latest-week alert. */
export function periodWindows(bounds, { from, to } = {}) {
  const defaultFrom = addDays(bounds.to, -6);
  const period = { from: from || (defaultFrom < bounds.from ? bounds.from : defaultFrom), to: to || bounds.to };
  period.days = datesInRange(period.from, period.to).length;
  const previousFrom = addDays(period.from, -period.days);
  return { period, previous: previousFrom < bounds.from ? null : {
    from: previousFrom, to: addDays(period.from, -1), days: period.days,
  } };
}

function observationCounts(rows) {
  return {
    errorRate: rows.filter((row) => row.requests > 0).length,
    p95Ms: rows.filter((row) => row.p95_ms !== null && row.requests > 0).length,
    costPerDay: rows.filter((row) => row.cost_usd !== null).length,
  };
}

function missingObservations(history, period, service) {
  const byDate = new Map(history.map((row) => [row.date, row]));
  return datesInRange(period.from, period.to).flatMap((date) => {
    const row = byDate.get(date);
    return ['errorRate', 'p95Ms', 'costPerDay'].filter((metric) => !row ||
      (metric === 'errorRate' ? !row.requests : metric === 'p95Ms' ? row.p95_ms === null || !row.requests : row.cost_usd === null))
      .map((metric) => ({ service, date, metric, kind: row ? 'missing-value' : 'missing-day' }));
  });
}

function periodMetrics(history, period, service) {
  if (!period) return null;
  const selected = selectRows(history, period);
  const observedDays = new Set(selected.map((row) => row.date)).size;
  const observations = observationCounts(selected);
  const totals = summarise(selected);
  return {
    ...totals, costUsd: selected.length ? totals.costUsd : null,
    requestsPerDay: observedDays ? totals.requests / observedDays : null,
    costPerDay: costPerDay(selected), days: observedDays, observedDays, expectedDays: period.days,
    observations, missing: missingObservations(history, period, service),
    complete: Object.fromEntries(Object.entries(observations).map(([metric, count]) => [metric, count === period.days])),
  };
}

function dailyView(date, byDate, normal, issues, service) {
  const row = byDate.get(date);
  const values = { date, requests: row?.requests ?? null, errors: row?.errors ?? null,
    errorRate: row?.requests ? row.errors / row.requests : null,
    p95Ms: row?.p95_ms ?? null, costUsd: row?.cost_usd ?? null, costPerDay: row?.cost_usd ?? null };
  return { ...values, pastThreshold: crossedThresholds(values, normal),
    noteIds: issues.filter((issue) => issue.date === date &&
      (issue.service === service || issue.cell.service === service)).map((issue) => issue.id) };
}

export function serviceView(rows, issues, service, dates, windows, trend) {
  const history = selectRows(rows, { service });
  const normal = baseline(history);
  const byDate = new Map(history.map((row) => [row.date, row]));
  const comparison = classifyWindows(windowSummary(history, windows.period.from, windows.period.to),
    windows.previous ? windowSummary(history, windows.previous.from, windows.previous.to) : null);
  const period = periodMetrics(history, windows.period, service);
  const previous = periodMetrics(history, windows.previous, service);
  return {
    service, region: history[0].region, status: comparison.status,
    onset: comparison.status === 'worse' ? trend.onset : null, reasons: comparison.reasons,
    latestStatus: trend.status, latestOnset: trend.onset, latestReasons: trend.reasons,
    period, previous, crossed: crossedThresholds(period, previous), baseline: normal,
    observedDays: period.observedDays, expectedDays: period.expectedDays,
    days: dates.map((date) => dailyView(date, byDate, normal, issues, service)),
  };
}

function fleetPeriod(rows, services, period, key) {
  if (!period) return null;
  const metrics = services.map((service) => service[key]);
  const selected = selectRows(rows, period);
  const costs = metrics.map((metric) => metric.costPerDay);
  const observations = Object.fromEntries(['errorRate', 'p95Ms', 'costPerDay'].map((metric) =>
    [metric, metrics.reduce((sum, item) => sum + item.observations[metric], 0)]));
  const expectedDays = period.days * services.length;
  const totals = summarise(selected);
  return {
    ...totals, costUsd: services.length && !selected.length ? null : totals.costUsd,
    costPerDay: costs.some((cost) => cost === null) ? null : costs.reduce((sum, cost) => sum + cost, 0),
    observedDays: metrics.reduce((sum, item) => sum + item.observedDays, 0), expectedDays,
    observations, missing: metrics.flatMap((item) => item.missing),
    complete: Object.fromEntries(Object.entries(observations).map(([metric, count]) => [metric, count === expectedDays])),
  };
}

function metricCoverage(services, metric, previous) {
  const periods = services.map((service) => service.period);
  const comparisons = previous ? services.map((service) => service.previous) : [];
  const all = [...periods, ...comparisons];
  const limiting = all.reduce((minimum, item) => Math.min(minimum, item.observations[metric]), Infinity);
  const missing = all.flatMap((item) => item.missing.filter((missing) => missing.metric === metric));
  return {
    observedDays: all.length ? limiting : 0,
    expectedDays: periods[0]?.expectedDays || 0,
    complete: all.every((item) => item.complete[metric]),
    missing,
    gaps: missing.length,
    comparable: Boolean(previous) && services.length > 0 && all.every((item) => item.observations[metric] > 0),
  };
}

function comparisonNotes(services, previous) {
  if (!previous) return [];
  return services.flatMap((service) => [service.period, service.previous].flatMap((window) => {
    const notes = new Map();
    for (const entry of window.missing) {
      const metric = entry.kind === 'missing-day' ? null : entry.metric;
      notes.set(`${entry.date}:${metric}`, {
        service: service.service, date: entry.date, metric,
        observed: metric === null ? window.observedDays : window.observations[metric],
        expected: window.expectedDays,
      });
    }
    return [...notes.values()];
  }).sort((a, b) => a.date.localeCompare(b.date)));
}

export function fleetSummary(rows, services, windows) {
  const period = fleetPeriod(rows, services, windows.period, 'period');
  const previous = fleetPeriod(rows, services, windows.previous, 'previous');
  const comparisonCoverage = Object.fromEntries(['errorRate', 'p95Ms', 'costPerDay'].map((metric) =>
    [metric, metricCoverage(services, metric, windows.previous)]));
  const costComparisonServices = previous ? services.filter((service) =>
    service.period.costPerDay !== null && service.previous.costPerDay !== null).length : 0;
  return {
    ...period, period, previous, crossed: crossedThresholds(period, previous), comparisonCoverage,
    changes: Object.fromEntries(['errorRate', 'p95Ms', 'costPerDay'].map((metric) => [metric, {
      direction: !previous || period[metric] === null || previous[metric] === null ? null :
        period[metric] > previous[metric] ? 'up' : period[metric] < previous[metric] ? 'down' : 'flat',
      percent: !previous || period[metric] === null || !previous[metric] ? null : Math.round((period[metric] / previous[metric] - 1) * 100),
    }])),
    comparisonNotes: comparisonNotes(services, windows.previous),
    previousErrorRate: previous?.errorRate ?? null, previousP95Ms: previous?.p95Ms ?? null,
    previousCostUsd: previous?.costUsd ?? null, previousCostPerDay: previous?.costPerDay ?? null,
    servicesInView: services.length, needAction: services.filter((service) => service.status === 'worse').length,
    latestNeedAction: services.filter((service) => service.latestStatus === 'worse').length,
    assessedServices: services.filter((service) => service.status !== 'insufficient').length,
    insufficientServices: services.filter((service) => service.status === 'insufficient').length,
    costComparisonServices, costComparisonComplete: Boolean(previous) && costComparisonServices === services.length,
    coverage: services.map((service) => ({ service: service.service, days: service.period.observedDays, expectedDays: windows.period.days })),
  };
}

function latestHeadline(services) {
  const worse = services.filter((service) => service.latestStatus === 'worse');
  return { kind: !services.length ? 'nomatch' : worse.length ? 'worse' : 'steady',
    services: (worse.length ? worse : services).map((service) => service.service) };
}

/** Daily fleet aggregation and ranking geometry are data rules, supplied to the renderer. */
function analytics(scope, services, dates, rankingServices) {
  const metrics = ['errorRate', 'p95Ms', 'costPerDay'];
  const days = dates.map((date, index) => {
    const rows = scope.filter((row) => row.date === date);
    const totals = summarise(rows);
    return { date, errorRate: totals.errorRate, p95Ms: totals.p95Ms,
      costPerDay: services.length && rows.length === services.length && rows.every((row) => row.cost_usd !== null)
        ? totals.costUsd : null,
      pastThreshold: Object.fromEntries(metrics.map((metric) => [metric,
        services.some((service) => service.latestStatus === 'worse' && service.days[index].pastThreshold[metric])])),
    };
  });
  const ranking = Object.fromEntries(metrics.map((metric) => {
    const sorted = [...rankingServices].sort((a, b) => (b.period[metric] ?? -Infinity) - (a.period[metric] ?? -Infinity) || a.service.localeCompare(b.service));
    const maximum = Math.max(0, ...sorted.map((entry) => entry.period[metric] ?? 0));
    return [metric, sorted.map((entry) => ({ service: entry.service, metric, value: entry.period[metric],
      proportion: maximum ? (entry.period[metric] ?? 0) / maximum : 0, needsAction: entry.latestStatus === 'worse' }))];
  }));
  return { days, ranking };
}

/** One response provides scoped metrics and all ring segments, without browser data rules. */
export function view(rows, issues, { q = '', service, from, to } = {}) {
  const bounds = dataRange(rows);
  const windows = periodWindows(bounds, { from, to });
  const dates = datesInRange(bounds.from, bounds.to);
  const trends = weekOverWeek(rows, { asOf: bounds.to });
  const ringServices = listServices(rows).map((name) => serviceView(rows, issues, name, dates, windows,
    trends.find((trend) => trend.service === name)));
  const inView = listServices(selectRows(rows, { q, service }));
  const services = ringServices.filter((entry) => inView.includes(entry.service));
  const scope = selectRows(rows, { q, service });
  // An exact selected name in Find represents selection; other text still scopes comparison.
  const rankingNames = listServices(selectRows(rows, { ...windows.period, q: q.trim().toLowerCase() === service ? '' : q }));
  const rankingServices = ringServices.filter((entry) => rankingNames.includes(entry.service));
  return {
    asOf: bounds.to, dataRange: bounds, ...windows,
    alerts: trends.filter((trend) => trend.status === 'worse').map(({ service, onset, reasons }) => ({ service, onset, reasons })),
    headline: latestHeadline(services),
    order: [...ringServices].sort((a, b) => Number(b.latestStatus === 'worse') - Number(a.latestStatus === 'worse') ||
      a.service.localeCompare(b.service)).map((entry) => entry.service),
    inView, ringServices, services, summary: fleetSummary(scope, services, windows), issues,
    ...analytics(scope, services, dates, rankingServices),
  };
}
