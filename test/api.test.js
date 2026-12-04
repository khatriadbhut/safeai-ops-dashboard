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

test('GET /api/overview returns totals, latest trends and search alert', async () => {
  const { status, body } = await get('/api/overview');
  assert.equal(status, 200);
  assert.equal(body.asOf, '2026-10-30');
  assert.deepEqual(body.range, { from: '2026-10-01', to: '2026-10-30' });
  assert.equal(body.totals.requests, 44229319);
  assert.equal(body.totals.errors, 167518);
  assert.equal(body.totals.errorRate, 0.00378749);
  assert.equal(body.totals.costUsd, 16713.25);
  assert.equal(body.totals.p95Ms, 151.07);
  assert.equal(body.services.length, 8);
  assert.deepEqual(body.alerts.map((alert) => alert.service), ['search']);
  assert.equal(body.services.find((entry) => entry.service === 'search').weekOverWeek.status, 'worse');
});

test('overview intersects inclusive service/date filters and retains latest-date alerts', async () => {
  const { body } = await get('/api/overview?service=%20SEARCH%20&from=2026-10-09&to=2026-10-09');
  assert.equal(body.services.length, 1);
  assert.equal(body.services[0].service, 'search');
  assert.equal(body.totals.requests, 273809);
  assert.equal(body.totals.costUsd, null);
  assert.equal(body.alerts[0].asOf, '2026-10-30');
  const noData = await get('/api/overview?from=2026-11-01&to=2026-11-02');
  assert.equal(noData.status, 200);
  assert.equal(noData.body.totals.requests, 0);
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
  for (const route of ['/api/overview', '/api/usage']) {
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
  for (const path of ['/api', '/api/absent']) {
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

test('static root serves only the one-line placeholder with an HTML content type', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  const html = await response.text();
  assert.equal(html.trim().split('\n').length, 1);
  assert.match(html, /pending owner decisions/);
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
