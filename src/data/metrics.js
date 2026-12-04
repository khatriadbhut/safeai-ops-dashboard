import { addDays } from './dates.js';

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
  let costDays = 0;
  let weightedLatency = 0;
  let latencyRequests = 0;
  for (const row of selected) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null) {
      costUsd += row.cost_usd;
      costDays += 1;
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
    costUsd: selected.length > 0 && costDays === 0 ? null : costUsd,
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
  return {
    range: { from, to },
    days: new Set(selected.map((row) => row.date)).size,
    expectedDays: datesInRange(from, to).length,
    totals: summarise(selected),
    costPerDay: costPerDay(selected),
  };
}

function exceeds(current, previous, ratio, increase) {
  if (current === null || previous === null) return false;
  return current >= previous * ratio && current - previous >= increase - 1e-12;
}

function changeReasons(current, previous, improving = false) {
  return [['errorRate', 1.5, 0.002], ['p95Ms', 1.3, 50]]
    .filter(([metric, ratio, increase]) => exceeds(
      improving ? previous[metric] : current[metric],
      improving ? current[metric] : previous[metric], ratio, increase))
    .map(([metric]) => ({ metric, before: previous[metric], after: current[metric] }));
}

function classifyWindows(current, previous) {
  const insufficient = !previous || current.days < 4 || previous.days < 4;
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

/** Assemble range summaries and latest-date trends for the overview API. */
export function overview(rows, { service, from, to, q } = {}) {
  const bounds = dataRange(rows);
  const range = { from: from || bounds.from, to: to || bounds.to };
  const scope = selectRows(rows, { service, q });
  const trends = weekOverWeek(scope, { asOf: bounds.to });
  const services = listServices(scope).map((name) => ({
    service: name,
    ...summarise(scope, { service: name, ...range }),
    weekOverWeek: trends.find((trend) => trend.service === name),
  }));
  return {
    asOf: bounds.to, range, totals: summarise(scope, range), services,
    alerts: trends.filter((trend) => trend.status === 'worse'),
  };
}

function periodMetrics(history, period) {
  if (!period) return null;
  const selected = selectRows(history, period);
  const { errorRate, p95Ms, costUsd } = summarise(selected);
  return { errorRate, p95Ms, costUsd: selected.length ? costUsd : null, costPerDay: costPerDay(selected), days: selected.length };
}

/** The page's single source: global alerts and issues, scoped period summaries and full histories. */
export function view(rows, issues, { q = '', service: selectedService, from, to } = {}) {
  const bounds = dataRange(rows);
  const period = { from: from || (addDays(bounds.to, -6) < bounds.from ? bounds.from : addDays(bounds.to, -6)), to: to || bounds.to };
  period.days = datesInRange(period.from, period.to).length;
  const previousFrom = addDays(period.from, -period.days);
  const previous = previousFrom < bounds.from ? null : {
    from: previousFrom, to: addDays(period.from, -1), days: period.days,
  };
  const trends = weekOverWeek(rows, { asOf: bounds.to });
  const scope = selectRows(rows, { q, service: selectedService });
  const dates = datesInRange(bounds.from, bounds.to);
  const services = listServices(scope).map((service) => {
    const history = selectRows(scope, { service });
    const trend = trends.find((entry) => entry.service === service);
    const comparison = classifyWindows(windowSummary(history, period.from, period.to),
      previous ? windowSummary(history, previous.from, previous.to) : null);
    const byDate = new Map(history.map((row) => [row.date, row]));
    return {
      service, region: history[0].region, status: comparison.status,
      onset: comparison.status === 'worse' ? trend.onset : null, reasons: comparison.reasons,
      period: periodMetrics(history, period), previous: periodMetrics(history, previous), baseline: baseline(history),
      days: dates.map((date) => {
        const row = byDate.get(date);
        return {
          date, requests: row?.requests ?? null, errors: row?.errors ?? null,
          errorRate: row?.requests ? row.errors / row.requests : null,
          p95Ms: row?.p95_ms ?? null, costUsd: row?.cost_usd ?? null,
        };
      }),
    };
  });
  const currentRows = selectRows(scope, period);
  const previousRows = previous ? selectRows(scope, previous) : [];
  // An unreported service is unknown, never zero. Both sides must cover the same services.
  function fleetDailyCost(selected) {
    const averages = listServices(scope).map((service) => costPerDay(selectRows(selected, { service })));
    if (!averages.length) return 0;
    return averages.some((value) => value === null) ? null : averages.reduce((sum, value) => sum + value, 0);
  }
  const costComparisonServices = previous ? services.filter((service) =>
    service.period.costPerDay !== null && service.previous.costPerDay !== null).length : 0;
  return {
    asOf: bounds.to, dataRange: bounds, period, previous,
    alerts: trends.filter((trend) => trend.status === 'worse')
      .map(({ service, onset, reasons }) => ({ service, onset, reasons })),
    summary: {
      servicesInView: services.length, needAction: services.filter((service) => service.status === 'worse').length,
      assessedServices: services.filter((service) => service.status !== 'insufficient').length,
      insufficientServices: services.filter((service) => service.status === 'insufficient').length,
      errorRate: summarise(currentRows).errorRate,
      previousErrorRate: previous ? summarise(previousRows).errorRate : null,
      costUsd: services.length && !currentRows.length ? null : summarise(currentRows).costUsd,
      previousCostUsd: previous ? (services.length && !previousRows.length ? null : summarise(previousRows).costUsd) : null,
      costPerDay: fleetDailyCost(currentRows),
      previousCostPerDay: previous ? fleetDailyCost(previousRows) : null,
      costComparisonServices,
      costComparisonComplete: Boolean(previous) && costComparisonServices === services.length,
      coverage: services.map((service) => ({ service: service.service, days: service.period.days, expectedDays: period.days })),
    },
    services, issues,
  };
}
