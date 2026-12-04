import { el, METRICS, LABELS, format, changeChip, dateLabel } from './format.js';
export function coverageNote({ service, date, metric, observed, expected }) {
  const label = { errorRate: 'error rate', p95Ms: 'p95', costPerDay: 'spend' }[metric];
  const missing = metric === null ? 'data' : metric === 'costPerDay' ? 'spend figure' : label;
  return `${service} has no ${missing} for ${dateLabel(date)}, so its ${label ? `${label} ` : ''}comparison uses ${observed} of ${expected} days.`;
}
export function createNumbers(root, choose) {
  const tablist = root.querySelector('[role="tablist"]');
  const note = root.querySelector('.comparison-note');
  const tabs = METRICS.map((metric) => {
    const tab = el('button', { role: 'tab', type: 'button', 'aria-controls': 'trend-chart', 'data-metric': metric, id: `tab-${metric}` });
    tab.append(el('span', { class: 'metric-label' }, LABELS[metric]), el('span', { class: 'metric-value' }, '—'), el('span', { class: 'chip' }, '—'));
    tab.addEventListener('click', () => choose(metric));
    tab.addEventListener('keydown', (event) => {
      let index = METRICS.indexOf(metric);
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) ||
          (window.matchMedia('(width < 520px)').matches && ['ArrowUp', 'ArrowDown'].includes(event.key))) {
        event.preventDefault();
        index = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 2)) % 3;
        choose(METRICS[index]); tabs[index].focus();
      }
    });
    tablist.append(tab); return tab;
  });
  return (data, state) => {
    const notes = data?.summary.comparisonNotes || [];
    note.hidden = !notes.length;
    note.replaceChildren();
    if (notes.length) {
      const sentences = notes.slice(0, 2).map(coverageNote);
      note.append(el('span', { class: 'comparison-marker' }, '◆ '),
        `${sentences.join(' ')}${notes.length > 2 ? ` and ${notes.length - 2} more.` : ''}`);
    }
    tabs.forEach((tab, index) => {
      const metric = METRICS[index];
      const selected = state.metric === metric;
      tab.setAttribute('aria-selected', selected); tab.tabIndex = selected ? 0 : -1;
      const summary = data?.summary;
      const coverage = summary?.comparisonCoverage[metric];
      const value = summary?.servicesInView ? summary.period[metric] : null;
      const previous = summary?.previous?.[metric] ?? null;
      tab.querySelector('.metric-value').textContent = format(metric, value);
      let chip = tab.querySelector('.chip');
      if (!summary?.servicesInView) { chip?.remove(); return; }
      if (!chip) { chip = el('span', { class: 'chip' }); tab.append(chip); }
      chip.className = `chip${summary?.crossed[metric] ? ' crossed' : ''}`;
      chip.textContent = !summary.previous ? 'no earlier week' :
        changeChip(metric, value, previous, coverage.comparable);
      tab.title = metric === 'p95Ms' ? 'Request-weighted mean of reported daily p95 values; not a combined percentile.' : '';
    });
  };
}
