import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { createServer } from '../src/server.js';

let server;
let base;

before(async () => {
  server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

async function get(path) {
  const response = await fetch(`${base}${path}`);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  return { status: response.status, body: await response.json() };
}

function rawGet(path) {
  return new Promise((resolve, reject) => {
    const req = request(`${base}/`, { path }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('GET /api/services returns eight normalised, sorted service names', async () => {
  const { status, body } = await get('/api/services');
  assert.equal(status, 200);
  assert.deepEqual(body, ['auth-api', 'ledger', 'media-resize', 'notifications', 'payments-api', 'reports', 'search', 'web-gateway']);
});

test('GET /api/view returns full-range totals, latest headline and search alert', async () => {
  const { status, body } = await get('/api/view?from=2026-10-01&to=2026-10-30');
  assert.equal(status, 200);
  assert.equal(body.asOf, '2026-10-30');
  assert.deepEqual(body.dataRange, { from: '2026-10-01', to: '2026-10-30' });
  assert.equal(body.summary.requests, 44229319);
  assert.equal(body.summary.errors, 167518);
  assert.equal(body.summary.errorRate, 0.00378749);
  assert.equal(body.summary.costUsd, 16713.25);
  assert.equal(body.summary.p95Ms, 151.07);
  assert.equal(body.services.length, 8);
  assert.deepEqual(body.alerts.map((alert) => alert.service), ['search']);
  assert.equal(body.services.find((entry) => entry.service === 'search').latestStatus, 'worse');
});

test('view intersects inclusive service/date filters and retains latest-date alerts', async () => {
  const { body } = await get('/api/view?service=%20SEARCH%20&from=2026-10-09&to=2026-10-09');
  assert.equal(body.services.length, 1);
  assert.equal(body.services[0].service, 'search');
  assert.equal(body.summary.requests, 273809);
  assert.equal(body.summary.costUsd, null);
  assert.equal(body.asOf, '2026-10-30');
  const noData = await get('/api/usage?from=2026-11-01&to=2026-11-02');
  assert.equal(noData.status, 200);
  assert.deepEqual(noData.body, []);
});

test('GET /api/usage returns clean daily rows and searches service or region', async () => {
  const { status, body } = await get('/api/usage');
  assert.equal(status, 200);
  assert.equal(body.length, 239);
  assert.deepEqual(Object.keys(body[0]).sort(), ['cost_usd', 'date', 'errors', 'p95_ms', 'region', 'requests', 'service']);
  const filtered = await get('/api/usage?service=auth-api&from=2026-10-14&to=2026-10-15&q=SOUTH');
  assert.equal(filtered.body.length, 2);
  assert.equal(filtered.body[1].p95_ms, null);
  const serviceSearch = await get('/api/usage?q=PAYMENTS');
  assert.equal(serviceSearch.body.length, 30);
  const regionSearch = await get('/api/usage?q=EU-WEST');
  assert.equal(regionSearch.body.length, 30);
  assert.ok(regionSearch.body.every((entry) => entry.service === 'reports'));
  assert.deepEqual((await get('/api/usage?q=absent')).body, []);
  assert.deepEqual((await get('/api/usage?service=web-gateway&from=2026-10-19&to=2026-10-19')).body, []);
});

test('GET /api/issues exposes six actionable source-data notes', async () => {
  const { status, body } = await get('/api/issues');
  assert.equal(status, 200);
  assert.equal(body.length, 6);
  assert.match(body.find((issue) => issue.kind === 'conflict').message, /probably web-gateway/);
  assert.ok(body.every((issue) => issue.action && issue.id));
});

test('GET /api/health describes the loaded dataset', async () => {
  const { status, body } = await get('/api/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok', asOf: '2026-10-30', rows: 239, issues: 6 });
});

test('invalid service, calendar dates and reversed ranges return 400 JSON', async (t) => {
  for (const route of ['/api/view', '/api/usage']) {
    for (const query of ['service=unknown', 'from=2026-02-30', 'to=2026-13-01', 'from=2026-1-01', 'from=bad', 'from=2026-10-20&to=2026-10-10']) {
      await t.test(`${route}?${query}`, async () => {
        const { status, body } = await get(`${route}?${query}`);
        assert.equal(status, 400);
        assert.equal(typeof body.error, 'string');
      });
    }
  }
});

test('unknown API paths return 404 JSON', async () => {
  for (const path of ['/api', '/api/absent', '/api/overview']) {
    const { status, body } = await get(path);
    assert.equal(status, 404);
    assert.ok(body.error);
  }
});

test('empty filters default to the full dataset; other API filters are validated too', async () => {
  assert.equal((await get('/api/usage?service=&from=&to=&q=')).body.length, 239);
  assert.equal((await get('/api/services?service=absent')).status, 400);
  assert.equal((await get('/api/health?to=invalid')).status, 400);
  assert.equal((await get('/api/issues?future-option=allowed')).status, 200);
});

test('static root serves the dependency-free frontend and its module and stylesheet', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  const html = await response.text();
  assert.match(html, /<script type="module" src="\/js\/main.js"/);
  assert.match(html, /href="\/styles.css"/);
  for (const [path, type] of [['/js/main.js', 'text/javascript'], ['/styles.css', 'text/css']]) {
    const asset = await fetch(`${base}${path}`);
    assert.equal(asset.status, 200);
    assert.ok(asset.headers.get('content-type').startsWith(type));
  }
  assert.equal((await fetch(`${base}/index.html`)).status, 200);
  for (const path of ['/absent.html', '/data/service-usage.json', '/.git/config']) {
    assert.equal((await get(path)).status, 404);
  }
});

test('raw and encoded path traversal attempts cannot expose files outside public', async () => {
  for (const path of ['/../decisions.md', '/%2e%2e/data/service-usage.json', '/..%2fpackage.json', '/%2e%2e%5cpackage.json', '/x/../../package.json']) {
    const { status, body } = await rawGet(path);
    assert.equal(status, 403, path);
    assert.match(body.error, /traversal/);
  }
  assert.equal((await rawGet('/%E0%A4%A')).status, 400);
  assert.equal((await rawGet('/%00')).status, 400);
});

test('non-GET requests return 405 JSON', async () => {
  const response = await fetch(`${base}/api/health`, { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.ok((await response.json()).error);
});


test('D26: view q matches usage service/region search, including totals and alerts', async () => {
  for (const q of ['SeArCh', 'EU-WEST', 'absent', '%20PAYMENTS%20']) {
    const usage = (await get(`/api/usage?q=${q}&from=2026-10-10&to=2026-10-20`)).body;
    const result = (await get(`/api/view?q=${q}&from=2026-10-10&to=2026-10-20`)).body;
    assert.equal(result.summary.requests, usage.reduce((sum, row) => sum + row.requests, 0));
    assert.equal(result.summary.errors, usage.reduce((sum, row) => sum + row.errors, 0));
    assert.deepEqual(result.services.map((row) => row.service).sort(), [...new Set(usage.map((row) => row.service))].sort());
    assert.deepEqual(result.headline.kind === 'worse' ? result.headline.services : [], q === 'SeArCh' ? ['search'] : []);
  }
});

test('D25: view defaults, latest global alerts and complete service histories', async () => {
  const { status, body } = await get('/api/view');
  assert.equal(status, 200);
  assert.equal(body.asOf, '2026-10-30');
  assert.deepEqual(body.dataRange, { from: '2026-10-01', to: '2026-10-30' });
  assert.deepEqual(body.period, { from: '2026-10-24', to: '2026-10-30', days: 7 });
  assert.deepEqual(body.previous, { from: '2026-10-17', to: '2026-10-23', days: 7 });
  assert.equal(body.summary.servicesInView, 8);
  assert.equal(body.summary.needAction, 1);
  assert.equal(body.alerts[0].onset, '2026-10-21');
  assert.equal('since' in body.alerts[0], false);
  for (const reason of body.alerts[0].reasons) {
    assert.deepEqual(Object.keys(reason).sort(), ['after', 'before', 'metric']);
    assert.ok(['errorRate', 'p95Ms'].includes(reason.metric));
    assert.equal(typeof reason.before, 'number');
    assert.equal(typeof reason.after, 'number');
  }
  assert.ok(body.services.every((service) => service.days.length === 30));
  for (const service of body.ringServices) {
    for (const window of [service.period, service.previous]) {
      assert.equal(window.requestsPerDay, Number((window.requests / window.observedDays).toFixed(2)));
    }
  }
  const filtered = (await get('/api/view?q=EU-WEST&from=2026-10-01&to=2026-10-07')).body;
  assert.equal(filtered.summary.servicesInView, 1);
  assert.equal(filtered.services[0].service, 'reports');
  assert.equal(filtered.services[0].days[0].date, '2026-10-01');
  assert.equal(filtered.services[0].days[29].date, '2026-10-30');
  assert.equal(filtered.previous, null);
  assert.equal(filtered.summary.needAction, 0);
  assert.equal(filtered.services[0].previous, null);
  assert.equal(filtered.summary.previousErrorRate, null);
  assert.deepEqual(filtered.alerts, body.alerts);
  assert.deepEqual(filtered.issues, body.issues);
  const conflict = body.issues.find((issue) => issue.kind === 'conflict');
  assert.deepEqual(conflict.cell, { service: 'web-gateway', date: '2026-10-19' });
  assert.equal(conflict.service, 'payments-api');
});

test('D25: view applies q to every selected metric, preserves gaps, and handles no matches', async () => {
  const result = (await get('/api/view?q=%20WEB-GATE%20&from=2026-10-17&to=2026-10-23')).body;
  assert.deepEqual(result.summary.coverage, [{ service: 'web-gateway', days: 6, expectedDays: 7 }]);
  assert.equal(result.summary.needAction, 0);
  assert.deepEqual(result.services[0].days[18], { date: '2026-10-19', requests: null, errors: null, errorRate: null, p95Ms: null, costUsd: null, costPerDay: null, pastThreshold: { errorRate: false, p95Ms: false }, noteIds: ['issue-5', 'issue-6'] });
  assert.equal(result.summary.errorRate, result.services[0].period.errorRate);
  assert.equal(result.summary.costUsd, result.services[0].period.costUsd);
  assert.equal(result.summary.costPerDay, Number((result.summary.costUsd / 6).toFixed(2)));
  const empty = (await get('/api/view?q=does-not-exist')).body;
  assert.equal(empty.summary.servicesInView, 0);
  assert.deepEqual(empty.services, []);
  assert.equal(empty.alerts[0].service, 'search');
});

test('D25: view rejects invalid, reversed and out-of-dataset dates with 400', async () => {
  for (const query of ['from=bad', 'to=2026-02-30', 'from=2026-10-25&to=2026-10-24',
    'from=2026-09-30', 'to=2026-10-31', 'from=2026-11-01&to=2026-11-07',
    'from=2026-09-01&to=2026-09-10']) {
    const { status, body } = await get(`/api/view?${query}`);
    assert.equal(status, 400, query);
    assert.equal(typeof body.error, 'string');
  }
  assert.equal((await get('/api/view?from=2026-10-30&to=2026-10-30')).body.period.days, 1);
});


test('D25: view period changes action counts while preserving current alerts', async () => {
  const latest = (await get('/api/view?q=search')).body;
  const earlier = (await get('/api/view?q=search&from=2026-10-08&to=2026-10-14')).body;
  assert.equal(latest.summary.needAction, 1);
  assert.equal(earlier.summary.needAction, 0);
  assert.equal(earlier.services[0].status, 'steady');
  assert.equal(earlier.services[0].onset, null);
  assert.deepEqual(earlier.alerts, latest.alerts);
});

test('view intersects service and search filters and exposes assessment and cost gaps', async () => {
  const filtered = (await get('/api/view?service=%20SEARCH%20')).body;
  assert.deepEqual(filtered.services.map((entry) => entry.service), ['search']);
  assert.equal(filtered.summary.assessedServices, 1);
  const none = (await get('/api/view?service=search&q=reports')).body;
  assert.equal(none.summary.servicesInView, 0);
  const short = (await get('/api/view?from=2026-10-30&to=2026-10-30')).body;
  assert.equal(short.summary.assessedServices, 0);
  assert.equal(short.summary.insufficientServices, 8);
  const costGap = (await get('/api/view?from=2026-10-09&to=2026-10-09')).body;
  assert.equal(costGap.summary.costPerDay, null);
  assert.equal(costGap.summary.costComparisonServices, 7);
  assert.equal(costGap.summary.costComparisonComplete, false);
});

test('v3: API supplies stable all-service ring order, latest scoped headlines and per-day threshold/note flags', async () => {
  const all = (await get('/api/view')).body;
  assert.deepEqual(all.order, ['search', 'auth-api', 'ledger', 'media-resize', 'notifications', 'payments-api', 'reports', 'web-gateway']);
  assert.deepEqual(all.headline, { kind: 'worse', services: ['search'] });
  const early = (await get('/api/view?from=2026-10-01&to=2026-10-07&q=ap-south')).body;
  assert.deepEqual(early.order, all.order);
  assert.equal(early.ringServices.length, 8);
  assert.equal(early.inView.length, 6);
  assert.deepEqual(early.headline, all.headline);
  const search = all.services.find((service) => service.service === 'search');
  assert.deepEqual(search.crossed, { errorRate: true, p95Ms: true });
  assert.deepEqual(search.days[20].pastThreshold, { errorRate: true, p95Ms: true });
  assert.deepEqual(search.days[8].noteIds, ['issue-2']);
  assert.equal(search.observedDays, 7); assert.equal(search.expectedDays, 7);
  assert.deepEqual(search.period.observations, { errorRate: 7, p95Ms: 7, costPerDay: 7 });
  const steady = (await get('/api/view?service=reports')).body;
  assert.deepEqual(steady.headline, { kind: 'steady', services: ['reports'] });
  const none = (await get('/api/view?q=absent')).body;
  assert.deepEqual(none.headline, { kind: 'nomatch', services: [] });
  assert.deepEqual(none.inView, []);
});

test('v3: fleet p95, threshold chips and comparison coverage are computed server-side', async () => {
  const view = (await get('/api/view')).body;
  assert.equal(view.summary.p95Ms, view.summary.period.p95Ms);
  assert.ok(view.summary.previous.p95Ms > 0);
  assert.deepEqual(view.summary.crossed, { errorRate: true, p95Ms: true });
  const coverage = view.summary.comparisonCoverage.p95Ms;
  assert.equal(coverage.observedDays, 6); assert.equal(coverage.expectedDays, 7);
  assert.equal(coverage.complete, false); assert.equal(coverage.comparable, true);
  assert.equal(coverage.gaps, 1);
  assert.deepEqual(coverage.missing, [{ service: 'web-gateway', date: '2026-10-19', metric: 'p95Ms', kind: 'missing-day' }]);
  assert.equal(view.summary.complete.p95Ms, true);
  assert.equal(view.summary.previous.complete.p95Ms, false);
});

test('D45: default coverage collapses a missing row into one metric-neutral note', async () => {
  const { body } = await get('/api/view');
  assert.deepEqual(body.summary.comparisonNotes, [{
    service: 'web-gateway', date: '2026-10-19', metric: null, observed: 6, expected: 7,
  }]);
});

test('D45: auth-api 15–21 Oct reports only the missing p95 observation', async () => {
  const { body } = await get('/api/view?service=auth-api&from=2026-10-15&to=2026-10-21');
  assert.deepEqual(body.summary.period.observations, { errorRate: 7, p95Ms: 6, costPerDay: 7 });
  assert.deepEqual(body.summary.comparisonNotes, [{
    service: 'auth-api', date: '2026-10-15', metric: 'p95Ms', observed: 6, expected: 7,
  }]);
});

test('D45: a missing cost stays a metric-specific note', async () => {
  const { body } = await get('/api/view?service=search&from=2026-10-08&to=2026-10-14');
  assert.deepEqual(body.summary.comparisonNotes, [{
    service: 'search', date: '2026-10-09', metric: 'costPerDay', observed: 6, expected: 7,
  }]);
});

test('v4: daily series and metric rankings retain error-rate precision through JSON', async () => {
  const response = await fetch(`${base}/api/view`);
  const data = await response.json();
  assert.equal(data.days.length, 30);
  assert.equal(data.days[18].costPerDay, null);
  assert.deepEqual(data.summary.changes.costPerDay, { direction: 'up', percent: 2 });
  for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
    const rows = data.ranking[metric];
    assert.equal(rows.length, 8);
    for (let index = 1; index < rows.length; index += 1) assert.ok(rows[index - 1].value >= rows[index].value);
    for (const row of rows) {
      assert.equal(row.value, data.services.find((entry) => entry.service === row.service).period[metric]);
      assert.ok(row.proportion >= 0 && row.proportion <= 1);
    }
  }
  const selected = await (await fetch(`${base}/api/view?service=search`)).json();
  assert.equal(selected.days[8].costPerDay, null);
  assert.deepEqual(selected.ranking, data.ranking);
  assert.equal(selected.ranking.errorRate[0].value, selected.services[0].period.errorRate);
  const exact = await (await fetch(`${base}/api/view?q=search&service=search`)).json();
  assert.deepEqual(exact.ranking, data.ranking);
  const region = await (await fetch(`${base}/api/view?q=ap-south&service=search`)).json();
  const filtered = await (await fetch(`${base}/api/view?q=ap-south`)).json();
  assert.deepEqual(region.ranking, filtered.ranking);
});
