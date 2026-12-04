import { el, svg, METRICS, LABELS, format, changeChip, dateLabel } from './format.js';
import { selectedPeriod } from './state.js';
import { createRanking } from './ranking.js';

export function chartScales(width, height, count, maximum) {
  const left = 4, right = Math.max(5, width - 4), top = 8, bottom = height - 8;
  const max = maximum > 0 ? maximum * 1.1 : 1;
  return { left, right, top, bottom, max,
    x: (index) => count < 2 ? (left + right) / 2 : left + index * (right - left) / (count - 1),
    y: (value) => bottom - value / max * (bottom - top),
    index: (x) => Math.max(0, Math.min(count - 1, Math.round((x - left) / (right - left) * (count - 1)))),
  };
}
export function snapBand(start, end, count, mode, delta = 0) {
  const last = count - 1;
  if (mode === 'move') {
    const shift = Math.max(-start, Math.min(last - end, Math.round(delta)));
    return [start + shift, end + shift];
  }
  if (mode === 'start') return [Math.max(0, Math.min(end, Math.round(start + delta))), end];
  if (mode === 'end') return [start, Math.max(start, Math.min(last, Math.round(end + delta)))];
  const a = Math.max(0, Math.min(last, Math.round(start))), b = Math.max(0, Math.min(last, Math.round(end)));
  return [Math.min(a, b), Math.max(a, b)];
}
export function linePath(days, metric, scales) {
  let path = '', connected = false;
  days.forEach((day, index) => {
    if (day[metric] === null || day[metric] === undefined) { connected = false; return; }
    path += `${connected ? 'L' : 'M'}${scales.x(index)},${scales.y(day[metric])} `; connected = true;
  });
  return path.trim();
}

