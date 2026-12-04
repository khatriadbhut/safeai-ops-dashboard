import { addDays, isIsoDate } from './dates.js';

const FIELDS = ['date', 'service', 'region', 'requests', 'errors', 'p95_ms', 'cost_usd'];
const PROFILE_FIELDS = ['requests', 'p95_ms', 'cost_usd'];

function validNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function median(values) {
  const sorted = values.filter(validNumber).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function closestService(record, rows) {
  const services = [...new Set(rows.map((row) => row.service))].sort();
  let closest = null;
  let bestDistance = Infinity;
  for (const service of services) {
    const history = rows.filter((row) => row.service === service);
    if (service === record.service || history.some((row) => row.date === record.date)) {
      continue;
    }
    const distances = [];
    for (const field of PROFILE_FIELDS) {
      const baseline = median(history.map((row) => row[field]));
      if (baseline === null || !validNumber(record[field])) continue;
      // Relative distances give requests, milliseconds and dollars equal influence.
      const scale = Math.max(Math.abs(baseline), Math.abs(record[field]), 1);
      distances.push(((record[field] - baseline) / scale) ** 2);
    }
    if (distances.length === 0) continue;
    const distance = distances.reduce((sum, value) => sum + value, 0) / distances.length;
    if (distance < bestDistance) {
      bestDistance = distance;
      closest = service;
    }
  }
  return closest;
}

function addMissingDays(rows, report) {
  if (rows.length === 0) return;
  const first = rows[0].date;
  const last = rows.at(-1).date;
  const services = [...new Set(rows.map((row) => row.service))].sort();
  for (const service of services) {
    const dates = new Set(rows.filter((row) => row.service === service).map((row) => row.date));
    for (let date = first; ; date = addDays(date, 1)) {
      if (!dates.has(date)) {
        report('missing-day', 'warn', { date, service },
          `No row for ${service} on ${date}. This day is missing from the totals.`,
          'Left the gap. Check the source data; no values were invented.');
      }
      if (date === last) break;
    }
  }
}

function issueReporter(issues) {
  return function report(kind, severity, record, message, action) {
    const issue = {
      id: `issue-${issues.length + 1}`,
      kind,
      severity,
      date: isIsoDate(record?.date) ? record.date : null,
      service: typeof record?.service === 'string' ? record.service.trim().toLowerCase() || null : null,
      message,
      action: kind === 'duplicate' ? 'Counted once.'
        : kind === 'missing-day' ? 'Left blank, not filled in.'
        : kind.endsWith('p95') ? 'Excluded from latency.' : 'Left out of totals.',
      cell: {
        service: typeof record?.service === 'string' ? record.service.trim().toLowerCase() || null : null,
        date: isIsoDate(record?.date) ? record.date : null,
      },
    };
    issues.push(issue);
    return issue;
  };
}

function normaliseRecord(entry, report) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    report('invalid-row', 'warn', null, 'A source row is not an object.', 'Excluded this row.');
    return null;
  }
  if (!isIsoDate(entry.date)) {
    report('invalid-date', 'warn', entry, 'A row has a missing or invalid calendar date.',
      'Excluded this row. Supply a date in YYYY-MM-DD form.');
    return null;
  }
  if (typeof entry.service !== 'string' || !entry.service.trim()) {
    report('missing-service', 'warn', entry, `A row on ${entry.date} has no service name.`,
      'Excluded this row. Check its service name.');
    return null;
  }
  const record = { ...entry, service: entry.service.trim().toLowerCase() };
  const label = `${record.service} on ${record.date}`;
  if (!Number.isSafeInteger(record.requests) || record.requests < 0 ||
      !Number.isSafeInteger(record.errors) || record.errors < 0) {
    report('invalid-count', 'warn', record, `Requests or errors for ${label} are not valid non-negative whole numbers.`,
      'Excluded this row. Check its counts.');
    return null;
  }
  if (record.errors > record.requests) {
    report('errors-exceed-requests', 'warn', record, `Errors exceed requests for ${label}.`,
      'Excluded this row. Check both counts.');
    return null;
  }
  if (typeof record.region !== 'string' || !record.region.trim()) {
    report('invalid-region', 'warn', record, `The region is missing for ${label}.`,
      'Excluded this row. Check its region.');
    return null;
  }
  return record;
}

function repairOptionalValues(record, report) {
  const row = Object.fromEntries(FIELDS.map((field) => [field, record[field]]));
  const label = `${record.service} on ${record.date}`;
  if (!validNumber(row.cost_usd)) {
    row.cost_usd = null;
    report('invalid-cost', 'warn', record, `Cost is missing, negative or not a finite number for ${label}.`,
      'Set cost to null. Kept requests, errors and latency; check the source cost.');
  }
  if (!validNumber(row.p95_ms)) {
    row.p95_ms = null;
    const missing = record.p95_ms === null || record.p95_ms === undefined;
    report(missing ? 'missing-p95' : 'invalid-p95', missing ? 'info' : 'warn', record,
      `Latency is ${missing ? 'missing' : 'invalid'} for ${label}.`,
      'Kept the row with null latency. Excluded it from latency averages.');
  }
  return row;
}

function explainConflicts(conflicts, rows) {
  for (const { record, issue } of conflicts) {
    const closest = closestService(record, rows);
    if (closest) {
      issue.cell.service = closest;
      issue.message += ` It is probably ${closest}: its requests, latency and cost most resemble that service, which has no row that day.`;
    } else {
      issue.message += ' No other service with a missing row that day has a usable profile.';
    }
  }
}

/** Clean raw records without mutating them; retain usable values and explain exclusions. */
export function cleanRecords(raw) {
  const rows = [];
  const issues = [];
  const seen = new Map();
  const conflicts = [];
  const report = issueReporter(issues);
  if (!Array.isArray(raw)) {
    report('invalid-input', 'warn', null, 'The source data is not a list of daily rows.',
      'Excluded the input. Supply a JSON array.');
    return { rows, issues };
  }
  for (const entry of raw) {
    const record = normaliseRecord(entry, report);
    if (!record) continue;
    const label = `${record.service} on ${record.date}`;
    const key = JSON.stringify([record.date, record.service]);
    const previous = seen.get(key);
    if (previous) {
      if (FIELDS.every((field) => Object.is(previous[field], record[field]))) {
        report('duplicate', 'info', record, `An identical row for ${label} appeared again. Counted once.`,
          'Kept the first copy.');
      } else {
        const issue = report('conflict', 'warn', record,
          `A second row for ${label} has different values after service names were normalised.`,
          'Quarantined the later row. Check its source label before including it.');
        conflicts.push({ record, issue });
      }
      continue;
    }
    seen.set(key, record);
    rows.push(repairOptionalValues(record, report));
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  explainConflicts(conflicts, rows);
  addMissingDays(rows, report);
  return { rows, issues };
}
