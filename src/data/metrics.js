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

function windowSummary(rows, from, to) {
  const selected = selectRows(rows, { from, to });
  return {
    range: { from, to },
    days: new Set(selected.map((row) => row.date)).size,
    totals: summarise(selected),
  };
}

function exceeds(current, previous, ratio, increase) {
  if (current === null || previous === null) return false;
  return current >= previous * ratio && current >= previous + increase;
}

function changeReasons(current, previous, improving = false) {
  const reasons = [];
  const direction = improving ? 'fell' : 'rose';
  if (exceeds(current.errorRate, previous.errorRate, 1.5, 0.002)) {
    reasons.push(`Error rate ${direction} enough to cross both the 1.5× and 0.2 percentage point thresholds.`);
  }
  if (exceeds(current.p95Ms, previous.p95Ms, 1.3, 50)) {
    reasons.push(`Request-weighted daily p95 latency ${direction} enough to cross both the 1.3× and 50 ms thresholds.`);
  }
  return reasons;
}

function compareWindows(rows, asOf) {
  const current = windowSummary(rows, addDays(asOf, -6), asOf);
  const previous = windowSummary(rows, addDays(asOf, -13), addDays(asOf, -7));
  if (current.days !== 7 || previous.days !== 7) {
    return {
      status: 'steady',
      reasons: ['There are not two complete seven-day windows to compare. Missing days were left out, not estimated.'],
      current,
      previous,
    };
  }
  const worse = changeReasons(current.totals, previous.totals);
  if (worse.length > 0) return { status: 'worse', reasons: worse, current, previous };
  const better = changeReasons(previous.totals, current.totals, true);
  if (better.length > 0) return { status: 'better', reasons: better, current, previous };
  return {
    status: 'steady',
    reasons: ['Neither error rate nor request-weighted daily p95 changed enough to cross both thresholds.'],
    current,
    previous,
  };
}

/** Compare full seven-day windows per service; since starts the consecutive run of worse comparisons. */
export function weekOverWeek(rows, { asOf = dataRange(rows).to } = {}) {
  if (!asOf) return [];
  return listServices(rows).map((service) => {
    const history = selectRows(rows, { service });
    const comparison = compareWindows(history, asOf);
    let since = null;
    if (comparison.status === 'worse') {
      since = asOf;
      const earliestComparison = addDays(dataRange(history).from, 13);
      for (let date = addDays(asOf, -1); date >= earliestComparison; date = addDays(date, -1)) {
        if (compareWindows(history, date).status !== 'worse') break;
        since = date;
      }
    }
    return { service, asOf, ...comparison, since };
  });
}

/** Assemble range summaries and latest-date trends for the overview API. */
export function overview(rows, { service, from, to } = {}) {
  const bounds = dataRange(rows);
  const range = { from: from || bounds.from, to: to || bounds.to };
  const scope = selectRows(rows, { service });
  const trends = weekOverWeek(scope, { asOf: bounds.to });
  const services = listServices(scope).map((name) => ({
    service: name,
    ...summarise(scope, { service: name, ...range }),
    weekOverWeek: trends.find((trend) => trend.service === name),
  }));
  return {
    asOf: bounds.to,
    range,
    totals: summarise(scope, range),
    services,
    alerts: trends.filter((trend) => trend.status === 'worse'),
  };
}
