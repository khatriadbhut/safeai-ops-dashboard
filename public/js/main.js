import { createState } from './state.js';
import { createApi } from './api.js';
import { createRing } from './ring.js';
import { createBrief } from './brief.js';
import { createCards } from './cards.js';
import { createPopovers } from './popovers.js';

const $ = (selector) => document.querySelector(selector);
const store = createState({ location: window.location, history: window.history, events: window });
const api = createApi();
let data, timer, error;
const select = (service) => {
  const state = store.get();
  store.set({ service, q: state.q.trim().toLowerCase() === state.service ? '' : state.q }, 'select');
};
const reset = () => store.set({ from: '', to: '' }, 'range');
function changeRange(range, source = 'range') {
  if (source === 'range-commit') { clearTimeout(timer); timer = setTimeout(load, 150); }
  else store.set(range, source);
}
const ring = createRing($('#ring'), select);
const brief = createBrief($('#brief'), { select, reset, retry: load });
const cards = createCards($('#cards'), store.get, (metric) => store.set({ metric }, 'metric'), changeRange, select);
const popovers = createPopovers(store.get, changeRange, reset);
function renderFind(state) {
  if ($('#find').value !== (state.q || state.service)) $('#find').value = state.q || state.service;
  $('#clear').hidden = !state.q && !state.service; $('#key-hint').hidden = !$('#clear').hidden;
}
function render() {
  const state = store.get(); renderFind(state); brief(data, state, error); ring.update(data, state); cards.update(data, state); popovers.update(data, state);
  $('#ring').hidden = $('#cards').hidden = Boolean(error);
  $('.blob.violet').classList.toggle('needs-action', Boolean(data?.summary.latestNeedAction));
  document.body.dataset.status = error ? 'error' : data ? 'ready' : 'loading';
}
async function load() {
  clearTimeout(timer); document.body.dataset.loading = 'true';
  try {
    const result = await api.load(store.get()); if (!result) return;
    data = result; error = undefined; render(); document.body.dataset.loading = 'false';
  } catch (failure) { error = failure; render(); document.body.dataset.loading = 'false'; }
}
store.subscribe((state, source) => {
  renderFind(state);
  if (source === 'metric') { render(); return; }
  api.invalidate(); clearTimeout(timer); document.body.dataset.loading = 'true';
  cards.positionBands(); popovers.positionPeriod();
  if (source !== 'drag') timer = setTimeout(load, source === 'range' ? 150 : source === 'filter' ? 120 : 0);
});
$('#find').addEventListener('input', (event) => {
  const q = event.target.value, exact = data?.order.find((name) => name === q.trim().toLowerCase());
  store.set({ q, service: exact || '' }, 'filter');
});
$('#clear').addEventListener('click', () => store.set({ q: '', service: '' }, 'filter'));
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;
  if (event.key === 'Escape') { event.preventDefault(); store.set({ q: '', service: '' }, 'filter'); return; }
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (!event.target.closest('input, textarea, select, [contenteditable]')) { event.preventDefault(); $('#find').focus(); }
});
render(); load();
