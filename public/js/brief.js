import { el, format, dateLabel, rangeLabel } from './format.js';
function nameButton(name) {
  const button = el('button', { type: 'button', class: 'headline-name', 'data-service': name }, name);
  return button;
}
function updateChildren(target, nodes) {
  nodes.forEach((next, index) => {
    const current = target.childNodes[index];
    if (!current || current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
      if (current) current.replaceWith(next); else target.append(next);
    } else if (next.nodeType === 3) {
      if (current.textContent !== next.textContent) current.textContent = next.textContent;
    } else {
      for (const attribute of [...current.attributes]) if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
      for (const attribute of next.attributes) current.setAttribute(attribute.name, attribute.value);
      updateChildren(current, [...next.childNodes]);
    }
  });
  while (target.childNodes.length > nodes.length) target.lastChild.remove();
}
export function renderBrief(root, data, state, { select, reset, retry, error }) {
  root.actions = { select, reset, retry };
  if (!root.bound) {
    root.bound = true;
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.service) root.actions.select(button.dataset.service);
      else if (button.dataset.action) root.actions[button.dataset.action]();
    });
  }
  if (error) {
    const retryButton = el('button', { type: 'button', class: 'retry', 'data-action': 'retry' }, 'Retry');
    const children = [el('h1', {}, "Couldn't load the data."), el('p', { class: 'reason' }, error.message), retryButton];
    if (state.from || state.to) {
      const resetButton = el('button', { class: 'link', type: 'button', 'data-action': 'reset' }, 'Reset dates');
      children.push(resetButton);
    }
    updateChildren(root, children); return;
  }
  if (!data) { root.replaceChildren(el('div', { class: 'headline-skeleton', 'aria-label': 'Loading' })); return; }
  const scope = el('p', { class: 'scope', title: 'A comparison requires a full preceding calendar window of the same length.' });
  const selected = data.services.find((entry) => entry.service === state.service);
  scope.textContent = data.headline.kind === 'nomatch' ? `No match · ${rangeLabel(data.period)}` :
    `${selected ? `${selected.service} · ${selected.region}` : 'All services'} · ${rangeLabel(data.period)}${data.previous ? ` vs ${rangeLabel(data.previous)}` : ' · nothing earlier to compare'}`;
  if (state.from || state.to) {
    const button = el('button', { class: 'link', type: 'button', 'data-action': 'reset' }, 'Reset');
    scope.append(' · ', button);
  }
  const headline = el('h1');
  const names = data.headline.services;
  if (data.headline.kind === 'nomatch') headline.textContent = `No service or region matches “${state.q}”.`;
  else if (data.headline.kind === 'worse') {
    if (names.length <= 2) {
      headline.append(nameButton(names[0]));
      if (names.length === 2) headline.append(' and ', nameButton(names[1]));
      headline.append(names.length === 1 ? ' is getting worse.' : ' are getting worse.');
    } else headline.textContent = `${names.length} services are getting worse.`;
  } else if (selected) headline.append(nameButton(selected.service), ' is steady.');
  else headline.textContent = `All ${names.length} services are steady.`;
  const reason = el('p', { class: 'reason' });
  if (data.headline.kind === 'worse') {
    const culprit = data.services.find((entry) => entry.service === names[0]);
    if (culprit.latestOnset) reason.append(`Since ${dateLabel(culprit.latestOnset)}`);
    for (const item of culprit.latestReasons) {
      if (reason.childNodes.length) reason.append(' · ');
      const pair = el('span', { class: 'reason-pair' }, `${item.metric === 'errorRate' ? 'errors' : 'p95'} `);
      pair.append(el('span', { class: 'reason-values' }, `${format(item.metric, item.before)} → ${format(item.metric, item.after)}`));
      reason.append(pair);
    }
  } else if (data.headline.kind === 'steady') reason.textContent = 'No service crossed the alert thresholds in the last 7 days.';
  updateChildren(root, [scope, headline, reason]);
}