/** Each card keeps its SVG and slider for its lifetime, including during delayed refreshes. */
function createMiniChart(root, metric, getState, changeRange) {
  const drawing = svg('svg', { id: `chart-${metric}`, 'aria-label': `${LABELS[metric]} daily trend` });
  const background = svg('rect', { fill: 'transparent', width: '100%', height: '100%' });
  const band = svg('g', { class: 'band', role: 'slider', tabindex: 0, 'aria-label': `${LABELS[metric]} selected period`,
    'aria-valuemin': 0, 'aria-valuemax': 29, 'aria-valuenow': 23,
    'aria-description': 'Left and right move the period. Shift resizes its end. Alt resizes its start. Home and End jump.' });
  const bandRect = svg('rect', { class: 'band-rect', fill: 'rgba(255,255,255,.06)' }); band.append(bandRect);
  const focusRect = svg('rect', { class: 'period-focus', y: 82, height: 16, rx: 2 }); band.append(focusRect);
  const lines = svg('g', { 'pointer-events': 'none' });
  const dots = svg('g', { class: 'day-dots', 'pointer-events': 'none', 'aria-hidden': true });
  const handles = ['start', 'end'].map((edge) => {
    const handle = svg('g', { class: 'handle-hit', 'data-edge': edge });
    handle.append(svg('rect', { width: 16, height: 104, fill: 'transparent' }),
      svg('rect', { class: 'handle-pill', y: 83, width: 3, height: 14, rx: 2, fill: 'rgba(245,245,247,.70)', 'pointer-events': 'none' }));
    return handle;
  });
  const guide = svg('line', { class: 'hover-guide', y1: 0, y2: 90, stroke: '#f5f5f7', 'stroke-width': 1, 'pointer-events': 'none', visibility: 'hidden' });
  const hoverDot = svg('circle', { class: 'hover-dot', cy: 90, r: 2.5, fill: '#f5f5f7', 'pointer-events': 'none', visibility: 'hidden' });
  drawing.append(background, band, lines, dots, ...handles, guide, hoverDot);
  const ticks = el('div', { class: 'chart-ticks', 'aria-hidden': true });
  const tooltip = el('div', { class: 'tooltip glass', hidden: true }); root.append(drawing, ticks, tooltip);
  let data, days = [], dates = [], scales, drag, viewWidth;
  function indices() {
    const period = selectedPeriod(getState(), data.dataRange);
    return [dates.indexOf(period.from), dates.indexOf(period.to)];
  }
  function positionBand() {
    if (!data || !scales) return;
    const [start, end] = indices(); if (start < 0 || end < 0) return;
    const half = (scales.right - scales.left) / Math.max(1, dates.length - 1) / 2;
    const left = Math.max(0, scales.x(start) - half), right = Math.min(viewWidth, scales.x(end) + half);
    const bandWidth = Math.max(0, right - left);
    for (const [key, value] of Object.entries({ x: left, y: 0, width: bandWidth, height: 84 })) bandRect.setAttribute(key, value);
    focusRect.setAttribute('x', left); focusRect.setAttribute('width', bandWidth);
    handles.forEach((handle, index) => {
      const x = scales.x(index ? end : start);
      const hitLeft = Math.max(0, x - 8), hitRight = Math.min(viewWidth, x + 8);
      handle.children[0].setAttribute('x', hitLeft); handle.children[0].setAttribute('width', Math.max(0, hitRight - hitLeft));
      handle.children[1].setAttribute('x', x - 1.5);
    });
    [...dots.children].forEach((dot, index) => {
      const color = index >= start && index <= end ? 'rgba(245,245,247,.90)' : 'rgba(255,255,255,.22)';
      dot.setAttribute('fill', days[index][metric] === null ? 'none' : color);
      dot.setAttribute('stroke', days[index][metric] === null ? color : 'none');
    });
    band.setAttribute('aria-valuemax', dates.length - 1); band.setAttribute('aria-valuenow', start);
    band.setAttribute('aria-valuetext', `${Number(dates[start].slice(8))} to ${dateLabel(dates[end], { month: 'long' })}`);
  }
  function emit(start, end, source = 'range') { changeRange({ from: dates[start], to: dates[end] }, source); positionBand(); }
  function update(next) {
    data = next;
    days = data?.days || []; dates = days.map((day) => day.date);
    lines.replaceChildren(); dots.replaceChildren(); ticks.replaceChildren(); hideTooltip();
    band.setAttribute('visibility', days.length ? 'visible' : 'hidden');
    handles.forEach((handle) => handle.setAttribute('visibility', days.length ? 'visible' : 'hidden'));
    const width = root.clientWidth || 240;
    // Use the viewBox width for all geometry, including before layout is measured.
    viewWidth = width;
    drawing.setAttribute('viewBox', `0 0 ${width} 104`);
    background.setAttribute('height', 104);
    if (!days.length) { lines.append(svg('path', { d: `M4,76 L${width - 4},76`, fill: 'none', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 1.5 })); return; }
    scales = chartScales(width, 84, dates.length, Math.max(0, ...days.map((day) => day[metric] ?? 0)));
    lines.append(svg('path', { class: 'daily-line', d: linePath(days, metric, scales), fill: 'none', stroke: '#9db4ff', 'stroke-width': 1.5 }));
    let redPath = '';
    for (let index = 1; index < days.length; index += 1) {
      if (days[index - 1][metric] === null || days[index][metric] === null) continue;
      if (days[index - 1].pastThreshold[metric] || days[index].pastThreshold[metric]) {
        redPath += `M${scales.x(index - 1)},${scales.y(days[index - 1][metric])} L${scales.x(index)},${scales.y(days[index][metric])} `;
      }
    }
    lines.append(svg('path', { class: 'threshold-line', d: redPath, fill: 'none', stroke: '#ff6a55', 'stroke-width': 1.5 }));
    const last = days.at(-1);
    if (last[metric] !== null) {
      const color = last.pastThreshold[metric] ? '#ff6a55' : '#9db4ff';
      if (last.pastThreshold[metric]) lines.append(svg('circle', { class: 'last-glow', cx: scales.x(days.length - 1), cy: scales.y(last[metric]), r: 8, fill: color, opacity: '.25', style: 'filter:blur(4px)' }));
      lines.append(svg('circle', { class: 'last-dot', cx: scales.x(days.length - 1), cy: scales.y(last[metric]), r: 4, fill: color }));
    }
    days.forEach((day, index) => dots.append(svg('circle', { cx: scales.x(index), cy: 90, r: 1.5, 'data-date': day.date, 'stroke-width': 1 })));
    [0, Math.floor(dates.length / 2), dates.length - 1].forEach((index) => ticks.append(el('span', {}, index === 0 ? dateLabel(dates[index]) : String(Number(dates[index].slice(8))))));
    positionBand();
  }
  function hideTooltip() { tooltip.hidden = true; guide.setAttribute('visibility', 'hidden'); hoverDot.setAttribute('visibility', 'hidden'); }
  function localX(event) { return event.clientX - drawing.getBoundingClientRect().left; }
  drawing.addEventListener('pointerdown', (event) => {
    if (!days.length || event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    const [start, end] = indices(), index = scales.index(localX(event));
    const mode = event.target.closest('[data-edge]')?.dataset.edge || (band.contains(event.target) ? 'move' : 'draw');
    drag = { start: mode === 'draw' ? index : start, end: mode === 'draw' ? index : end, index, mode };
    drawing.setPointerCapture(event.pointerId); hideTooltip();
    if (mode === 'draw') emit(index, index, 'drag');
  });
  drawing.addEventListener('pointermove', (event) => {
    if (!days.length || !scales) return;
    const index = scales.index(localX(event));
    if (drag) {
      emit(...(drag.mode === 'draw' ? snapBand(drag.start, index, dates.length, 'draw') :
        snapBand(drag.start, drag.end, dates.length, drag.mode, index - drag.index)), 'drag'); return;
    }
    if (event.pointerType === 'touch') return;
    guide.setAttribute('x1', scales.x(index)); guide.setAttribute('x2', scales.x(index)); guide.setAttribute('visibility', 'visible');
    hoverDot.setAttribute('cx', scales.x(index)); hoverDot.setAttribute('visibility', 'visible');
    tooltip.textContent = `${dateLabel(dates[index])}  ${format(metric, days[index][metric])}`; tooltip.hidden = false;
    const x = scales.x(index), y = days[index][metric] === null ? 42 : scales.y(days[index][metric]);
    tooltip.style.left = `${Math.max(0, Math.min(widthAvailable() - tooltip.offsetWidth, x - tooltip.offsetWidth / 2))}px`;
    tooltip.style.top = `${y > 42 ? 0 : 84 - tooltip.offsetHeight}px`;
  });
  function widthAvailable() { return root.clientWidth; }
  function endDrag(event) {
    if (!drag) return;
    drag = null; if (drawing.hasPointerCapture(event.pointerId)) drawing.releasePointerCapture(event.pointerId);
    changeRange(null, 'range-commit');
  }
  drawing.addEventListener('pointerup', endDrag); drawing.addEventListener('pointercancel', endDrag);
  drawing.addEventListener('pointerleave', () => { if (!drag) hideTooltip(); });
  band.addEventListener('keydown', (event) => {
    if (!days.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const [start, end] = indices();
    const delta = event.key === 'Home' ? -dates.length : event.key === 'End' ? dates.length : event.key === 'ArrowLeft' ? -1 : 1;
    emit(...snapBand(start, end, dates.length, event.altKey ? 'start' : event.shiftKey ? 'end' : 'move', delta));
  });
  const observer = new ResizeObserver(() => { if (data) update(data); }); observer.observe(root);
  return { update, positionBand };
}

export function createCards(root, getState, choose, changeRange, select) {
  const tablist = el('div', { class: 'metric-tabs', role: 'tablist', 'aria-label': 'Metric' }); root.append(tablist);
  const cards = METRICS.map((metric) => {
    const card = el('div', { class: 'card metric-card glass', role: 'tab', 'data-metric': metric, id: `tab-${metric}`, 'aria-controls': `chart-${metric}` });
    const label = el('span', { class: 'metric-label' }, LABELS[metric]);
    const value = el('span', { class: 'metric-value' }, '—'), chip = el('span', { class: 'chip', hidden: true });
    const chartRoot = el('div', { class: 'mini-chart' }); card.append(label, value, chip, chartRoot); tablist.append(card);
    const chart = createMiniChart(chartRoot, metric, getState, changeRange);
    card.addEventListener('click', (event) => { if (!event.target.closest('.mini-chart')) choose(metric); });
    card.addEventListener('keydown', (event) => {
      if (event.target !== card) return;
      if (['Enter', ' '].includes(event.key)) { event.preventDefault(); choose(metric); }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); const index = METRICS.indexOf(metric);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 2)) % 3;
        choose(METRICS[next]); cards[next].card.focus();
      }
    });
    return { card, value, chip, chart, metric };
  });
  const rankingRoot = el('section', { class: 'card ranking glass', 'aria-label': 'Worst first' }); root.append(rankingRoot);
  const ranking = createRanking(rankingRoot, select);
  return {
    update(data, state) {
      cards.forEach(({ card, value, chip, chart, metric }) => {
        card.setAttribute('aria-selected', state.metric === metric); card.tabIndex = state.metric === metric ? 0 : -1;
        const summary = data?.summary, available = Boolean(summary?.servicesInView);
        value.textContent = format(metric, available ? summary.period[metric] : null);
        chip.hidden = !available;
        chip.classList.toggle('crossed', metric !== 'costPerDay' && Boolean(summary?.crossed[metric]));
        chip.textContent = !summary?.previous ? 'no earlier week' : changeChip(metric, summary.previous[metric], summary.changes[metric], summary.comparisonCoverage[metric].comparable);
        card.title = metric === 'p95Ms' ? 'Request-weighted mean of reported daily p95s; not a combined percentile.' : '';
        chart.update(data);
      });
      ranking(data, state);
    },
    positionBands() { cards.forEach(({ chart }) => chart.positionBand()); },
  };
}
