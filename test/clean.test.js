import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanRecords } from '../src/data/clean.js';

function row(overrides = {}) {
  return {
    date: '2024-02-27', service: 'alpha', region: 'r-one',
    requests: 100, errors: 1, p95_ms: 100, cost_usd: 10,
    ...overrides,
  };
}

test('R1: exact duplicates are counted once, without mutating input', () => {
  const raw = Object.freeze([Object.freeze(row()), Object.freeze(row())]);
  const { rows, issues } = cleanRecords(raw);
  assert.deepEqual(rows, [row()]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, 'duplicate');
  assert.match(issues[0].message, /Counted once/);
  assert.deepEqual(cleanRecords(raw), { rows, issues });
});

test('R2: normalise names and quarantine a conflict; match an eligible median profile generically', () => {
  const raw = [];
  for (const date of ['2024-02-27', '2024-02-28', '2024-02-29']) {
    raw.push(row({ date }));
    raw.push(row({ date, service: 'present', requests: 1005, p95_ms: 42, cost_usd: 201 }));
    if (date === '2024-02-28') continue;
    raw.push(row({ date, service: 'beta', requests: 1000, p95_ms: 40, cost_usd: 200 }));
    raw.push(row({ date, service: 'gamma', requests: 8000, p95_ms: 900, cost_usd: 900 }));
  }
  raw.push(row({ date: '2024-02-28', service: ' ALPHA ', requests: 1005, p95_ms: 42, cost_usd: 201 }));
  const { rows, issues } = cleanRecords(raw);
  assert.equal(rows.length, 10);
  const conflict = issues.find((issue) => issue.kind === 'conflict');
  assert.equal(conflict.service, 'alpha');
  assert.match(conflict.message, /probably beta/);
  assert.equal(conflict.action, 'Left out of totals.');
  assert.deepEqual(conflict.cell, { service: 'beta', date: '2024-02-28' });
  assert.equal(rows.find((entry) => entry.date === '2024-02-28' && entry.service === 'alpha').requests, 100);
  assert.equal(rows.some((entry) => entry.date === '2024-02-28' && entry.service === 'beta'), false);
});

test('R2: a normalised name without a conflict is accepted; normalised identical rows deduplicate', () => {
  const { rows, issues } = cleanRecords([row({ service: ' ALPHA ' }), row()]);
  assert.equal(rows[0].service, 'alpha');
  assert.deepEqual(issues.map((issue) => issue.kind), ['duplicate']);
});

test('R2: preserve the first row and avoid guessing when no eligible service exists', () => {
  const { rows, issues } = cleanRecords([row({ service: 'ALPHA', requests: 200 }), row()]);
  assert.equal(rows[0].requests, 200);
  assert.equal(issues[0].kind, 'conflict');
  assert.doesNotMatch(issues[0].message, /probably/);
});

test('R2: compare before repairs so different negative costs do not become duplicates', () => {
  const { rows, issues } = cleanRecords([row({ cost_usd: -1 }), row({ cost_usd: -2 })]);
  assert.equal(rows.length, 1);
  assert.deepEqual(issues.map((issue) => issue.kind), ['invalid-cost', 'conflict']);
});

test('R3: report every missing calendar day per service, including boundaries and leap day', () => {
  const { rows, issues } = cleanRecords([
    row({ date: '2024-03-01' }), row(), row({ date: '2024-02-28', service: 'beta' }),
  ]);
  assert.deepEqual(rows.map((entry) => [entry.date, entry.service]), [
    ['2024-02-27', 'alpha'], ['2024-02-28', 'beta'], ['2024-03-01', 'alpha'],
  ]);
  assert.deepEqual(issues.map(({ kind, date, service }) => ({ kind, date, service })), [
    { kind: 'missing-day', date: '2024-02-28', service: 'alpha' },
    { kind: 'missing-day', date: '2024-02-29', service: 'alpha' },
    { kind: 'missing-day', date: '2024-02-27', service: 'beta' },
    { kind: 'missing-day', date: '2024-02-29', service: 'beta' },
    { kind: 'missing-day', date: '2024-03-01', service: 'beta' },
  ]);
});

