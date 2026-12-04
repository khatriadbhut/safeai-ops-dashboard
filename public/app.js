const $ = (selector) => document.querySelector(selector);
const SVG = 'http://www.w3.org/2000/svg';
const metrics = { errorRate: 'Errors', p95Ms: 'p95', costUsd: 'Cost' };
let state = readState();
let data;
let pending;
let requestNumber = 0;
let drag;
let filterTimer;
let rangeChanged = Boolean(state.from || state.to);

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== null && value !== undefined) node.setAttribute(key, String(value));
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

function svgElement(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

function readState() {
  const params = new URLSearchParams(location.search);
  const sort = params.get('sort') || 'errorRate-desc';
  return {
    q: params.get('q') || '', from: params.get('from') || '', to: params.get('to') || '',
    sort: /^(errorRate|p95Ms|costUsd)-(asc|desc)$/.test(sort) ? sort : 'errorRate-desc',
    expanded: params.get('expanded') || '',
  };
}

function writeState() {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state)) {
    if (value && !(key === 'sort' && value === 'errorRate-desc')) params.set(key, value);
  }
  const query = params.toString();
  const next = `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
  if (`${location.pathname}${location.search}${location.hash}` !== next) history.pushState(null, '', next);
}

function dateLabel(date) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
}

function rangeLabel(period) {
  if (period.from === period.to) return dateLabel(period.from);
  return `${dateLabel(period.from)}–${dateLabel(period.to)}`;
}

function format(metric, value) {
  if (value === null || value === undefined) return 'unavailable';
  if (metric === 'errorRate') return `${(value * 100).toFixed(2)}%`;
  if (metric === 'p95Ms') return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

function reasonText(reason) {
  const name = reason.metric === 'errorRate' ? 'errors' : 'p95';
  return `${name} ${format(reason.metric, reason.before)} → ${format(reason.metric, reason.after)}`;
}

function focusService(service) {
  clearTimeout(filterTimer);
  state = { ...state, q: service, expanded: service };
  writeState();
  renderFind();
  loadView({ focusRow: service });
}

function serviceLink(service) {
  const params = new URLSearchParams(location.search);
  params.set('q', service);
  params.set('expanded', service);
  const link = element('a', { href: `?${params}` }, service);
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    focusService(service);
  });
  return link;
}

function renderRing(loading = false) {
  const services = data?.services || [];
  const flagged = services.filter((service) => service.status === 'worse');
  const insufficient = services.filter((service) => service.status === 'insufficient').length;
  const assessed = services.length - insufficient;
  const holder = element(!loading && flagged.length ? 'button' : 'span', {
    class: 'ring-status', ...(!loading && flagged.length ? {
      type: 'button', 'aria-label': `${flagged.length} of ${services.length} services in view need action${insufficient ? `; ${insufficient} unassessed` : ''}. Focus ${flagged[0].service}.`,
    } : {}),
  });
  const ring = svgElement('svg', { viewBox: '0 0 14 14', class: 'ring', 'aria-hidden': 'true' },
    svgElement('circle', { cx: 7, cy: 7, r: 6, class: 'ring-track' }));
  if (loading) {
    ring.append(svgElement('circle', { cx: 7, cy: 7, r: 6, class: 'ring-arc', 'stroke-dasharray': '12 38' }));
  } else {
    const circumference = 2 * Math.PI * 6;
    services.forEach((service, index) => {
      const size = circumference / services.length;
      const segment = svgElement('circle', {
        cx: 7, cy: 7, r: 6, stroke: service.status === 'worse' ? 'var(--red)' : service.status === 'insufficient' ? 'var(--track)' : 'var(--steady)',
        'stroke-dasharray': `${Math.max(.1, size - 2)} ${circumference - Math.max(.1, size - 2)}`,
        transform: `rotate(${index * 360 / services.length - 90} 7 7)`,
      });
      if (service.status === 'worse') segment.addEventListener('click', (event) => {
        event.stopPropagation();
        focusService(service.service);
      });
      ring.append(segment);
    });
    if (flagged.length) holder.addEventListener('click', () => focusService(flagged[0].service));
  }
  holder.append(ring, loading ? 'Loading' : flagged.length ? `${flagged.length} needs action`
    : !services.length ? 'No services' : !assessed ? 'Not assessed' : insufficient ? 'Partly assessed' : 'All steady');
  if (!loading) holder.append(' in view');
  return holder;
}

function changedPeriod() {
  if (!data) return false;
  const defaultStart = data.services[0]?.days.at(-7)?.date || shiftDate(data.dataRange.to, -6);
  return data.period.from !== defaultStart || data.period.to !== data.dataRange.to;
}

function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

function coverageText() {
  const notes = [];
  for (const service of data.services) {
    for (const [name, window, summary] of [['period', data.period, service.period], ['previous', data.previous, service.previous]]) {
      if (!window) continue;
      if (summary.days < window.days) notes.push(`${service.service}: ${summary.days} of ${window.days} days (${name})`);
      const days = service.days.filter((day) => day.date >= window.from && day.date <= window.to && day.requests !== null);
      const absent = Object.entries(metrics).filter(([metric]) => days.some((day) => day[metric] === null))
        .map(([metric, label]) => label === 'Errors' ? 'error rate' : metric === 'costUsd' ? 'cost' : 'p95');
      if (absent.length) notes.push(`${service.service}: missing ${absent.join(' and ')} values (${name})`);
    }
  }
  return notes.length ? ` (${notes.join('; ')}).` : '';
}

function spendChange(current, previous) {
  if (current === null || previous === null) return 'comparison unavailable';
  if (previous === 0) return current === 0 ? 'unchanged per day' : `was ${format('costUsd', previous)}/day`;
  const change = (current / previous - 1) * 100;
  return `${change > 0 ? '+' : ''}${change.toFixed(0)}% per day`;
}

function costDays(service, period) {
  return service.days.filter((day) => day.date >= period.from && day.date <= period.to && day.costUsd !== null).length;
}

function renderSentence() {
  const line = element('p', { class: 'alert-line' }, renderRing(), 'Fleet: ');
  if (!data.alerts.length) {
    line.append(`All services steady as of ${dateLabel(data.asOf)}.`);
  } else {
    data.alerts.forEach((alert, index) => {
      if (index) line.append(' ');
      line.append(serviceLink(alert.service), ` is getting worse as of ${dateLabel(data.asOf)}`,
        alert.onset ? `, since ${dateLabel(alert.onset)}` : '', `: ${alert.reasons.map(reasonText).join(', ')}.`);
    });
  }
  const { summary, period, previous } = data;
  const numbers = element('p', { class: 'numbers-line' }, `${rangeLabel(period)} · `);
  if (!changedPeriod() && !rangeChanged) numbers.append('drag the bar to change · ');
  if (changedPeriod()) {
    const reset = element('button', { class: 'link', type: 'button' }, 'reset');
    reset.addEventListener('click', () => {
      state.from = '';
      state.to = '';
      writeState();
      loadView();
    });
    numbers.append(reset, ' · ');
  }
  if (summary.assessedServices) {
    numbers.append(element('strong', {}, `${summary.needAction} of ${summary.assessedServices}`),
      summary.insufficientServices ? ' assessed services need action' : ' services need action');
  }
  if (summary.insufficientServices) numbers.append(`${summary.assessedServices ? ' · ' : ''}${summary.insufficientServices} unassessed (too few days)`);
  if (!summary.servicesInView) numbers.append('No services in view');
  const reportedCostDays = data.services.reduce((total, service) => total + costDays(service, period), 0);
  const partialSpend = data.services.some((service) => costDays(service, period) < period.days);
  numbers.append(' · error rate ', element('strong', {}, format('errorRate', summary.errorRate)),
    previous ? ` (was ${format('errorRate', summary.previousErrorRate)})` : '', partialSpend ? ' · partial spend ' : ' · spend ',
    element('strong', {}, format('costUsd', data.services.length && !reportedCostDays ? null : summary.costUsd)));
  if (!previous) numbers.append(` · no full ${period.days}-day comparison window`);
  else if (summary.costComparisonComplete === false) numbers.append(` (comparison unavailable: ${summary.costComparisonServices} of ${summary.servicesInView} services have costs in both periods)`);
  else numbers.append(` (${spendChange(summary.costPerDay, summary.previousCostPerDay)})`);
  numbers.append(coverageText());
  $('#sentence').replaceChildren(line, numbers);
}

function clearFilter() {
  clearTimeout(filterTimer);
  state.q = '';
  state.expanded = '';
  writeState();
  renderFind();
  $('#find-input').focus();
  loadView();
}

function renderFind() {
  const label = element('label', { class: 'sr-only', for: 'find-input' }, 'Filter by service or region');
  const input = element('input', { id: 'find-input', type: 'text', placeholder: 'Filter by service or region', autocomplete: 'off', value: state.q });
  const clear = element('button', { type: 'button', class: 'clear', 'aria-label': 'Clear filter', hidden: state.q ? null : '' }, '×');
  clear.addEventListener('click', clearFilter);
  input.addEventListener('input', () => {
    pending?.abort();
    requestNumber++;
    state.q = input.value;
    state.expanded = '';
    clear.hidden = !state.q;
    clearTimeout(filterTimer);
    renderLoading();
    filterTimer = setTimeout(() => { writeState(); loadView(); }, 180);
  });
  $('#find').replaceChildren(label, input, clear);
}

function dayDates() {
  const dates = [];
  for (let date = data.dataRange.from; date <= data.dataRange.to; date = shiftDate(date, 1)) dates.push(date);
  return dates;
}

function weekend(date) {
  return [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
}

function periodIndexes() {
  const dates = dayDates();
  return [dates.indexOf(data.period.from), dates.indexOf(data.period.to)];
}

function renderTimeline() {
  const dates = dayDates();
  const axis = element('div', { class: 'axis', style: `--day-count:${dates.length}` });
  const days = element('div', { class: 'axis-days', 'aria-hidden': 'true' });
  dates.forEach((date, index) => days.append(element('span', { class: `axis-day${weekend(date) ? ' weekend' : ''}` },
    index % 7 === 0 ? element('span', { class: 'axis-label' }, dateLabel(date)) : null)));
  const band = element('div', {
    class: 'band', role: 'group', tabindex: '0',
    'aria-label': `Period ${rangeLabel(data.period)}. Left or right moves one day; Shift and arrow changes length.`,
    'aria-keyshortcuts': 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight',
  }, element('span', { class: 'handle handle-start', 'data-handle': 'start', 'aria-hidden': 'true' }),
  element('span', { class: 'handle handle-end', 'data-handle': 'end', 'aria-hidden': 'true' }));
  axis.append(days, band);
  paintBand(band, ...periodIndexes(), dates.length);
  axis.addEventListener('pointerdown', beginDrag);
  axis.addEventListener('pointermove', moveDrag);
  axis.addEventListener('pointerup', finishDrag);
  axis.addEventListener('pointercancel', cancelDrag);
  band.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    let [start, end] = periodIndexes();
    if (event.shiftKey) end = Math.max(start, Math.min(dates.length - 1, end + delta));
    else {
      const move = Math.max(-start, Math.min(dates.length - 1 - end, delta));
      start += move;
      end += move;
    }
    setPeriod(start, end, true);
  });
  return axis;
}

function paintBand(band, start, end, count) {
  band.style.left = `${start / count * 100}%`;
  band.style.width = `${(end - start + 1) / count * 100}%`;
}

function axisIndex(axis, x) {
  const rect = axis.getBoundingClientRect();
  return Math.max(0, Math.min(dayDates().length - 1, Math.floor((x - rect.left) / rect.width * dayDates().length)));
}

function beginDrag(event) {
  if (event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  const axis = event.currentTarget;
  const anchor = axisIndex(axis, event.clientX);
  const [start, end] = periodIndexes();
  const mode = event.target.dataset.handle || (event.target.closest('.band') ? 'move' : 'draw');
  drag = { axis, id: event.pointerId, anchor, start, end, next: [start, end], mode };
  axis.setPointerCapture(event.pointerId);
  axis.querySelector('.band').focus();
  moveDrag(event);
}

function moveDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  const index = axisIndex(drag.axis, event.clientX);
  let { start, end } = drag;
  if (drag.mode === 'move') {
    const delta = Math.max(-start, Math.min(dayDates().length - 1 - end, index - drag.anchor));
    start += delta;
    end += delta;
  } else if (drag.mode === 'start') start = Math.min(index, end);
  else if (drag.mode === 'end') end = Math.max(index, start);
  else { start = Math.min(index, drag.anchor); end = Math.max(index, drag.anchor); }
  drag.next = [start, end];
  const band = drag.axis.querySelector('.band');
  paintBand(band, start, end, dayDates().length);
  band.setAttribute('aria-label', `Period ${dateLabel(dayDates()[start])}–${dateLabel(dayDates()[end])}`);
}

function finishDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  const next = drag.next;
  drag.axis.releasePointerCapture(drag.id);
  drag = null;
  setPeriod(...next, true);
}

function cancelDrag() {
  if (drag) {
    const band = drag.axis.querySelector('.band');
    paintBand(band, drag.start, drag.end, dayDates().length);
    band.setAttribute('aria-label', `Period ${rangeLabel(data.period)}. Left or right moves one day; Shift and arrow changes length.`);
  }
  drag = null;
}

function setPeriod(start, end, focusBand = false) {
  rangeChanged = true;
  const dates = dayDates();
  state.from = dates[start];
  state.to = dates[end];
  writeState();
  loadView({ focusBand });
}

function metricChange(service, metric) {
  const current = service.period[metric];
  const previous = service.previous?.[metric];
  if (!service.previous) return `no full ${data.period.days}-day comparison window`;
  if (current === null || previous === null) return 'unavailable';
  if (metric === 'costUsd') {
    const before = service.previous.costPerDay;
    const after = service.period.costPerDay;
    if (before === null || after === null) return 'unavailable';
    return before === after ? '→ same/day' : `${after > before ? '↑' : '↓'} ${format(metric, before)}/day`;
  }
  return current === previous ? '→ same' : `${current > previous ? '↑' : '↓'} ${format(metric, previous)}`;
}

function metricDisplay(service, metric) {
  const value = metric === 'costUsd' && service.period.costPerDay === null ? null : service.period[metric];
  const partial = metric === 'costUsd' && value !== null && costDays(service, data.period) < data.period.days;
  return element('span', {}, `${partial ? 'partial ' : ''}${format(metric, value)}`,
    element('span', { class: 'change' }, metricChange(service, metric)));
}

function cellIssues(service, date) {
  return data.issues.filter((issue) => issue.cell.service === service && issue.cell.date === date);
}

function renderCell(service, day) {
  const [metric] = state.sort.split('-');
  const value = day[metric];
  const normal = service.baseline[metric];
  const heat = value === null || normal === null ? 0 : Math.min(1, Math.max(0, (value - normal) / Math.max(normal, metric === 'errorRate' ? .002 : 1)));
  const notes = cellIssues(service.service, day.date);
  const text = `${service.service}, ${dateLabel(day.date)}: ${day.requests === null ? 'missing day' : `${day.requests.toLocaleString('en-US')} requests, ${format('errorRate', day.errorRate)} errors, p95 ${format('p95Ms', day.p95Ms)}, ${format('costUsd', day.costUsd)}`}${notes.map((issue) => ` · ${issue.message} ${issue.action}`).join('')}`;
  const svg = svgElement('svg', { viewBox: '0 0 12 28', preserveAspectRatio: 'none', role: 'img', 'aria-label': text }, svgElement('title', {}, text));
  svg.append(svgElement('rect', {
    x: .8, y: 1, width: 10.4, height: 26,
    class: day.requests === null || value === null ? 'missing-cell' : 'cell-shade', style: `--heat:${heat * 100}%`,
  }));
  if (notes.length) svg.append(svgElement('path', { d: 'M8 1 L11 5 L8 9 L5 5 Z', class: 'issue-mark' }));
  return element('td', { class: `day-cell${weekend(day.date) ? ' weekend' : ''}` }, svg);
}

function sortServices() {
  const [metric, direction] = state.sort.split('-');
  return [...data.services].sort((a, b) => {
    const flagged = Number(b.status === 'worse') - Number(a.status === 'worse');
    if (flagged) return flagged;
    const left = a.period[metric];
    const right = b.period[metric];
    if (left === null || right === null) return left === right ? a.service.localeCompare(b.service) : left === null ? 1 : -1;
    return (direction === 'asc' ? left - right : right - left) || a.service.localeCompare(b.service);
  });
}

function toggleService(service) {
  if (state.expanded === service) clearFilter();
  else focusService(service);
}

function renderServiceRow(service) {
  const expanded = state.expanded === service.service;
  const row = element('tr', { class: 'service-row', tabindex: '0', 'aria-expanded': expanded, 'data-service': service.service,
    ...(expanded ? { 'aria-controls': `expanded-${service.service}` } : {}) });
  const name = element('th', { scope: 'row', class: 'service-label' }, element('span', { class: 'service-name' }, service.service),
    element('span', { class: 'region' }, service.region));
  if (service.status === 'worse') name.append(element('span', { class: 'status-word' }, '↑ needs action'));
  if (service.status === 'insufficient') name.append(element('span', { class: 'status-word unassessed', title: 'At least four days are needed in both the selected and previous periods to assess a trend.' }, 'too few days'));
  const mobile = element('span', { class: 'mobile-metrics' });
  for (const [metric, label] of Object.entries(metrics)) mobile.append(element('span', { style: 'display:block' }, `${label} `, metricDisplay(service, metric)));
  name.append(mobile);
  row.append(name, ...service.days.map((day) => renderCell(service, day)));
  for (const metric of Object.keys(metrics)) row.append(element('td', { class: 'metric-value' }, metricDisplay(service, metric)));
  row.addEventListener('click', () => toggleService(service.service));
  row.addEventListener('keydown', (event) => {
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); toggleService(service.service); }
  });
  return row;
}

function renderLineChart(service, metric) {
  const days = service.days;
  const values = days.map((day) => day[metric]).filter((value) => value !== null);
  const max = Math.max(...values, .000001) * 1.12;
  const width = days.length * 10;
  const y = (value) => 78 - value / max * 64;
  const svg = svgElement('svg', { class: 'line-chart', viewBox: `0 0 ${width} 90`, preserveAspectRatio: 'none', role: 'img',
    'aria-label': `${service.service} ${metrics[metric]}, ${rangeLabel(data.dataRange)}. Gaps indicate unavailable values. Range zero to ${format(metric, max)}.` });
  const [start, end] = periodIndexes();
  svg.append(svgElement('rect', { x: start * 10, y: 4, width: (end - start + 1) * 10, height: 80, class: 'chart-band' }));
  const normal = service.baseline[metric];
  if (normal !== null) svg.append(svgElement('line', { x1: 0, x2: width, y1: y(normal), y2: y(normal), class: 'chart-baseline' }));
  let path = '';
  let connected = false;
  days.forEach((day, index) => {
    if (day[metric] === null) { connected = false; return; }
    const x = index * 10 + 5;
    path += `${connected ? 'L' : 'M'}${x},${y(day[metric])} `;
    connected = true;
    svg.append(svgElement('circle', { cx: x, cy: y(day[metric]), r: 1.4, class: 'chart-point' },
      svgElement('title', {}, `${dateLabel(day.date)}: ${format(metric, day[metric])}`)));
  });
  svg.append(svgElement('path', { d: path, class: 'chart-line' }));
  return svg;
}

function noteLine(issue) {
  return element('p', { class: 'note' }, element('span', { class: 'note-mark', 'aria-hidden': 'true' }, '◆ '),
    `${issue.service || 'Source'}${issue.date ? ` · ${dateLabel(issue.date)}` : ''} · ${issue.message} ${issue.action}`);
}

function renderExpandedRow(service) {
  const row = element('tr', { id: `expanded-${service.service}` });
  const labels = element('td', { class: 'chart-labels' });
  for (const metric of ['errorRate', 'p95Ms']) labels.append(element('div', { class: 'chart-label' },
    `${metrics[metric]} · daily`, element('span', {}, `normal ${format(metric, service.baseline[metric])}`)));
  row.append(labels, element('td', { colspan: service.days.length, class: 'charts' },
    renderLineChart(service, 'errorRate'), renderLineChart(service, 'p95Ms')), element('td', { colspan: 3, class: 'chart-end' }));
  const notes = data.issues.filter((issue) => issue.cell.service === service.service || issue.service === service.service);
  const noteRow = element('tr', {}, element('td', { colspan: service.days.length + 4, class: 'service-notes' },
    ...(notes.length ? notes.map(noteLine) : [element('p', { class: 'muted' }, 'No data issues for this service.')])));
  return [row, noteRow];
}

function renderMatrix() {
  const count = dayDates().length;
  const table = element('table', { 'aria-label': 'Daily service health and period metrics' });
  table.append(element('colgroup', {}, element('col', { class: 'service-col' }), element('col', { span: count }),
    ...Array.from({ length: 3 }, () => element('col', { class: 'metric-col' }))));
  const headings = element('tr', {}, element('th', { scope: 'col', class: 'service-heading' }, 'Service · region'),
    element('th', { colspan: count, scope: 'colgroup', class: 'axis-heading' }, renderTimeline()));
  for (const [metric, label] of Object.entries(metrics)) {
    const active = state.sort.startsWith(`${metric}-`);
    const asc = state.sort.endsWith('-asc');
    const button = element('button', { type: 'button', 'aria-label': `Sort by ${label}${active ? `, currently ${asc ? 'ascending' : 'descending'}` : ''}` }, `${label}${active ? asc ? ' ▴' : ' ▾' : ''}`);
    button.addEventListener('click', () => {
      state.sort = `${metric}-${active && !asc ? 'asc' : 'desc'}`;
      writeState();
      renderMatrix();
      $(`.metric-head[data-metric="${metric}"] button`).focus();
    });
    headings.append(element('th', { scope: 'col', class: 'metric-head', 'data-metric': metric,
      'aria-sort': active ? asc ? 'ascending' : 'descending' : 'none' }, button));
  }
  table.append(element('thead', {}, headings));
  const body = element('tbody');
  for (const service of sortServices()) {
    body.append(renderServiceRow(service));
    if (state.expanded === service.service) body.append(...renderExpandedRow(service));
  }
  if (!data.services.length) body.append(element('tr', {}, element('td', { colspan: count + 4, class: 'muted empty' }, `No service or region matches '${state.q}'`)));
  table.append(body);
  $('#matrix').replaceChildren(table);
}

function renderDetails() {
  const open = $('#issues details')?.open || false;
  const details = element('details', {}, element('summary', {}, `${data.issues.length} data issues handled`), ...data.issues.map(noteLine));
  details.open = open;
  $('#issues').replaceChildren(details);
}

function renderLoading() {
  $('#sentence').replaceChildren(element('p', { class: 'alert-line' }, renderRing(true)));
  $('#workspace').hidden = false;
  $('#caption').hidden = true;
  $('#issues').hidden = true;
  const table = element('table', { 'aria-hidden': 'true' });
  const body = element('tbody');
  for (let row = 0; row < 8; row++) body.append(element('tr', { class: 'skeleton' },
    ...Array.from({ length: 4 }, () => element('td', {}, element('span')))));
  table.append(body);
  $('#matrix').replaceChildren(table);
  $('#matrix').setAttribute('aria-busy', 'true');
}

function renderError(message, status) {
  $('#workspace').hidden = true;
  const retry = element('button', { type: 'button', class: 'link' }, 'Retry');
  retry.addEventListener('click', () => loadView());
  const line = element('p', { class: 'alert-line' }, `Could not load service metrics: ${message} `, retry);
  if (status === 400 && (state.from || state.to)) {
    const reset = element('button', { type: 'button', class: 'link' }, 'Reset dates');
    reset.addEventListener('click', () => {
      state.from = '';
      state.to = '';
      writeState();
      loadView();
    });
    line.append(' · ', reset);
  }
  line.append('.');
  $('#sentence').replaceChildren(line);
}

async function loadView({ focusRow = '', focusBand = false } = {}) {
  clearTimeout(filterTimer);
  pending?.abort();
  pending = new AbortController();
  const number = ++requestNumber;
  const params = new URLSearchParams();
  for (const key of ['q', 'from', 'to']) if (state[key]) params.set(key, state[key]);
  renderLoading();
  try {
    const response = await fetch(`/api/view?${params}`, { signal: pending.signal });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || `HTTP ${response.status}`), { status: response.status });
    if (number !== requestNumber) return;
    data = result;
    renderSentence();
    renderMatrix();
    renderDetails();
    $('#matrix').removeAttribute('aria-busy');
    $('#caption').hidden = false;
    $('#issues').hidden = false;
    if (focusRow) [...document.querySelectorAll('.service-row')].find((row) => row.dataset.service === focusRow)?.focus();
    if (focusBand) $('.band')?.focus();
  } catch (error) {
    if (error.name !== 'AbortError' && number === requestNumber) renderError(error.message, error.status);
  }
}

window.addEventListener('popstate', () => {
  state = readState();
  rangeChanged ||= Boolean(state.from || state.to);
  renderFind();
  loadView();
});
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const editing = event.target instanceof Element && (event.target.closest('input, textarea, select') || event.target.isContentEditable);
    if (!editing && !$('#workspace').hidden) { event.preventDefault(); $('#find-input').focus(); }
  }
  if (event.key === 'Escape' && (state.q || state.expanded)) { event.preventDefault(); clearFilter(); }
});
renderFind();
loadView();
