import { el, svg, format, dateLabel, LABELS } from './format.js';
function point(radius, angle) {
  const radians = (angle - 90) * Math.PI / 180;
  return [180 + radius * Math.cos(radians), 180 + radius * Math.sin(radians)];
}
export function segmentPath(index, count) {
  const inset = Math.asin(4 / 140) * 180 / Math.PI;
  const start = index * 360 / count + 1.25 + inset;
  const end = (index + 1) * 360 / count - 1.25 - inset;
  const a = point(168, start), b = point(168, end), c = point(112, end), d = point(112, start);
  return `M${a} A168,168 0 0 1 ${b} L${c} A112,112 0 0 0 ${d} Z`;
}
export function renderRing(root, data, state, select) {
  const drawing = svg('svg', { viewBox: '0 0 360 360', 'aria-label': 'Services, needs action first clockwise' });
  const names = data?.order || Array.from({ length: 8 }, (_, i) => String(i));
  const focusName = root.querySelector(':focus')?.getAttribute('data-service');
  const selectedField = state.service && (state.q || state.service) === state.service;
  const available = (selectedField ? data?.order : data?.inView) || [];
  const first = available.includes(focusName) ? focusName : available[0];
  names.forEach((name, index) => {
    const service = data?.ringServices.find((entry) => entry.service === name);
    const active = available.includes(name);
    const selected = state.service === name;
    const worse = service?.latestStatus === 'worse';
    const group = svg('g', { class: `segment${worse ? ' worse' : ''}${selected ? ' selected' : ''}${data && !active ? ' filtered' : ''}`,
      'data-service': name, role: 'button', tabindex: active && name === first ? 0 : -1,
      'aria-disabled': !active, 'aria-pressed': selected,
      'aria-label': service ? `${name}, ${service.region}, ${LABELS[state.metric].toLowerCase()} ${format(state.metric, service.period[state.metric], state.metric === 'costPerDay')}, ${worse ? 'needs action' : service.latestStatus === 'insufficient' ? 'insufficient data' : 'steady'}` : 'Loading' });
    group.append(svg('path', { d: segmentPath(index, names.length), class: 'segment-fill' }),
      svg('path', { d: segmentPath(index, names.length), class: 'segment-focus', 'aria-hidden': true }));
    if (service) {
      const [x, y] = point(140, (index + .5) * 360 / names.length);
      group.append(svg('text', { x, y: y - 3, class: 'segment-name', 'text-anchor': 'middle' }, name),
        svg('text', { x, y: y + 14, class: 'segment-value', 'text-anchor': 'middle' }, `${format(state.metric, service.period[state.metric], state.metric === 'costPerDay')}${worse ? ' ↑' : ''}`));
    }
    drawing.append(group);
  });
  const centre = el('button', { class: 'ring-centre', type: 'button', 'aria-label': 'Show all services' });
  if (!data) {
    const loader = svg('svg', { class: 'loader', viewBox: '0 0 14 14', 'aria-hidden': true });
    loader.append(svg('circle', { cx: 7, cy: 7, r: 5, fill: 'none', stroke: 'var(--hairline)', 'stroke-width': 2 }),
      svg('path', { d: 'M7 2 A5 5 0 0 1 12 7', fill: 'none', stroke: 'var(--muted)', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    centre.append(loader, el('span', {}, 'Loading'));
  } else if (state.service && data.services.length) {
    const service = data.services[0];
    centre.append(el('span', { class: 'centre-service' }, service.service), el('span', { class: 'muted' }, service.region), el('span', { class: 'show-all' }, 'Show all'));
  } else {
    centre.append(el('span', { class: `action-count${data.summary.latestNeedAction ? ' red' : ''}` }, data.summary.latestNeedAction),
      el('span', { class: 'centre-label' }, 'need action'), el('span', { class: 'muted' }, `of ${data.summary.servicesInView} in view`));
  }
  const wrap = el('div', { class: 'ring-drawing' }); wrap.append(drawing, centre);
  const caption = el('p', { class: 'ring-caption' }, data ? `As of ${dateLabel(data.asOf)} · needs action first, clockwise` : '');
  root.selectService = select;
  if (!root.querySelector('svg') || root.querySelector('.segment')?.dataset.service !== names[0]) {
    root.replaceChildren(wrap, caption);
  } else {
    // Preserve interactive nodes and focus across period/filter/metric updates.
    const existing = root.querySelectorAll('.segment');
    [...drawing.children].forEach((next, index) => {
      const target = existing[index];
      for (const attribute of next.attributes) target.setAttribute(attribute.name, attribute.value);
      target.replaceChildren(...next.childNodes);
    });
    root.querySelector('.ring-centre').replaceChildren(...centre.childNodes);
    root.querySelector('.ring-caption').textContent = caption.textContent;
  }
  if (!root.bound) {
    root.bound = true;
    root.addEventListener('click', (event) => {
      if (event.target.closest('.ring-centre')) { root.selectService(''); return; }
      const group = event.target.closest('.segment');
      if (group?.getAttribute('aria-disabled') === 'false') root.selectService(group.getAttribute('aria-pressed') === 'true' ? '' : group.dataset.service);
    });
    root.addEventListener('keydown', (event) => {
      const group = event.target.closest('.segment');
      if (!group || group.getAttribute('aria-disabled') === 'true') return;
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault(); root.selectService(group.getAttribute('aria-pressed') === 'true' ? '' : group.dataset.service);
      }
      if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        const enabled = [...root.querySelectorAll('.segment[aria-disabled="false"]')];
        const next = enabled[(enabled.indexOf(group) + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length];
        enabled.forEach((node) => node.setAttribute('tabindex', '-1'));
        next.setAttribute('tabindex', '0'); next.focus();
      }
    });
  }
}
