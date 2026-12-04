import { el, svg, format, dateLabel, LABELS } from './format.js';
import { selectedPeriod } from './state.js';

export function chartScales(width, height, count, maximum) {
  const right = Math.max(1, width - 96);
  const bottom = height - 28;
  const top = 20;
  const max = maximum > 0 ? maximum * 1.1 : 1;
  return { right, bottom, top, max,
    x: (index) => count < 2 ? right / 2 : index * right / (count - 1),
    y: (value) => bottom - value / max * (bottom - top),
    index: (x) => Math.max(0, Math.min(count - 1, Math.round(x / right * (count - 1)))),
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
  const a = Math.max(0, Math.min(last, Math.round(start)));
  const b = Math.max(0, Math.min(last, Math.round(end)));
  return [Math.min(a, b), Math.max(a, b)];
}
export function linePath(days, metric, scales) {
  let path = '', connected = false;
  days.forEach((day, index) => {
    if (day[metric] === null || day[metric] === undefined) { connected = false; return; }
    path += `${connected ? 'L' : 'M'}${scales.x(index)},${scales.y(day[metric])} `;
    connected = true;
  });
  return path.trim();
}
function normalValue(service, metric) { return service.baseline[metric === 'costPerDay' ? 'costUsd' : metric]; }

/** The SVG and band are mounted once; refreshes only replace presentation layers. */
export function createChart(root, getState, changeRange) {
  const drawing = svg('svg', { id: 'trend-chart', role: 'img', 'aria-label': 'Loading daily trend' });
  const background = svg('rect', { fill: 'transparent' });
  const band = svg('g', { class: 'band', role: 'slider', tabindex: 0, 'aria-label': 'Selected period',
    'aria-valuemin': 0, 'aria-valuemax': 29, 'aria-valuenow': 23 });
  const bandRect = svg('rect', { class: 'band-rect', fill: 'var(--band)' });
  band.append(bandRect);
  const lines = svg('g', { 'pointer-events': 'none' });
  const axis = svg('g', { 'pointer-events': 'none' });
  const handles = ['start', 'end'].map((edge) => {
    const group = svg('g', { class: 'handle-hit', 'data-edge': edge });
    group.append(svg('rect', { fill: 'transparent', width: 24 }), svg('rect', { fill: 'var(--muted)', width: 4, height: 28, rx: 2 }));
    return group;
  });
  const crosshair = svg('line', { stroke: 'var(--muted)', 'stroke-width': 1, 'pointer-events': 'none', visibility: 'hidden' });
  drawing.append(background, band, lines, axis, ...handles, crosshair);
  const tooltip = el('div', { class: 'tooltip', hidden: true });
  root.append(drawing, tooltip);
  let data, dates = [], scales, drag = null;

  function indices() {
    const period = selectedPeriod(getState(), data.dataRange);
    return [dates.indexOf(period.from), dates.indexOf(period.to)];
  }
  function positionBand() {
    if (!data || !scales) return;
    const [start, end] = indices();
    if (start < 0 || end < 0) return;
    const half = dates.length > 1 ? scales.right / (dates.length - 1) / 2 : scales.right / 2;
    const left = Math.max(0, scales.x(start) - half);
    const right = Math.min(scales.right, scales.x(end) + half);
    for (const [key, value] of Object.entries({ x: left, y: scales.top, width: right - left, height: scales.bottom - scales.top })) bandRect.setAttribute(key, value);
    handles.forEach((handle, index) => {
      const edge = index ? right : left;
      const [hit, visible] = handle.children;
      hit.setAttribute('x', edge - 12); hit.setAttribute('y', scales.top); hit.setAttribute('height', scales.bottom - scales.top);
      visible.setAttribute('x', edge - 2); visible.setAttribute('y', (scales.top + scales.bottom - 28) / 2);
    });
    band.setAttribute('aria-valuemax', dates.length - 1); band.setAttribute('aria-valuenow', start);
    band.setAttribute('aria-valuetext', `${Number(dates[start].slice(8))} to ${dateLabel(dates[end], { month: 'long' })}`);
  }
  function emitRange(start, end) {
    changeRange({ from: dates[start], to: dates[end] });
    positionBand();
  }
  function update(next) {
    data = next;
    const state = getState();
    if (!data) {
      lines.replaceChildren(); axis.replaceChildren(); band.setAttribute('visibility', 'hidden');
      handles.forEach((handle) => handle.setAttribute('visibility', 'hidden'));
      hideTooltip(); drawing.setAttribute('aria-label', 'No data to display'); return;
    }
    dates = data.ringServices[0].days.map((day) => day.date);
    const width = root.clientWidth || 500, height = root.clientHeight || 240;
    const services = data.services;
    const metric = state.metric;
    const maximum = Math.max(0, ...services.flatMap((service) => service.days.map((day) => day[metric] ?? 0)));
    scales = chartScales(width, height, dates.length, maximum);
    drawing.setAttribute('viewBox', `0 0 ${width} ${height}`);
    drawing.setAttribute('aria-label', `${LABELS[metric]} by day, ${dateLabel(dates[0])} to ${dateLabel(dates.at(-1))}, ${state.service || `${services.length} services`}. Gaps indicate missing observations.`);
    background.setAttribute('width', scales.right); background.setAttribute('height', scales.bottom);
    const single = Boolean(state.service) && services.length === 1;
    const ordered = [...services].sort((a, b) => Number(a.latestStatus === 'worse') - Number(b.latestStatus === 'worse'));
    const paths = [];
    for (const service of ordered) {
      const worse = service.latestStatus === 'worse';
      paths.push(svg('path', { d: linePath(service.days, metric, scales), fill: 'none',
        stroke: single ? 'var(--text)' : worse ? 'var(--red)' : 'var(--line)',
        'stroke-width': single || worse ? 2 : 1.25, 'data-service': service.service }));
      if (single) {
        const normal = normalValue(service, metric);
        if (normal !== null) paths.push(svg('line', { x1: 0, x2: scales.right, y1: scales.y(normal), y2: scales.y(normal), stroke: 'var(--muted)', 'stroke-width': 1, 'stroke-dasharray': '4 4' }),
          svg('text', { x: scales.right + 8, y: scales.y(normal) + 4 }, `normal ${format(metric, normal)}`));
        service.days.forEach((day, index) => {
          if (day.pastThreshold[metric] && day[metric] !== null) paths.push(svg('circle', { cx: scales.x(index), cy: scales.y(day[metric]), r: 3, fill: 'var(--red)' }));
        });
      } else if (worse) {
        const last = service.days.findLastIndex((day) => day[metric] !== null);
        if (last >= 0) paths.push(svg('text', { class: 'end-label', x: scales.right + 8, y: scales.y(service.days[last][metric]) + 4 }, `${service.service} ${format(metric, service.days[last][metric])}`));
      }
    }
    lines.replaceChildren(...paths);
    const labels = [svg('line', { x1: 0, x2: scales.right, y1: scales.bottom, y2: scales.bottom, stroke: 'var(--hairline)', 'stroke-width': 1 })];
    if (services.length) labels.push(svg('text', { x: 0, y: 12 }, format(metric, scales.max)));
    [0, Math.floor(dates.length / 2), dates.length - 1].forEach((index, position) => {
      labels.push(svg('text', { x: scales.x(index), y: height - 4, 'text-anchor': position === 0 ? 'start' : position === 2 ? 'end' : 'middle' }, dateLabel(dates[index])));
    });
    dates.forEach((date, index) => {
      if (services.some((service) => service.days[index].noteIds.length)) labels.push(svg('text', { class: 'note', x: scales.x(index), y: scales.bottom + 8, 'text-anchor': 'middle' }, '◆'));
    });
    axis.replaceChildren(...labels);
    band.setAttribute('visibility', services.length ? 'visible' : 'hidden');
    handles.forEach((handle) => handle.setAttribute('visibility', services.length ? 'visible' : 'hidden'));
    positionBand(); hideTooltip();
  }
  function hideTooltip() { tooltip.hidden = true; crosshair.setAttribute('visibility', 'hidden'); }
  function localX(event) { return event.clientX - drawing.getBoundingClientRect().left; }
  drawing.addEventListener('pointerdown', (event) => {
    if (!data?.services.length || event.button !== 0) return;
    const y = event.clientY - drawing.getBoundingClientRect().top;
    if (y < scales.top || y > scales.bottom) return;
    const [start, end] = indices();
    const edge = event.target.closest('[data-edge]')?.getAttribute('data-edge');
    const index = scales.index(localX(event));
    const mode = edge || (band.contains(event.target) ? 'move' : 'draw');
    drag = { start: mode === 'draw' ? index : start, end: mode === 'draw' ? index : end, index, mode };
    drawing.setPointerCapture(event.pointerId); hideTooltip();
    if (mode === 'draw') emitRange(index, index);
    event.preventDefault();
  });
  drawing.addEventListener('pointermove', (event) => {
    if (!data || !scales) return;
    const index = scales.index(localX(event));
    if (drag) {
      const range = drag.mode === 'draw' ? snapBand(drag.start, index, dates.length, 'draw') :
        snapBand(drag.start, drag.end, dates.length, drag.mode, index - drag.index);
      emitRange(...range); return;
    }
    if (event.pointerType === 'touch' || !data.services.length || localX(event) > scales.right || localX(event) < 0) { hideTooltip(); return; }
    const metric = getState().metric;
    crosshair.setAttribute('visibility', 'visible'); crosshair.setAttribute('x1', scales.x(index)); crosshair.setAttribute('x2', scales.x(index));
    crosshair.setAttribute('y1', scales.top); crosshair.setAttribute('y2', scales.bottom);
    const heading = el('div', { class: 'tooltip-date' }, dateLabel(dates[index], { weekday: 'short' }));
    const children = [heading];
    const single = Boolean(getState().service) && data.services.length === 1;
    const sorted = [...data.services].sort((a, b) => Number(b.latestStatus === 'worse') - Number(a.latestStatus === 'worse') || (b.days[index][metric] ?? -Infinity) - (a.days[index][metric] ?? -Infinity));
    const shown = single ? sorted : [...sorted.filter((service) => service.latestStatus === 'worse'), ...sorted.filter((service) => service.latestStatus !== 'worse').slice(0, 3)];
    shown.forEach((service) => {
      children.push(el('div', { class: service.latestStatus === 'worse' && !single ? 'red' : '' }, `${service.service} ${format(metric, service.days[index][metric])}`));
      if (single) children.push(el('div', { class: 'muted' }, `normal ${format(metric, normalValue(service, metric))}`));
    });
    const noteIds = new Set(data.services.flatMap((service) => service.days[index].noteIds));
    data.issues.filter((issue) => noteIds.has(issue.id)).forEach((issue) => children.push(el('div', {}, `◆ ${issue.message} ${issue.action}`)));
    tooltip.replaceChildren(...children); tooltip.hidden = false;
    const x = scales.x(index), tooltipWidth = tooltip.offsetWidth;
    tooltip.style.left = `${Math.max(0, Math.min(root.clientWidth - tooltipWidth, x + 12 + tooltipWidth > root.clientWidth ? x - tooltipWidth - 12 : x + 12))}px`;
    const highest = Math.max(0, ...data.services.map((service) => service.days[index][metric] ?? 0));
    const pointY = scales.y(highest);
    tooltip.style.top = `${pointY - scales.top > scales.bottom - pointY ? scales.top : scales.bottom - tooltip.offsetHeight}px`;
  });
  function endDrag(event) {
    if (!drag) return;
    drag = null;
    if (drawing.hasPointerCapture(event.pointerId)) drawing.releasePointerCapture(event.pointerId);
  }
  drawing.addEventListener('pointerup', endDrag); drawing.addEventListener('pointercancel', endDrag);
  drawing.addEventListener('pointerleave', () => { if (!drag) hideTooltip(); });
  band.addEventListener('keydown', (event) => {
    if (!data || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const [start, end] = indices();
    const delta = event.key === 'Home' ? -dates.length : event.key === 'End' ? dates.length : event.key === 'ArrowLeft' ? -1 : 1;
    emitRange(...snapBand(start, end, dates.length, event.shiftKey ? 'end' : 'move', delta));
  });
  const observer = new ResizeObserver(() => { if (data) update(data); }); observer.observe(root);
  return { update, positionBand, destroy() { observer.disconnect(); } };
}
