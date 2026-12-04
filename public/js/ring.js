import { el, svg, format, LABELS } from './format.js';
function point(radius, angle) {
  const radians = (angle - 90) * Math.PI / 180;
  return [210 + radius * Math.cos(radians), 210 + radius * Math.sin(radians)];
}
export function segmentPath(index, count, radius = 168, reverse = false) {
  // Round caps consume one stroke width of the gap between path endpoints.
  const halfGap = (20 + 8) / radius * 180 / Math.PI / 2;
  const start = index * 360 / count + halfGap, end = (index + 1) * 360 / count - halfGap;
  return `M${point(radius, reverse ? end : start)} A${radius},${radius} 0 0 ${reverse ? 0 : 1} ${point(radius, reverse ? start : end)}`;
}
export function hitSectorPath(index, count) {
  const start = index * 360 / count, end = (index + 1) * 360 / count;
  const inner = 120 * 460 / 420; // Match the responsive disc edge in SVG coordinates.
  return `M${point(200, start)} A200,200 0 0 1 ${point(200, end)} L${point(inner, end)} A${inner},${inner} 0 0 0 ${point(inner, start)} Z`;
}
export function labelReversed(index, count) {
  const middle = (index + .5) * 360 / count;
  return middle > 90 && middle < 270;
}
export function createRing(root, select) {
  const drawing = svg('svg', { viewBox: '-20 -20 460 460', 'aria-label': 'Services, needs action first clockwise' });
  const defs = svg('defs');
  const gradient = svg('linearGradient', { id: 'action-gradient' });
  gradient.append(svg('stop', { offset: '0%', 'stop-color': '#ff5a3c' }), svg('stop', { offset: '100%', 'stop-color': '#ff9a5c' }));
  const glow = svg('filter', { id: 'action-glow', x: '-50%', y: '-50%', width: '200%', height: '200%', 'color-interpolation-filters': 'sRGB' });
  glow.append(svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 6, result: 'blur' }));
  const transfer = svg('feComponentTransfer', { in: 'blur', result: 'soft' });
  transfer.append(svg('feFuncA', { type: 'linear', slope: '.6' })); glow.append(transfer);
  const merge = svg('feMerge'); merge.append(svg('feMergeNode', { in: 'soft' }), svg('feMergeNode', { in: 'SourceGraphic' })); glow.append(merge);
  const selectedGlow = svg('filter', { id: 'selected-glow', x: '-50%', y: '-50%', width: '200%', height: '200%', 'color-interpolation-filters': 'sRGB' });
  selectedGlow.append(svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 5, result: 'blur' }));
  const white = svg('feFlood', { 'flood-color': 'white', 'flood-opacity': '.3', result: 'white' });
  selectedGlow.append(white, svg('feComposite', { in: 'white', in2: 'blur', operator: 'in', result: 'soft' }));
  const selectedMerge = svg('feMerge');
  selectedMerge.append(svg('feMergeNode', { in: 'soft' }), svg('feMergeNode', { in: 'SourceGraphic' }));
  selectedGlow.append(selectedMerge);
  const selectedActionGlow = selectedGlow.cloneNode(true); selectedActionGlow.id = 'selected-action-glow';
  selectedActionGlow.querySelector('feMerge').prepend(svg('feMergeNode', { in: 'action' }));
  selectedActionGlow.insertBefore(svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 6, result: 'action-blur' }), selectedActionGlow.firstChild);
  const actionTransfer = svg('feComponentTransfer', { in: 'action-blur', result: 'action' });
  actionTransfer.append(svg('feFuncA', { type: 'linear', slope: '.6' }));
  selectedActionGlow.insertBefore(actionTransfer, selectedActionGlow.children[1]);
  defs.append(gradient, glow, selectedGlow, selectedActionGlow);
  const segments = svg('g');
  drawing.append(defs, svg('circle', { cx: 210, cy: 210, r: 200, fill: 'none', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 1 }), segments);
  const centre = el('button', { class: 'ring-centre glass', type: 'button', 'aria-label': 'Show all services' });
  const name = el('span'), region = el('span', { class: 'centre-region' }), value = el('span');
  const heading = el('span', { class: 'centre-line centre-heading' }); heading.append(name, region);
  const summary = el('span', { class: 'centre-line centre-summary' });
  centre.append(heading, value, summary);
  const wrap = el('div', { class: 'ring-drawing' }); wrap.append(drawing, centre); root.append(wrap);
  let data, state, hovered = '', focused = '', signature;
  function fitDisc() {
    // Fit each complete line's rectangle inside the inner circle, retaining its type proportions.
    const radius = centre.clientWidth * .40;
    for (const line of centre.children) {
      if (line.hidden) continue;
      line.style.setProperty('--fit', 1);
      const width = line.offsetWidth, height = line.offsetHeight;
      const offset = Math.abs(line.offsetTop - centre.clientHeight / 2);
      const a = (width ** 2 + height ** 2) / 4, b = offset * height;
      const fit = a ? (-b + Math.sqrt(b ** 2 + 4 * a * (radius ** 2 - offset ** 2))) / (2 * a) : 1;
      line.style.setProperty('--fit', Math.min(1, fit));
    }
  }
  new ResizeObserver(fitDisc).observe(centre);
  function disc() {
    const entry = data?.ringServices.find((item) => item.service === (hovered || focused || state?.service));
    if (entry) {
      name.className = 'centre-service'; name.textContent = entry.service;
      region.textContent = entry.region;
      value.className = 'centre-line centre-value'; value.textContent = format(state.metric, entry.period[state.metric]);
      summary.textContent = `was ${format(state.metric, entry.previous?.[state.metric])} · ${format('requestsPerDay', entry.period.requestsPerDay)} requests a day`;
      region.hidden = summary.hidden = false;
    } else {
      name.className = `action-count${data?.summary.latestNeedAction ? ' red' : ''}`;
      name.textContent = data ? data.summary.latestNeedAction : '—';
      value.className = 'centre-line centre-label'; value.textContent = 'needs action';
      region.hidden = summary.hidden = true;
    }
    fitDisc();
  }
  function update(next, current) {
    data = next; state = current;
    const names = data?.order || Array.from({ length: 8 }, (_, i) => `loading-${i}`);
    if (signature !== names.join(',')) {
      signature = names.join(','); segments.replaceChildren();
      names.forEach((service, index) => {
        const group = svg('g', { class: 'segment', 'data-service': service, role: 'button' });
        const middle = (index + .5) * 360 / names.length * Math.PI / 180;
        group.style.setProperty('--hover-x', `${3 * Math.sin(middle)}px`);
        group.style.setProperty('--hover-y', `${-3 * Math.cos(middle)}px`);
        const id = `service-label-${index}`, reverse = labelReversed(index, names.length);
        const path = svg('path', { id, d: segmentPath(index, names.length, 200, reverse), fill: 'none', stroke: 'none', 'data-reversed': reverse });
        const text = svg('text', { class: 'segment-name', dy: -5 });
        text.append(svg('textPath', { href: `#${id}`, startOffset: '50%', 'text-anchor': 'middle' }, data ? service : ''));
        group.append(svg('path', { class: 'segment-hit', d: hitSectorPath(index, names.length) }),
          svg('path', { class: 'segment-arc', d: segmentPath(index, names.length) }), path, text); segments.append(group);
      });
    }
    const selectedField = state.service && (!state.q || state.q.trim().toLowerCase() === state.service);
    const available = (selectedField ? data?.order : data?.inView) || [];
    if (!available.includes(hovered)) hovered = '';
    if (!available.includes(focused)) focused = '';
    const currentFocus = document.activeElement?.dataset.service;
    const first = available.includes(currentFocus) ? currentFocus : available[0];
    for (const group of segments.children) {
      const service = group.dataset.service, entry = data?.ringServices.find((item) => item.service === service);
      const active = available.includes(service), worse = entry?.latestStatus === 'worse';
      group.setAttribute('class', `segment${worse ? ' worse' : ''}${state.service === service ? ' selected' : ''}${data && !active ? ' filtered' : ''}`);
      group.setAttribute('tabindex', active && service === first ? 0 : -1);
      group.setAttribute('aria-disabled', !active); group.setAttribute('aria-pressed', state.service === service);
      group.setAttribute('aria-label', entry ? `${service}, ${LABELS[state.metric].toLowerCase()} ${format(state.metric, entry.period[state.metric])}, ${worse ? 'needs action' : 'steady'}` : 'Loading');
    }
    disc();
  }
  root.addEventListener('pointerover', (event) => {
    const group = event.target.closest('.segment[aria-disabled="false"]');
    if (group) { hovered = group.dataset.service; disc(); }
  });
  root.addEventListener('pointerout', (event) => {
    const group = event.target.closest('.segment');
    if (group && !group.contains(event.relatedTarget)) { hovered = ''; disc(); }
  });
  root.addEventListener('focusin', (event) => { focused = event.target.closest('.segment')?.dataset.service || ''; disc(); });
  root.addEventListener('focusout', (event) => { if (!event.target.contains(event.relatedTarget)) { focused = ''; disc(); } });
  root.addEventListener('click', (event) => {
    if (event.target.closest('.ring-centre')) { hovered = focused = ''; select(''); return; }
    const group = event.target.closest('.segment[aria-disabled="false"]');
    if (group) select(group.getAttribute('aria-pressed') === 'true' ? '' : group.dataset.service);
  });
  root.addEventListener('keydown', (event) => {
    const group = event.target.closest('.segment[aria-disabled="false"]');
    if (!group) return;
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); select(group.getAttribute('aria-pressed') === 'true' ? '' : group.dataset.service); }
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const enabled = [...segments.querySelectorAll('[aria-disabled="false"]')];
      const next = enabled[(enabled.indexOf(group) + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length];
      enabled.forEach((node) => node.setAttribute('tabindex', '-1')); next.setAttribute('tabindex', '0'); next.focus();
    }
  });
  return { update };
}
