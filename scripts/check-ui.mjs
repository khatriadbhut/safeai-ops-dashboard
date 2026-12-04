import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createServer } from '../src/server.js';
import { format, changeChip } from '../public/js/format.js';
import { chartScales } from '../public/js/chart.js';

let chromium;
try { ({ chromium } = await import('playwright')); }
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' && error.code !== 'MODULE_NOT_FOUND') throw error;
  console.log('SKIPPED: install Playwright (npx playwright install chromium) to run browser checks');
  process.exit(0);
}
const server = createServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const shots = new URL('../.codex-runs/shots/', import.meta.url);
await mkdir(shots, { recursive: true });
let browser;
const failures = [], passes = [];
const pass = (name) => { passes.push(name); console.log(`PASS: ${name}`); };
try {
  // Use downloaded Chromium by default; installed Chrome is also a Chromium browser.
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) {
    if (!error.message.includes("Executable doesn't exist")) throw error;
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  // Deliberately ignore abort in this test transport: the request ID must protect the rendered UI.
  await context.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input, options = {}) => originalFetch(input, String(input).startsWith('/api/view') ? { ...options, signal: undefined } : options);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) failures.push(message.text()); });
  const ready = () => page.waitForFunction(() => document.body.dataset.status === 'ready');
  const open = async (query = '') => { await page.goto(`${base}/${query}`); await ready(); };
  const headline = () => page.locator('h1').innerText();
  await open();
  const api = await (await fetch(`${base}/api/view`)).json();
  assert.equal(await headline(), 'search is getting worse.');
  assert.equal(await page.locator('.segment').count(), 8);
  assert.deepEqual(await page.locator('.segment').evaluateAll((nodes) => nodes.map((node) => node.dataset.service)), api.order);
  assert.deepEqual(await page.locator('.segment-name').allTextContents(), api.order);
  assert.deepEqual(await page.locator('.segment-value').allTextContents(), api.order.map((name) => {
    const service = api.ringServices.find((entry) => entry.service === name);
    return `${format('errorRate', service.period.errorRate)}${service.latestStatus === 'worse' ? ' ↑' : ''}`;
  }));
  await page.screenshot({ path: new URL('desktop.png', shots).pathname, fullPage: true });
  pass('Default headline; eight full names and values in API ring order');

  await page.locator('.segment[data-service="search"]').click();
  await page.waitForFunction(() => document.querySelector('.centre-service')?.textContent === 'search');
  assert.equal(new URL(page.url()).searchParams.get('service'), 'search');
  assert.equal(await page.locator('#find').inputValue(), 'search');
  assert.equal(await page.locator('#chart path[data-service]').count(), 1);
  assert.match(await page.locator('#chart').textContent(), /normal/);
  assert.equal(await page.locator('.segment[aria-disabled="false"]').count(), 8);
  assert.equal(await page.locator('.segment.filtered').count(), 0);
  assert.ok((await page.locator('.segment').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).opacity))).every((opacity) => opacity === '1'));
  await page.locator('.segment[data-service="reports"]').click();
  await page.waitForFunction(() => document.querySelector('.centre-service')?.textContent === 'reports');
  assert.equal(new URL(page.url()).searchParams.get('service'), 'reports');
  assert.equal(await page.locator('#find').inputValue(), 'reports');
  assert.equal(await page.locator('.segment[aria-disabled="false"]').count(), 8);
  await page.getByRole('button', { name: 'Show all services', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.centre-service'));
  assert.equal(new URL(page.url()).searchParams.has('service'), false);
  pass('Selection keeps all eight segments enabled; one click switches services; centre returns');

  await page.locator('#find').fill('ap-south');
  await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 2);
  assert.deepEqual(await page.locator('.segment').evaluateAll((nodes) => nodes.map((node) => node.dataset.service)), api.order);
  assert.ok((await page.locator('.segment.filtered').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).opacity))).every((opacity) => opacity === '0.28'));
  assert.ok((await page.locator('.segment.filtered').evaluateAll((nodes) => nodes.map((node) =>
    node.getAttribute('aria-disabled') === 'true' && node.getAttribute('tabindex') === '-1' && getComputedStyle(node).pointerEvents === 'none'))).every(Boolean));
  await page.getByRole('button', { name: 'Clear filter' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 0);
  await page.goBack();
  await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 2);
  assert.equal(await page.locator('#find').inputValue(), 'ap-south');
  await page.goForward();
  await page.waitForFunction(() => document.querySelectorAll('.segment.filtered').length === 0);
  assert.equal(await page.locator('#find').inputValue(), '');
  const oldValues = await page.locator('.segment-value').allTextContents();
  await page.locator('[role="tab"][data-metric="p95Ms"]').click();
  assert.equal(new URL(page.url()).searchParams.get('metric'), 'p95Ms');
  assert.notDeepEqual(await page.locator('.segment-value').allTextContents(), oldValues);
  assert.match(await page.locator('#trend-chart').getAttribute('aria-label'), /p95/);
  assert.match(await page.locator('.end-label').textContent(), /search 1\.4 s/);
  pass('Region filter dims two segments; metric changes ring and per-service chart');

  await page.goBack();
  await page.waitForFunction(() => document.querySelector('[data-metric="errorRate"]').getAttribute('aria-selected') === 'true');
  await page.goForward();
  await page.waitForFunction(() => document.querySelector('[data-metric="p95Ms"]').getAttribute('aria-selected') === 'true');
  assert.equal(new URL(page.url()).searchParams.get('metric'), 'p95Ms');
  pass('Back/Forward restores metric, filter and chart state');

  const delayed = async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.fulfill({ response });
  };
  await page.route('**/api/view?**', delayed);
  const band = page.getByRole('slider', { name: 'Selected period' });
  await band.focus();
  const bandHandle = await band.elementHandle();
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('band')), true);
    assert.equal(new URL(page.url()).searchParams.get('to'), `2026-10-${29 - step}`);
    // Let at least one refresh arrive while the same band remains focused.
    await page.waitForTimeout(210);
  }
  await page.waitForFunction(() => document.querySelector('.scope')?.textContent.includes('19–25 Oct'));
  assert.equal(await bandHandle.evaluate((node) => node === document.activeElement && node.isConnected), true);
  assert.equal(await band.getAttribute('aria-valuetext'), '19 to 25 October');
  await page.unroute('**/api/view?**', delayed);
  pass('Five delayed keyboard moves retain the original focused band and end five days earlier');

  await open();
  const bandGeometry = () => page.locator('.band-rect').evaluate((node) =>
    ['x', 'y', 'width', 'height'].map((attribute) => node.getAttribute(attribute)));
  const defaultBand = await bandGeometry();
  await open('?from=2026-10-15&to=2026-10-21');
  assert.equal(await band.getAttribute('aria-valuetext'), '15 to 21 October');
  let releaseReset, resetDelivered = false;
  const resetGate = new Promise((resolve) => { releaseReset = resolve; });
  const delayReset = async (route) => {
    try {
      if (route.request().failure()) return;
      const response = await route.fetch();
      await resetGate;
      if (route.request().failure()) return;
      await route.fulfill({ response });
      resetDelivered = true;
    } catch (error) {
      // Reset can abort a request while its response is held at the gate.
      if (!route.request().failure() && !/aborted|Route is already handled/i.test(error.message)) throw error;
    }
  };
  await page.route('**/api/view*', delayReset);
  try {
    const resetStarted = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/view");
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    // The API request has started, but its response cannot arrive until the gate opens.
    await resetStarted;
    assert.equal(resetDelivered, false);
    assert.equal(new URL(page.url()).searchParams.has('from'), false);
    assert.equal(new URL(page.url()).searchParams.has('to'), false);
    assert.equal(await band.getAttribute('aria-valuetext'), '24 to 30 October');
    assert.deepEqual(await bandGeometry(), defaultBand);
    assert.match(await page.locator('.scope').textContent(), /15–21 Oct/);
    releaseReset();
    await page.waitForFunction(() => document.querySelector('.scope')?.textContent.includes('24–30 Oct'));
    assert.deepEqual(await bandGeometry(), defaultBand);
  } finally {
    releaseReset();
    await page.unroute('**/api/view*', delayReset);
  }
  pass('Reset moves the band to the dataset default before the delayed API response arrives');

  let oldReleased;
  const oldDone = new Promise((resolve) => { oldReleased = resolve; });
  const outOfOrder = async (route) => {
    const response = await route.fetch();
    const q = new URL(route.request().url()).searchParams.get('q');
    if (q === 'search') await new Promise((resolve) => setTimeout(resolve, 650));
    await route.fulfill({ response });
    if (q === 'search') oldReleased();
  };
  await page.route('**/api/view?**', outOfOrder);
  const oldStarted = page.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === 'search');
  await page.locator('#find').fill('search'); await oldStarted;
  await page.locator('#find').fill('reports');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'All 1 services are steady.');
  await oldDone;
  await page.waitForTimeout(100);
  assert.equal(await headline(), 'All 1 services are steady.');
  assert.equal(await page.locator('.segment:not(.filtered)').getAttribute('data-service'), 'reports');
  await page.unroute('**/api/view?**', outOfOrder);
  pass('Slower older response cannot overwrite the newer filter, even when abort is ignored');

  const checkChips = async (query) => {
    await open(query);
    const data = await (await fetch(`${base}/api/view${query}`)).json();
    for (const metric of ['errorRate', 'p95Ms', 'costPerDay']) {
      const coverage = data.summary.comparisonCoverage[metric];
      const chip = page.locator(`[data-metric="${metric}"] .chip`);
      assert.equal(await chip.textContent(), data.summary.previous ?
        changeChip(metric, data.summary.period[metric], data.summary.previous[metric], coverage.comparable) : 'no earlier week');
      assert.doesNotMatch(await chip.textContent(), /gap|\d+ of \d+ days/);
    }
    const geometry = await page.locator('#numbers [role="tab"]').evaluateAll((tabs) => tabs.map((tab) => {
      const positions = ['.metric-label', '.metric-value', '.chip'].map((selector) => tab.querySelector(selector).getBoundingClientRect().top);
      const chip = tab.querySelector('.chip'), range = document.createRange();
      range.selectNodeContents(chip);
      const column = tab.getBoundingClientRect(), text = range.getBoundingClientRect(), box = chip.getBoundingClientRect();
      const label = tab.querySelector('.metric-label').getBoundingClientRect(), value = tab.querySelector('.metric-value').getBoundingClientRect();
      const centre = (rect) => (rect.top + rect.bottom) / 2;
      const rule = getComputedStyle(tab, '::after');
      return { positions, row: column.toJSON(), nowrap: getComputedStyle(chip).whiteSpace === 'nowrap', lines: range.getClientRects().length,
        fits: box.left >= column.left && box.right <= column.right + 1 && text.right <= column.right + 1 && chip.scrollWidth <= chip.clientWidth + 1,
        rowFits: [label, value, box, text].every((rect) => rect.left >= column.left && rect.right <= column.right + 1 && rect.top >= column.top && rect.bottom <= column.bottom + 1) && tab.scrollWidth <= tab.clientWidth + 1,
        rowAligned: label.right <= value.left && value.right <= box.left && Math.abs(box.right - column.right) < 1 &&
          [label, value, box].every((rect) => Math.abs(centre(rect) - centre(column)) < 1),
        hairline: getComputedStyle(tab).borderTopWidth === '1px',
        leftRule: rule.width === '2px' && rule.left === '0px' && rule.top === '0px' && rule.bottom === '0px' && rule.backgroundColor === getComputedStyle(tab).color };
    }));
    assert.ok(geometry.every((tab) => tab.nowrap && tab.lines === 1), `Chip wrapping at ${page.viewportSize().width}px: ${query}`);
    assert.ok(geometry.every((tab) => tab.fits), `Chip overflow at ${page.viewportSize().width}px: ${query}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Overflow at ${page.viewportSize().width}px: ${query}`);
    if (page.viewportSize().width < 520) {
      const tablist = await page.locator('#numbers [role="tablist"]').boundingBox();
      assert.ok(geometry.every((tab, index) => tab.row.height >= 56 && Math.abs(tab.row.left - tablist.x) < 1 &&
        Math.abs(tab.row.width - tablist.width) < 1 && (index === 0 || Math.abs(tab.row.top - geometry[index - 1].row.bottom) < 1)), 'Tabs must stack as full-width rows');
      assert.ok(geometry.every((tab) => tab.rowFits && tab.rowAligned), `Row content does not fit or align at ${page.viewportSize().width}px: ${query}`);
      assert.ok(geometry.slice(1).every((tab) => tab.hairline), 'Rows must have hairline separators');
      assert.ok(geometry[0].leftRule, 'Selected row must have a left rule');
    } else {
      for (let row = 0; row < 3; row += 1) {
        assert.ok(geometry.every((tab) => Math.abs(tab.positions[row] - geometry[0].positions[row]) < 1), `Number row ${row} misaligned at ${page.viewportSize().width}px`);
      }
    }
    const note = page.locator('#numbers .comparison-note');
    if (!query || query === '?service=web-gateway') {
      assert.equal(await note.isVisible(), true);
      assert.equal(await note.textContent(), '◆ web-gateway has no data for 19 Oct, so its comparison uses 6 of 7 days.');
      assert.equal(await note.evaluate((node) => {
        const tabs = node.previousElementSibling;
        return tabs.getAttribute('role') === 'tablist' &&
          Math.abs(node.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom - 12) < 1 &&
          getComputedStyle(node).fontSize === '13px' &&
          getComputedStyle(node).color === getComputedStyle(document.querySelector('.metric-label')).color &&
          getComputedStyle(node.querySelector('.comparison-marker')).color !== getComputedStyle(node).color;
      }), true);
    } else if (query === '?service=auth-api&from=2026-10-15&to=2026-10-21') {
      assert.equal(await note.isVisible(), true);
      assert.equal(await note.textContent(), '◆ auth-api has no p95 for 15 Oct, so its p95 comparison uses 6 of 7 days.');
    } else {
      assert.equal(await note.isVisible(), false);
    }
  };
  for (const width of [320, 360, 375, 519, 520, 960, 1440]) {
    await page.setViewportSize({ width, height: width < 960 ? 812 : 900 });
    await checkChips('');
    await checkChips('?service=web-gateway');
    await checkChips('?service=auth-api&from=2026-10-15&to=2026-10-21');
    await checkChips('?service=search');
    await checkChips('?from=2026-10-01&to=2026-10-07');
    if (width < 520) {
      await page.locator('[data-metric="errorRate"]').focus();
      for (const [key, metric] of [['ArrowDown', 'p95Ms'], ['ArrowRight', 'costPerDay'], ['ArrowDown', 'errorRate'], ['ArrowUp', 'costPerDay'], ['ArrowLeft', 'p95Ms'], ['ArrowUp', 'errorRate']]) {
        await page.keyboard.press(key);
        assert.equal(await page.locator('[role="tab"][aria-selected="true"]').getAttribute('data-metric'), metric);
        assert.equal(await page.locator('[role="tab"][tabindex="0"]').evaluate((node) => node === document.activeElement), true);
        assert.equal(new URL(page.url()).searchParams.get('metric') || 'errorRate', metric);
      }
    }
  }
  pass('Below 520px tabs stack with fitting inline chips and four-arrow navigation; wider columns align; shared gap note follows the tablist');

  await page.setViewportSize({ width: 375, height: 812 }); await open();
  const pairs = await page.locator('.reason-pair').evaluateAll((nodes) => nodes.map((node) => {
    const range = document.createRange(); range.selectNodeContents(node);
    return { text: node.textContent, nowrap: getComputedStyle(node).whiteSpace === 'nowrap',
      tops: [...range.getClientRects()].map((rect) => rect.top) };
  }));
  assert.deepEqual(pairs.map((pair) => pair.text), ['errors 0.84% → 2.70%', 'p95 336 ms → 1.1 s']);
  assert.ok(pairs.every((pair) => pair.nowrap && pair.tops.every((top) => Math.abs(top - pair.tops[0]) < 1)));
  pass('At 375px each complete reason pair stays on one line');

  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: width < 960 ? 812 : 900 });
    for (const query of ['', '?service=search']) {
      await open(query);
      const data = await (await fetch(`${base}/api/view${query}`)).json();
      const chart = page.locator('#trend-chart');
      await chart.scrollIntoViewIfNeeded();
      const box = await chart.boundingBox();
      const maximum = Math.max(...data.services.flatMap((service) => service.days.map((day) => day.errorRate ?? 0)));
      const scales = chartScales(box.width, box.height, 30, maximum);
      // Low and high values exercise both vertical edges; first/last days exercise the horizontal flip.
      for (const index of [0, 29]) {
        const x = scales.x(index), highest = Math.max(...data.services.map((service) => service.days[index].errorRate ?? 0));
        const y = scales.y(highest);
        await page.mouse.move(box.x + x + (index === 0 ? 1 : -1), box.y + y);
        const tooltip = page.locator('.tooltip'); await tooltip.waitFor({ state: 'visible' });
        const tip = await tooltip.boundingBox();
        const point = { x: box.x + x, y: box.y + y };
        assert.equal(point.x >= tip.x && point.x <= tip.x + tip.width && point.y >= tip.y && point.y <= tip.y + tip.height, false, `Tooltip covers hovered point: ${width}px ${query} day ${index + 1}`);
        const expectedTop = y - scales.top > scales.bottom - y ? scales.top : scales.bottom - tip.height;
        assert.ok(Math.abs(tip.y - box.y - expectedTop) < 1, 'Tooltip must use the farther vertical edge');
        assert.ok(tip.x >= box.x && tip.x + tip.width <= box.x + box.width + 1, 'Tooltip stays inside horizontally');
        if (width === 1440) assert.ok(index === 0 ? tip.x > point.x : tip.x + tip.width < point.x, 'Tooltip flips across the crosshair');
      }
    }
  }
  pass('Fleet and single-service tooltips use the farther edge, avoid hovered points and flip horizontally');

  await open('?q=xyz');
  assert.equal(await page.locator('.scope').textContent(), 'No match · 24–30 Oct');
  assert.equal(await headline(), 'No service or region matches “xyz”.');
  assert.deepEqual(await page.locator('.metric-value').allTextContents(), ['—', '—', '—']);
  assert.equal(await page.locator('.chip').count(), 0);
  assert.equal(await page.locator('#numbers .comparison-note').isVisible(), false);
  assert.equal(await page.locator('.segment.filtered').count(), 8);
  assert.equal(await page.locator('#chart path[data-service]').count(), 0);
  await page.locator('#find').fill('');
  await page.waitForFunction(() => document.querySelectorAll('.chip').length === 3);
  pass('No match has its own scope, unavailable values, empty chart and no chips; clearing restores chips');

  await open();
  await page.locator('#footer summary').click();
  assert.equal(await page.locator('.issue').count(), 6);
  assert.equal(await page.locator('#footer summary').textContent(), '6 data issues handled');
  for (const width of [320, 375, 960, 1440]) {
    await page.setViewportSize({ width, height: width < 960 ? 812 : 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Overflow at ${width}`);
  }
  pass('Six footer issues; no horizontal overflow at 320/375/960/1440');

  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport); await open();
      assert.equal(await headline(), 'search is getting worse.');
      assert.equal(await page.locator('.segment').count(), 8);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (colorScheme === 'light' && viewport.width === 375) await page.screenshot({ path: new URL('mobile.png', shots).pathname, fullPage: true });
      if (colorScheme === 'dark' && viewport.width === 1440) await page.screenshot({ path: new URL('dark.png', shots).pathname, fullPage: true });
    }
  }
  pass('Desktop and mobile in light and dark; screenshots saved');
  assert.deepEqual(failures, [], 'Console errors, warnings or uncaught errors');
  pass('No console errors or warnings');
  console.log(`check:ui: ${passes.length} groups passed, 0 failed`);
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