test('R4: negative cost becomes null; all other metrics survive', () => {
  const { rows, issues } = cleanRecords([row({ cost_usd: -30 })]);
  assert.deepEqual(rows, [row({ cost_usd: null })]);
  assert.deepEqual(issues.map((issue) => issue.kind), ['invalid-cost']);
});

test('R5: missing latency keeps the row and records a note', () => {
  const { rows, issues } = cleanRecords([row({ p95_ms: null })]);
  assert.deepEqual(rows, [row({ p95_ms: null })]);
  assert.equal(issues[0].kind, 'missing-p95');
  assert.equal(issues[0].action, 'Excluded from latency.');
});

test('R6/R7: weekend traffic dips and whole-number costs are valid', () => {
  const { rows, issues } = cleanRecords([
    row({ date: '2024-03-01', requests: 1000, cost_usd: 38 }),
    row({ date: '2024-03-02', requests: 500, cost_usd: 20 }),
    row({ date: '2024-03-03', requests: 400, cost_usd: 49 }),
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(issues, []);
  assert.deepEqual(rows.map((entry) => entry.cost_usd), [38, 20, 49]);
});

test('guards: reject non-numeric, negative, fractional, unsafe or non-finite counts', async (t) => {
  for (const field of ['requests', 'errors']) {
    for (const value of ['100', null, undefined, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      await t.test(`${field} = ${String(value)}`, () => {
        const { rows, issues } = cleanRecords([row({ [field]: value })]);
        assert.deepEqual(rows, []);
        assert.equal(issues[0].kind, 'invalid-count');
      });
    }
  }
});

test('guards: errors cannot exceed requests, but zero counts are valid', () => {
  const invalid = cleanRecords([row({ requests: 1, errors: 2 })]);
  assert.equal(invalid.rows.length, 0);
  assert.equal(invalid.issues[0].kind, 'errors-exceed-requests');
  assert.deepEqual(cleanRecords([row({ requests: 0, errors: 0 })]).issues, []);
});

test('guards: validate actual calendar dates, not just their shape', async (t) => {
  for (const date of ['2023-02-29', '2024-02-30', '2024-13-01', '2024-2-01', '2024-01-01T00:00:00Z', '', null, 123]) {
    await t.test(String(date), () => {
      const { rows, issues } = cleanRecords([row({ date })]);
      assert.equal(rows.length, 0);
      assert.equal(issues[0].kind, 'invalid-date');
      assert.equal(issues[0].date, null);
    });
  }
  assert.deepEqual(cleanRecords([row({ date: '9999-12-31' })]).issues, []);
});

test('guards: missing service or region is logged and excluded', () => {
  for (const service of [null, '', '   ', 42]) {
    const { rows, issues } = cleanRecords([row({ service })]);
    assert.equal(rows.length, 0);
    assert.equal(issues[0].kind, 'missing-service');
    assert.equal(issues[0].service, null);
  }
  for (const region of [undefined, '', '  ', 42]) {
    const { rows, issues } = cleanRecords([row({ region })]);
    assert.equal(rows.length, 0);
    assert.equal(issues[0].kind, 'invalid-region');
  }
});

test('guards: malformed input and rows never crash the cleaner', () => {
  assert.deepEqual(cleanRecords([]), { rows: [], issues: [] });
  for (const raw of [null, {}, 'bad', 7]) {
    const result = cleanRecords(raw);
    assert.equal(result.rows.length, 0);
    assert.equal(result.issues[0].kind, 'invalid-input');
  }
  const result = cleanRecords([null, false, [], 'bad', row()]);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.issues.map((issue) => issue.kind), Array(4).fill('invalid-row'));
});

test('guards: invalid optional numbers are null rather than contaminating totals', () => {
  for (const value of ['50', Infinity, NaN, undefined, -1]) {
    const { rows, issues } = cleanRecords([row({ cost_usd: value, p95_ms: value })]);
    assert.equal(rows[0].cost_usd, null);
    assert.equal(rows[0].p95_ms, null);
    assert.equal(issues.length, 2);
  }
});

test('clean rows sort by date then service and contain only the public data fields', () => {
  const { rows } = cleanRecords([
    row({ service: 'zeta', extra: 'discard' }), row({ service: 'beta' }),
  ]);
  assert.deepEqual(rows, [row({ service: 'beta' }), row({ service: 'zeta' })]);
});

test('real file: exactly six issues at the expected rows, with no guessed repair', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { rows, issues } = cleanRecords(raw);
  assert.equal(raw.length, 241);
  assert.equal(rows.length, 239);
  assert.deepEqual(issues.map(({ kind, date, service }) => ({ kind, date, service })), [
    { kind: 'missing-p95', date: '2026-10-05', service: 'media-resize' },
    { kind: 'invalid-cost', date: '2026-10-09', service: 'search' },
    { kind: 'duplicate', date: '2026-10-12', service: 'payments-api' },
    { kind: 'missing-p95', date: '2026-10-15', service: 'auth-api' },
    { kind: 'conflict', date: '2026-10-19', service: 'payments-api' },
    { kind: 'missing-day', date: '2026-10-19', service: 'web-gateway' },
  ]);
  assert.equal(new Set(issues.map((issue) => issue.id)).size, 6);
  for (const issue of issues) {
    assert.deepEqual(Object.keys(issue).sort(), ['action', 'cell', 'date', 'id', 'kind', 'message', 'service', 'severity']);
    assert.ok(['info', 'warn'].includes(issue.severity));
    assert.ok(issue.message.length > 10);
    assert.ok(issue.action.length > 10);
  }
  assert.match(issues.find((issue) => issue.kind === 'conflict').message, /probably web-gateway/);
  assert.equal(rows.filter((entry) => entry.date === '2026-10-12' && entry.service === 'payments-api').length, 1);
  assert.equal(rows.filter((entry) => entry.date === '2026-10-19' && entry.service === 'payments-api').length, 1);
  assert.equal(rows.some((entry) => entry.date === '2026-10-19' && entry.service === 'web-gateway'), false);
  assert.equal(rows.find((entry) => entry.date === '2026-10-09' && entry.service === 'search').cost_usd, null);
  assert.deepEqual(rows.filter((entry) => entry.p95_ms === null).map(({ date, service }) => ({ date, service })), [
    { date: '2026-10-05', service: 'media-resize' },
    { date: '2026-10-15', service: 'auth-api' },
  ]);
  const kept = rows.find((entry) => entry.date === '2026-10-19' && entry.service === 'payments-api');
  assert.deepEqual(kept, {
    date: '2026-10-19', service: 'payments-api', region: 'ap-south-1',
    requests: 95398, errors: 445, p95_ms: 183, cost_usd: 96.98,
  });
  assert.equal(rows.some((entry) => entry.requests === 588035 && entry.p95_ms === 46), false);
});


test('issues carry short actions and point to the affected cell without relabelling conflicts', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const { issues } = cleanRecords(raw);
  const conflict = issues.find((issue) => issue.kind === 'conflict');
  assert.equal(conflict.service, 'payments-api');
  assert.deepEqual(conflict.cell, { service: 'web-gateway', date: '2026-10-19' });
  const actions = { duplicate: 'Counted once.', 'missing-day': 'Left blank, not filled in.',
    'missing-p95': 'Excluded from latency.', 'invalid-cost': 'Left out of totals.', conflict: 'Left out of totals.' };
  for (const issue of issues) {
    assert.equal(issue.action, actions[issue.kind]);
    if (issue !== conflict) assert.deepEqual(issue.cell, { service: issue.service, date: issue.date });
  }
});
