import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createServer } from '../src/server.js';
import { format } from '../public/js/format.js';
import { labelReversed } from '../public/js/ring.js';
import { chartScales } from '../public/js/cards.js';

let chromium;
try { ({ chromium } = await import('playwright')); }
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' && error.code !== 'MODULE_NOT_FOUND') throw error;
  console.log('SKIPPED: install Playwright (npx playwright install chromium) to run browser checks');
  process.exit(0);
}
const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const shots = new URL('../.codex-runs/shots/', import.meta.url); await mkdir(shots, { recursive: true });
const failures = [], passes = [];
const pass = (name) => { passes.push(name); console.log(`PASS: ${name}`); };
let browser;
try {
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) {
    if (!error.message.includes("Executable doesn't exist")) throw error;
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
  // Make obsolete responses arrive despite cancellation, to exercise request ordering itself.
  await context.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, options = {}) => original(input, String(input).startsWith('/api/view') ? { ...options, signal: undefined } : options);
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) failures.push(message.text()); });
  const ready = () => page.waitForFunction(() => document.body.dataset.status === 'ready' && document.body.dataset.loading === 'false');
  const open = async (query = '') => { await page.mouse.move(1, 1); await page.goto(`${base}/${query}`); await ready(); };
  const getView = async (query = '') => (await fetch(`${base}/api/view${query}`)).json();
  const waitSelected = (service) => page.waitForFunction((name) => document.querySelector(`.segment[data-service="${name}"]`)?.getAttribute('aria-pressed') === 'true' && document.body.dataset.loading === 'false', service);
  async function checkCopy() {
    const text = await page.locator('body').innerText();
    assert.doesNotMatch(text, /drag|clockwise|handled|·.*·.*·/i, 'Visible copy must follow §7');
    assert.doesNotMatch(text, /\bvs\b|\bAI\b|insights|smart/i);
    const count = page.locator('.action-count:visible');
    assert.equal((text.match(/\b\d+\s+needs action\b/gi) || []).length, await count.count(), 'Needs-action count appears only in the disc');
    assert.ok(await page.locator('.primary:visible').count() <= 1, 'Only one white action button');
    assert.equal(await page.locator('.chip').evaluateAll((nodes) => nodes.every((node) => {
      const style = getComputedStyle(node);
      return parseFloat(style.borderRadius) <= 4 && parseFloat(style.borderWidth) === 0;
    })), true, 'Chips are tinted text, not outlined pills');
  }
  async function checkDayDots() {
    const query = new URL(page.url()).searchParams;
    const from = query.get('from') || '2026-10-24', to = query.get('to') || '2026-10-30';
    const cards = await page.locator('.metric-card').evaluateAll((nodes, range) => nodes.map((node) => {
      const dots = [...node.querySelectorAll('.day-dots circle')];
      return { count: dots.length, correct: dots.every((dot) => {
        const inside = dot.dataset.date >= range.from && dot.dataset.date <= range.to;
        const color = inside ? 'rgba(245,245,247,.90)' : 'rgba(255,255,255,.22)';
        return dot.getAttribute(dot.getAttribute('fill') === 'none' ? 'stroke' : 'fill') === color &&
          dot.getAttribute('r') === '1.5' && dot.getAttribute('cy') === '90';
      }) };
    }), { from, to });
    assert.deepEqual(cards, Array.from({ length: 3 }, () => ({ count: 30, correct: true })), '30 dots per card; period dots bright, outside dots dim');
  }
  async function checkAtmosphere() {
    assert.equal(await page.locator('.blob').count(), 2);
    assert.deepEqual(await page.locator('.blob').evaluateAll((nodes) => nodes.map((node) => {
      const style = getComputedStyle(node);
      return { opacity: style.opacity, animation: style.animationName, filter: style.filter, visible: style.display !== 'none',
        width: style.width, height: style.height, background: style.backgroundColor };
    })), [{ opacity: '0.16', animation: 'none', filter: 'blur(120px)', visible: true,
      width: '420px', height: '420px', background: 'rgb(109, 93, 252)' },
      { opacity: '0.14', animation: 'none', filter: 'blur(120px)', visible: true,
        width: '380px', height: '380px', background: 'rgb(245, 176, 65)' }]);
  }
  async function arc(name, click = false) {
    await page.locator('#ring svg').scrollIntoViewIfNeeded();
    const segments = await page.locator('.segment').evaluateAll((nodes) => nodes.map((node) => node.dataset.service));
    const index = segments.indexOf(name); assert.ok(index >= 0);
    const angle = ((index + .5) * 360 / segments.length - 90) * Math.PI / 180;
    const { x, y } = await page.locator('#ring svg').evaluate((node, angle) => {
      const point = new DOMPoint(210 + 168 * Math.cos(angle), 210 + 168 * Math.sin(angle)).matrixTransform(node.getScreenCTM());
      return { x: point.x, y: point.y };
    }, angle);
    await page.mouse.move(x, y); if (click) await page.mouse.click(x, y);
  }
  async function checkRingGeometry() {
    const result = await page.locator('.ring-centre').evaluate((disc) => {
      const bounds = disc.getBoundingClientRect(), cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
      const radius = bounds.width * .425;
      const inside = (box) => [box.left, box.right].every((x) => [box.top, box.bottom].every((y) => Math.hypot(x - cx, y - cy) <= radius + .1));
      const lines = [...disc.children].filter((node) => !node.hidden);
      const outside = [];
      const walker = document.createTreeWalker(disc, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(walker.currentNode);
        for (const box of range.getClientRects()) {
          if (box.width && box.height && !inside(box)) outside.push(walker.currentNode.textContent);
        }
      }
      return { lines: lines.length, outside, overlapping: lines.some((node, index) => index &&
        node.getBoundingClientRect().top < lines[index - 1].getBoundingClientRect().bottom) };
    });
    assert.equal(result.lines, await page.locator('.centre-service:visible').count() ? 3 : 2, 'Disc has three service lines or two default lines');
    assert.deepEqual(result.outside, [], 'Every disc text box stays inside 85% of its radius');
    assert.equal(result.overlapping, false, 'Disc lines do not overlap');
    const clipped = await page.locator('.segment-name').evaluateAll((nodes) => nodes.filter((node) => {
      const box = node.getBoundingClientRect(), viewport = node.ownerSVGElement.getBoundingClientRect();
      return box.left < viewport.left || box.right > viewport.right || box.top < viewport.top || box.bottom > viewport.bottom;
    }).map((node) => node.textContent));
    assert.deepEqual(clipped, [], 'Every curved label bbox stays inside the SVG viewport');
  }
  async function checkDisc(entry, metric) {
    assert.equal(await page.locator('.centre-service').textContent(), entry.service);
    assert.equal(await page.locator('.centre-region').textContent(), entry.region);
    assert.equal(await page.locator('.centre-value').textContent(), format(metric, entry.period[metric]));
    assert.equal(await page.locator('.centre-summary').textContent(), `was ${format(metric, entry.previous?.[metric])} · ${format('requestsPerDay', entry.period.requestsPerDay)} requests a day`);
    assert.equal(await page.locator('.ring-centre > :visible').count(), 3, 'Selected/hovered disc has exactly three text lines');
    await checkRingGeometry();
  }
  await open(); const api = await getView();
  assert.equal(await page.locator('h1').innerText(), 'search is getting worse.');
  assert.equal(await page.locator('.today').textContent(), 'Today · since 21 Oct');
  assert.deepEqual(await page.locator('.reason-label').allTextContents(), ['Errors', 'p95']);
  assert.deepEqual(await page.locator('.reason-values').allTextContents(), ['0.84% → 2.70%', '336 ms → 1.1 s']);
  assert.deepEqual(await page.locator('.metric-value').allTextContents(), ['0.60%', '245 ms', '$568']);
  assert.deepEqual(await page.locator('.segment').evaluateAll((nodes) => nodes.map((node) => node.dataset.service)), api.order);
  assert.deepEqual(await page.locator('.segment-name textPath').allTextContents(), api.order);
  assert.equal(await page.locator('.segment-value').count(), 0);
  assert.equal(await page.locator('.day-dots circle').count(), 90);
  assert.equal(await page.locator('.handle-pill').count(), 6);
  assert.equal(await page.locator('.day-dots circle[fill="rgba(245,245,247,.90)"]').count(), 21);
  assert.equal(await page.locator('[data-metric="costPerDay"] .day-dots circle[fill="none"]').count(), 2);
  assert.equal(await page.locator('.handle-pill').evaluateAll((nodes) => nodes.every((node) => node.getAttribute('width') === '3' && node.getAttribute('height') === '14')), true);
  await checkCopy(); await checkDayDots(); await checkAtmosphere(); await checkRingGeometry();
  assert.equal(await page.locator('.segment-arc').evaluateAll((nodes) => nodes.every((node) => getComputedStyle(node).strokeWidth === '20px')), true);
  await arc('reports');
  await page.waitForFunction(() => {
    const style = getComputedStyle(document.querySelector('.segment[data-service="reports"] .segment-arc'));
    if (style.stroke !== 'rgba(255, 255, 255, 0.42)') return false;
    const transform = new DOMMatrix(style.transform);
    return Math.abs(Math.hypot(transform.e, transform.f) - 3) < .01;
  });
  await page.mouse.move(1, 1);
  assert.equal(await page.locator('.action-count:visible').count(), 1);
  const curves = await page.locator('.segment path[data-reversed]').evaluateAll((nodes) => nodes.map((node) => ({ reverse: node.dataset.reversed, d: node.getAttribute('d') })));
  curves.forEach((curve, index) => {
    assert.equal(curve.reverse, String(labelReversed(index, 8)));
    assert.match(curve.d, labelReversed(index, 8) ? /A200,200 0 0 0 / : /A200,200 0 0 1 /);
  });
  await arc('search');
  assert.equal(await page.locator('.centre-service').textContent(), 'search');
  assert.equal(await page.locator('.centre-value').textContent(), '2.70%');
  await checkDisc(api.ringServices.find((entry) => entry.service === 'search'), 'errorRate');
  await page.mouse.move(1, 1); assert.equal(await page.locator('.action-count').textContent(), '1');
  pass('Default headline, rows, card values, eight API-ordered arcs and upright curved labels; hover updates disc');

  await arc('search', true); await waitSelected('search');
  await checkDisc(api.ringServices.find((entry) => entry.service === 'search'), 'errorRate');
  assert.equal(await page.locator('.ranking-row').count(), 8, 'Worst first still shows eight rows with search selected');
  const selectedRow = page.locator('.ranking-row[data-service="search"]');
  assert.equal(await selectedRow.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await selectedRow.evaluate((row) => ({ background: getComputedStyle(row).backgroundColor,
    color: getComputedStyle(row.querySelector('.ranking-name')).color })), { background: 'rgba(255, 255, 255, 0.06)', color: 'rgb(245, 245, 247)' });
  const selectedArc = await page.locator('.segment.selected .segment-arc').evaluate((node) => ({ stroke: getComputedStyle(node).stroke, filter: getComputedStyle(node).filter }));
  assert.match(selectedArc.stroke, /action-gradient/); assert.match(selectedArc.filter, /selected-action-glow/);
  assert.equal(new URL(page.url()).searchParams.get('service'), 'search');
  assert.equal(await page.locator('.segment[aria-disabled="false"]').count(), 8);
  await arc('reports', true); await waitSelected('reports');
  assert.equal(await page.locator('.centre-service').textContent(), 'reports');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.segment.selected .segment-arc')).stroke === 'rgb(245, 245, 247)');
  assert.match(await page.locator('.segment.selected .segment-arc').evaluate((node) => getComputedStyle(node).filter), /selected-glow/);
  await page.getByRole('button', { name: 'Show all services', exact: true }).click(); await ready();
  await page.waitForFunction(() => !document.querySelector('.segment.selected'));
  const hitPoints = await page.locator('.segment[data-service="reports"] .segment-arc').evaluate((arc) => {
    const disc = document.querySelector('.ring-centre').getBoundingClientRect();
    const centre = { x: disc.x + disc.width / 2, y: disc.y + disc.height / 2 };
    const matrix = arc.getScreenCTM();
    const midpoint = arc.getPointAtLength(arc.getTotalLength() / 2).matrixTransform(matrix);
    const radius = Math.hypot(midpoint.x - centre.x, midpoint.y - centre.y);
    const halfStroke = parseFloat(getComputedStyle(arc).strokeWidth) * Math.hypot(matrix.a, matrix.b) / 2;
    const sectorOuterRadius = 200 * Math.hypot(matrix.a, matrix.b);
    return [(disc.width / 2 + radius - halfStroke) / 2, (radius + halfStroke + sectorOuterRadius) / 2].map((distance) => ({
      x: centre.x + (midpoint.x - centre.x) * distance / radius,
      y: centre.y + (midpoint.y - centre.y) * distance / radius,
    }));
  });
  for (const hitPoint of hitPoints) {
    assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('.segment-hit'), hitPoint), true);
    await page.mouse.click(hitPoint.x, hitPoint.y); await waitSelected('reports');
    await checkDisc(api.ringServices.find((entry) => entry.service === 'reports'), 'errorRate');
    await page.getByRole('button', { name: 'Show all services', exact: true }).click(); await ready();
  }
  pass('Clicks between disc and arc and midway between arc and sector outer edges select the service; disc has three contained lines');
  await page.locator('.segment[data-service="search"]').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.segment[data-service="auth-api"]').evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Enter'); await waitSelected('auth-api');
  assert.equal(await page.locator('h1').innerText(), 'auth-api is steady.');
  await page.getByRole('button', { name: 'Show all services', exact: true }).click(); await ready();
  pass('Selection persists in disc; one-click service switching, ring arrows/Enter and Show all work');

  for (const metric of ['p95Ms', 'costPerDay', 'errorRate']) {
    await page.locator(`[role="tab"][data-metric="${metric}"]`).click();
    assert.equal(new URL(page.url()).searchParams.get('metric') || 'errorRate', metric);
    assert.deepEqual(await page.locator('.ranking-name').allTextContents(), api.ranking[metric].map((entry) => entry.service));
    assert.deepEqual(await page.locator('.ranking-value').allTextContents(), api.ranking[metric].map((entry) => format(metric, entry.value)));
    assert.match(await page.locator('.segment[data-service="search"]').getAttribute('aria-label'), new RegExp(format(metric, api.ringServices.find((entry) => entry.service === 'search').period[metric]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await arc('search'); assert.equal(await page.locator('.centre-value').textContent(), format(metric, api.ringServices.find((entry) => entry.service === 'search').period[metric]));
    await checkDisc(api.ringServices.find((entry) => entry.service === 'search'), metric);
  }
  await page.locator('.ranking-row[data-service="reports"]').click(); await waitSelected('reports');
  assert.equal(new URL(page.url()).searchParams.get('service'), 'reports');
  await page.locator('.ranking-row[data-service="reports"]').click(); await ready();
  assert.equal(await page.locator('.segment.selected').count(), 0, 'Clicking the selected ranking row clears selection');
  assert.equal(await page.locator('.ranking-row').count(), 8);
  await open(); await page.locator('[data-metric="p95Ms"]').click(); await page.goBack();
  await page.waitForFunction(() => document.querySelector('[data-metric="errorRate"]').getAttribute('aria-selected') === 'true');
  await page.goForward(); await page.waitForFunction(() => document.querySelector('[data-metric="p95Ms"]').getAttribute('aria-selected') === 'true');
  pass('Metric cards drive URL, ring, disc and descending ranking; ranking selects; history restores metrics');

  await open(); await page.keyboard.press('/'); assert.equal(await page.locator('#find').evaluate((node) => node === document.activeElement), true);
  await page.locator('#find').fill('ap-south'); await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 2);
  assert.equal(await page.locator('.segment.filtered').evaluateAll((nodes) => nodes.every((node) => node.getAttribute('tabindex') === '-1' && node.getAttribute('aria-disabled') === 'true')), true);
  const regionRanking = await page.locator('.ranking-name').allTextContents();
  await page.locator(`.ranking-row[data-service="${regionRanking[0]}"]`).click(); await waitSelected(regionRanking[0]);
  assert.deepEqual(await page.locator('.ranking-name').allTextContents(), regionRanking, 'Selection retains the find-text comparison scope');
  assert.equal(await page.locator('#find').inputValue(), 'ap-south');
  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 0);
  await page.locator('#find').fill('search'); await waitSelected('search');
  assert.equal(await page.locator('.ranking-row').count(), 8, 'Exact-name search selection retains all eight ranking rows');
  await page.locator('#find').fill('xyz'); await page.waitForFunction(() => document.querySelector('h1').textContent === 'No service matches “xyz”.');
  assert.deepEqual(await page.locator('.metric-value').allTextContents(), ['—', '—', '—']);
  assert.equal(await page.locator('.ranking-empty').textContent(), 'No services');
  assert.equal(await page.locator('.chip:visible').count(), 0);
  await page.keyboard.press('Escape'); await ready();
  await page.waitForFunction(() => document.querySelectorAll('.ranking-row').length === 8);
  await page.goBack(); await page.waitForFunction(() => document.querySelector('h1').textContent === 'No service matches “xyz”.');
  await page.goForward(); await page.waitForFunction(() => document.querySelectorAll('.ranking-row').length === 8);
  pass('Slash, Escape, region dimming, exact-name selection, no-match recovery and filter history');

  const pill = page.locator('#period-pill'), periodPanel = page.locator('#period-panel');
  await pill.click(); assert.equal(await pill.getAttribute('aria-expanded'), 'true');
  await periodPanel.getByRole('button', { name: 'Last 14 days', exact: true }).click();
  assert.equal(await pill.textContent(), '17–30 Oct ▾');
  assert.equal(await pill.evaluate((node) => node === document.activeElement), true); await ready();
  assert.match(await pill.getAttribute('title'), /3–16 Oct/);
  await checkDayDots();
  await pill.click(); await page.keyboard.press('Escape'); assert.equal(await periodPanel.isVisible(), false);
  assert.equal(await pill.evaluate((node) => node === document.activeElement), true);
  await pill.click(); await periodPanel.getByRole('button', { name: 'Whole month', exact: true }).click(); await ready();
  assert.equal(await pill.textContent(), '1–30 Oct ▾');
  await checkDayDots();
  await pill.click(); await periodPanel.getByRole('button', { name: 'Last 7 days', exact: true }).click(); await ready();
  assert.equal(await pill.textContent(), '24–30 Oct ▾');
  pass('Period presets, comparison title, Escape and pill focus return');

  // Hold responses so immediate band movement and original focused-node retention are observable.
  const delayed = async (route) => {
    const response = await route.fetch(); await new Promise((resolve) => setTimeout(resolve, 350)); await route.fulfill({ response });
  };
  await page.route('**/api/view*', delayed);
  const band = page.locator('#chart-errorRate .band'); await band.focus(); const originalBand = await band.elementHandle();
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('ArrowLeft');
    assert.equal(await originalBand.evaluate((node) => node === document.activeElement && node.isConnected), true);
    assert.equal(new URL(page.url()).searchParams.get('to'), `2026-10-${29 - step}`);
    assert.ok((await page.locator('.metric-value').allTextContents()).every((value) => value !== '—'), 'Refresh must keep the previous values visible');
    await page.waitForTimeout(210);
  }
  await ready();
  assert.equal(await originalBand.evaluate((node) => node === document.activeElement && node.isConnected), true);
  assert.equal(await band.getAttribute('aria-valuetext'), '21 to 27 October');
  await checkDayDots();
  assert.equal(await band.locator('.period-focus').evaluate((node) => getComputedStyle(node).opacity), '1');
  await page.keyboard.press('Shift+ArrowLeft'); await ready(); assert.equal(await band.getAttribute('aria-valuetext'), '21 to 26 October');
  await page.unroute('**/api/view*', delayed);
  pass('Delayed keyboard ranges retain original slider focus; move and Shift-resize update all cards');

  let releaseReset, delivered = false;
  const gate = new Promise((resolve) => { releaseReset = resolve; });
  const hold = async (route) => { const response = await route.fetch(); await gate; await route.fulfill({ response }); delivered = true; };
  await page.route('**/api/view*', hold);
  try {
    await pill.click(); const started = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/view');
    await periodPanel.getByRole('button', { name: 'Reset', exact: true }).click(); await started;
    assert.equal(delivered, false); assert.equal(await pill.textContent(), '24–30 Oct ▾');
    assert.deepEqual(await page.locator('.band').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-valuetext'))), Array(3).fill('24 to 30 October'));
    assert.equal(new URL(page.url()).searchParams.has('from'), false); releaseReset(); await ready();
  } finally { releaseReset(); await page.unroute('**/api/view*', hold); }
  pass('Reset updates every band and period pill before the held API response arrives');

  for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
    const chart = page.locator(`#chart-${metric}`); await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    const scales = chartScales(box.width, 84, 30, 1);
    await page.mouse.move(box.x + scales.x(3), box.y + 42); await page.mouse.down();
    await page.mouse.move(box.x + scales.x(11), box.y + 42, { steps: 8 }); await page.mouse.up(); await ready();
    assert.equal(new URL(page.url()).searchParams.get('from'), '2026-10-04');
    assert.equal(new URL(page.url()).searchParams.get('to'), '2026-10-12');
    await checkDayDots();
    await open();
  }
  const chart = page.locator('#chart-errorRate'); await chart.scrollIntoViewIfNeeded(); const chartBox = await chart.boundingBox();
  await page.mouse.move(chartBox.x + chartBox.width / 2, chartBox.y + 42);
  assert.equal(await page.locator('[data-metric="errorRate"] .tooltip').isVisible(), true);
  assert.match(await page.locator('[data-metric="errorRate"] .tooltip').textContent(), /Oct.*%/);
  assert.equal(await page.locator('#chart-errorRate .hover-guide').getAttribute('visibility'), 'visible');
  assert.equal(await page.locator('#chart-errorRate .hover-dot').getAttribute('r'), '2.5');
  assert.equal(await chart.evaluate((node) => getComputedStyle(node).cursor), 'pointer');
  const handle = page.locator('#chart-errorRate .handle-hit[data-edge="start"]');
  const handleBox = await handle.boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 42);
  assert.equal(await handle.evaluate((node) => getComputedStyle(node).cursor), 'col-resize');
  pass('Dragging each mini chart snaps inclusive dates; day dots, handles, hover guide and tooltip expose the picker');

  await open(); const dataPill = page.locator('#data-pill'); await dataPill.click();
  assert.equal(await dataPill.getAttribute('aria-expanded'), 'true'); assert.equal(await page.locator('.issue').count(), 6);
  assert.equal(await page.locator('#coverage').textContent(), 'web-gateway: 6 of 7 days');
  assert.equal(await page.locator('#coverage-dot').isVisible(), true);
  assert.deepEqual(await page.locator('.issue').filter({ hasText: '19 Oct · web-gateway' }).locator('p').allTextContents(), ['19 Oct · web-gateway', 'no data', 'left blank']);
  await checkCopy();
  assert.equal(await page.locator('#cards').textContent().then((text) => text.includes('6 of 7')), false);
  await page.locator('h1').click(); assert.equal(await page.locator('#data-panel').isVisible(), false);
  assert.equal(await dataPill.evaluate((node) => node === document.activeElement), true);
  await dataPill.click(); await page.keyboard.press('Escape'); assert.equal(await dataPill.evaluate((node) => node === document.activeElement), true);
  await open('?service=auth-api&from=2026-10-15&to=2026-10-21&metric=p95Ms'); await dataPill.click();
  assert.equal(await page.locator('#coverage').textContent(), 'auth-api: p95 6 of 7 days');
  await page.keyboard.press('Escape'); await page.locator('[data-metric="errorRate"]').click();
  assert.equal(await page.locator('#coverage-dot').isVisible(), false);
  pass('Data popover has six issues and server metric-aware coverage; outside/Escape restore pill focus');

  let oldDone;
  const oldArrived = new Promise((resolve) => { oldDone = resolve; });
  const outOfOrder = async (route) => {
    const response = await route.fetch(), q = new URL(route.request().url()).searchParams.get('q');
    if (q === 'search') await new Promise((resolve) => setTimeout(resolve, 650));
    await route.fulfill({ response }); if (q === 'search') oldDone();
  };
  await open(); await page.route('**/api/view*', outOfOrder);
  const started = page.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === 'search');
  await page.locator('#find').fill('search'); await started; await page.locator('#find').fill('reports'); await waitSelected('reports'); await oldArrived;
  assert.equal(await page.locator('.centre-service').textContent(), 'reports');
  await page.unroute('**/api/view*', outOfOrder);
  const errorStart = failures.length;
  await page.goto(`${base}/?from=2026-09-01`); await page.waitForFunction(() => document.body.dataset.status === 'error');
  assert.equal(await page.locator('h1').textContent(), "Couldn't load the data.");
  await checkCopy();
  await page.getByRole('button', { name: 'Reset dates', exact: true }).click(); await ready();
  assert.equal(await page.locator('h1').textContent(), 'search is getting worse.');
  const failed = (route) => route.abort(); await page.route('**/api/view*', failed);
  await page.locator('#find').fill('search'); await page.waitForFunction(() => document.body.dataset.status === 'error');
  await checkCopy();
  await page.unroute('**/api/view*', failed); await page.getByRole('button', { name: 'Retry', exact: true }).click(); await ready();
  assert.equal(await page.locator('.centre-service').textContent(), 'search');
  // Expected failed HTTP/fetch requests are checked above, and do not count as application console bugs.
  const expectedFailures = failures.splice(errorStart).filter((text) => !/Failed to load resource|net::ERR_FAILED/.test(text));
  failures.push(...expectedFailures);
  pass('Obsolete responses cannot overwrite current selection; invalid-date Reset and failed-fetch Retry recover');

  for (const width of [320, 375, 560, 640, 768, 1024, 1200, 1440]) {
    await page.setViewportSize({ width, height: width < 1024 ? 812 : 1000 });
    for (const query of ['', '?service=search', '?service=reports', '?q=xyz', '?from=2026-10-01&to=2026-10-30']) {
      await open(query);
      await checkCopy(); await checkDayDots(); await checkRingGeometry();
      const overflow = await page.evaluate(() => {
        const viewport = window.innerWidth;
        const offenders = [...document.querySelectorAll('.workspace, .ring, .ring-drawing, .ring-centre, .cards, .card, .metric-value, .chip:not([hidden]), .reason-values, .title, .pill, .ranking-row')].filter((node) => {
          const box = node.getBoundingClientRect();
          return box.width && (box.left < -1 || box.right > viewport + 1 || node.scrollWidth > node.clientWidth + 1);
        }).map((node) => ({ element: `${node.tagName.toLowerCase()}#${node.id}.${node.className}`,
          text: node.matches('.metric-value, .chip') ? node.textContent : undefined,
          width: node.getBoundingClientRect().width, right: node.getBoundingClientRect().right,
          scroll: node.scrollWidth, client: node.clientWidth }));
        return { page: document.documentElement.scrollWidth > viewport, offenders };
      });
      assert.deepEqual(overflow, { page: false, offenders: [] }, `Overflow at ${width}px ${query}`);
      const heavy = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((node) =>
        [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim()) && Number(getComputedStyle(node).fontWeight) >= 600).map((node) => node.className));
      assert.deepEqual(heavy, [], `Heavy text at ${width}px`);
    }
    await open();
    for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
      await page.locator(`[data-metric="${metric}"]`).click();
      for (const entry of api.ringServices) {
        await arc(entry.service); await checkDisc(entry, metric);
      }
    }
    await open();
    if ([375, 1440].includes(width)) await page.screenshot({ path: new URL(width === 375 ? 'mobile.png' : 'desktop.png', shots).pathname, fullPage: true });
    await page.locator('#data-pill').click();
    await checkCopy();
    assert.equal(await page.locator('#data-panel').evaluate((node) => node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= window.innerWidth), true);
  }
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' }); await open();
  await checkAtmosphere();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');
  assert.equal(await page.locator('.card').first().evaluate((node) => getComputedStyle(node).borderRadius), '28px');
  pass('Three disc lines inside 85% radius, unclipped labels, every service/metric at 320–1440; no overflow; static atmosphere and day dots');
  assert.deepEqual(failures, [], 'Console warnings, errors or uncaught errors'); pass('No unexpected console output');
  console.log(`check:ui: ${passes.length} groups passed, 0 failed`);
} finally {
  await browser?.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
}
