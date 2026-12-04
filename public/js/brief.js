import { el, dateLabel, format } from './format.js';
export function createBrief(root, { select, retry, reset }) {
  const today = el('p', { class: 'today' }, 'Today'), headline = el('h1');
  const rows = el('div', { class: 'reason-rows' });
  const button = el('button', { type: 'button', class: 'primary' });
  root.append(today, headline, rows, button);
  let action;
  button.addEventListener('click', () => action?.());
  return (data, state, error) => {
    today.textContent = 'Today'; rows.replaceChildren(); rows.hidden = true; button.hidden = true;
    if (error) {
      const invalidDates = error.status === 400 && Boolean(state.from || state.to);
      headline.textContent = "Couldn't load the data."; button.textContent = invalidDates ? 'Reset dates' : 'Retry';
      button.hidden = false; action = invalidDates ? reset : retry; return;
    }
    if (!data) { headline.textContent = '—'; return; }
    if (data.headline.kind === 'nomatch') { headline.textContent = `No service matches “${state.q || state.service}”.`; return; }
    if (data.headline.kind === 'steady') {
      headline.textContent = state.service ? `${state.service} is steady.` : `All ${data.services.length} services are steady.`; return;
    }
    const names = data.headline.services, culprit = data.services.find((entry) => entry.service === names[0]);
    today.textContent = `Today${culprit.latestOnset ? ` · since ${dateLabel(culprit.latestOnset)}` : ''}`;
    headline.replaceChildren();
    if (names.length <= 2) {
      names.forEach((name, index) => { if (index) headline.append(' and '); headline.append(el('span', { class: 'headline-service' }, name)); });
      headline.append(names.length === 1 ? ' is getting worse.' : ' are getting worse.');
    } else {
      headline.append(el('span', { class: 'headline-service' }, names[0]), ' and other services are getting worse.');
    }
    for (const reason of culprit.latestReasons) {
      const row = el('div', { class: 'reason-row' });
      row.append(el('span', { class: 'reason-label' }, reason.metric === 'errorRate' ? 'Errors' : 'p95'),
        el('span', { class: 'reason-values' }, `${format(reason.metric, reason.before)} → ${format(reason.metric, reason.after)}`)); rows.append(row);
    }
    rows.hidden = false; button.hidden = false;
    button.textContent = state.service ? 'Show all' : `Open ${names[0]}`;
    action = () => select(state.service ? '' : names[0]);
  };
}
