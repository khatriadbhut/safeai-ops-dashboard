import { el, format, LABELS } from './format.js';
export function createRanking(root, select) {
  const title = el('h2', { class: 'ranking-title' }, 'Worst first');
  const metric = el('span', { class: 'ranking-metric' }); title.append(metric);
  const list = el('div', { class: 'ranking-list' }); root.append(title, list);
  const nodes = new Map();
  return (data, state) => {
    metric.textContent = ` · ${LABELS[state.metric].toLowerCase()}`;
    const entries = data?.ranking[state.metric] || [];
    if (!entries.length) { list.replaceChildren(el('p', { class: 'ranking-empty' }, data ? 'No services' : '—')); return; }
    const children = entries.map((entry) => {
      let row = nodes.get(entry.service);
      if (!row) {
        row = el('button', { type: 'button', class: 'ranking-row', 'data-service': entry.service });
        const track = el('span', { class: 'ranking-track', 'aria-hidden': true }); track.append(el('span', { class: 'ranking-bar' }));
        row.append(el('span', { class: 'ranking-name' }, entry.service), track, el('span', { class: 'ranking-value' }));
        row.addEventListener('click', () => select(row.getAttribute('aria-pressed') === 'true' ? '' : entry.service)); nodes.set(entry.service, row);
      }
      row.classList.toggle('worse', entry.needsAction); row.setAttribute('aria-pressed', state.service === entry.service);
      row.querySelector('.ranking-bar').style.width = `${entry.proportion * 100}%`;
      row.querySelector('.ranking-value').textContent = format(state.metric, entry.value);
      return row;
    });
    // Keep unchanged rows mounted so a response does not steal keyboard focus.
    [...list.children].forEach((node) => { if (!children.includes(node)) node.remove(); });
    children.forEach((node, index) => { if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null); });
  };
}
