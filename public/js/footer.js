import { el, dateLabel } from './format.js';
export function renderFooter(root, issues = []) {
  const signature = JSON.stringify(issues);
  if (root.issueSignature === signature) return;
  root.issueSignature = signature;
  const open = root.querySelector('details')?.open || false;
  const details = el('details'); details.open = open;
  details.append(el('summary', {}, `${issues.length} data issues handled`));
  for (const issue of issues) {
    const row = el('div', { class: 'issue', id: issue.id });
    row.append(el('span', {}, issue.date ? dateLabel(issue.date) : 'Source'), el('span', {}, issue.service || 'Source'),
      el('span', {}, issue.message), el('span', { class: 'muted' }, issue.action));
    details.append(row);
  }
  root.replaceChildren(details);
}
