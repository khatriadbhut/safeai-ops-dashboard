import { el, dateLabel, rangeLabel } from './format.js';
import { selectedPeriod } from './state.js';
export function coverageNote({ service, date, metric, observed, expected }) {
  const label = { errorRate: 'error rate', p95Ms: 'p95', costPerDay: 'spend' }[metric];
  const missing = metric === null ? 'data' : metric === 'costPerDay' ? 'spend figure' : label;
  return `${service} has no ${missing} for ${dateLabel(date)}, so its ${label ? `${label} ` : ''}comparison uses ${observed} of ${expected} days.`;
}
export function createPopovers(getState, changeRange, reset) {
  const pairs = ['period', 'data'].map((name) => ({ button: document.querySelector(`#${name}-pill`), panel: document.querySelector(`#${name}-panel`) }));
  function close(pair, restore = true) {
    if (pair.panel.hidden) return;
    pair.panel.hidden = true; pair.button.setAttribute('aria-expanded', 'false'); if (restore) pair.button.focus();
  }
  pairs.forEach((pair) => {
    pair.button.addEventListener('click', () => {
      if (!pair.panel.hidden) { close(pair); return; }
      pairs.forEach((other) => close(other, false)); pair.panel.hidden = false; pair.button.setAttribute('aria-expanded', 'true');
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const open = pairs.find((pair) => !pair.panel.hidden);
      if (open) { event.preventDefault(); event.stopImmediatePropagation(); close(open); }
    }
  });
  document.addEventListener('click', (event) => pairs.forEach((pair) => {
    if (!pair.panel.hidden && !pair.button.contains(event.target) && !pair.panel.contains(event.target)) close(pair);
  }));
  let data;
  pairs[0].panel.addEventListener('click', (event) => {
    const preset = event.target.closest('[data-days]')?.dataset.days; if (!preset) return;
    if (preset === 'reset') reset();
    else if (data) {
      const end = data.dataRange.to, date = new Date(`${end}T00:00:00Z`);
      if (preset !== 'all') date.setUTCDate(date.getUTCDate() - Number(preset) + 1);
      const start = preset === 'all' ? data.dataRange.from : date.toISOString().slice(0, 10);
      changeRange({ from: start < data.dataRange.from ? data.dataRange.from : start, to: end });
    }
    close(pairs[0]);
  });
  // Update the period synchronously from state, including while a new response is held.
  function positionPeriod() {
    if (!data) return;
    pairs[0].button.textContent = `${rangeLabel(selectedPeriod(getState(), data.dataRange))} ▾`;
  }
  function update(next, state) {
    data = next; positionPeriod();
    document.querySelector('#as-of').textContent = data ? ` · ${dateLabel(data.asOf)}` : '';
    pairs[0].button.title = data?.previous ? `Compared with ${rangeLabel(data.previous)}` : 'No full preceding comparison period';
    const issues = document.querySelector('#issues'), coverage = document.querySelector('#coverage');
    document.querySelector('#issue-count').textContent = data?.issues.length || 0;
    const notes = data?.summary.comparisonNotes.filter((note) => note.metric === null || note.metric === state.metric) || [];
    document.querySelector('#coverage-dot').hidden = !notes.length;
    coverage.replaceChildren(...notes.map((note) => el('p', { title: coverageNote(note) }, `${note.service}: ${note.metric ? `${{ errorRate: 'error rate', p95Ms: 'p95', costPerDay: 'spend' }[note.metric]} ` : ''}${note.observed} of ${note.expected} days`)));
    const signature = JSON.stringify(data?.issues || []);
    if (issues.dataset.signature === signature) return;
    issues.dataset.signature = signature;
    const labels = { 'missing-day': ['no data', 'left blank'], duplicate: ['duplicate', 'counted once'], conflict: ['conflicting row', 'quarantined'], 'invalid-cost': ['invalid spend', 'left blank'], 'missing-p95': ['no p95', 'left blank'] };
    issues.replaceChildren(...(data?.issues || []).map((issue) => {
      const [problem, action] = labels[issue.kind] || [issue.kind, issue.action];
      const row = el('div', { class: 'issue', title: `${issue.message} ${issue.action}` });
      row.append(el('p', {}, `${issue.date ? dateLabel(issue.date) : 'Source'} · ${issue.service || 'source'}`),
        el('p', {}, problem), el('p', { class: 'muted' }, action));
      return row;
    }));
  }
  return { update, positionPeriod };
}
