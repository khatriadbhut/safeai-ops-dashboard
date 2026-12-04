import { createState } from './state.js';
import { createApi } from './api.js';
import { renderRing } from './ring.js';
import { renderBrief } from './brief.js';
import { createNumbers } from './numbers.js';
import { createChart } from './chart.js';
import { renderFooter } from './footer.js';

const $ = (selector) => document.querySelector(selector);
const store = createState({ location: window.location, history: window.history, events: window });
const api = createApi();
let data, timer;
const select = (service) => store.set({ service, q: service }, 'select');
const reset = () => store.set({ from: '', to: '' }, 'range');
const numbers = createNumbers($('#numbers'), (metric) => store.set({ metric }, 'metric'));
const chart = createChart($('#chart'), store.get, (range) => store.set(range, 'range'));
function renderFind(state) {
  if ($('#find').value !== (state.q || state.service)) $('#find').value = state.q || state.service;
  $('#clear').hidden = !state.q && !state.service;
  $('#key-hint').hidden = !$('#clear').hidden;
}
function render(error) {
  const state = store.get();
  renderFind(state);
  renderBrief($('#brief'), data, state, { select, reset, retry: load, error });
  renderRing($('#ring'), data, state, select);
  numbers(data, state);
  chart.update(data);
  renderFooter($('#footer'), data?.issues);
  for (const selector of ['#ring', '#numbers', '#chart-section', '#footer']) $(selector).hidden = Boolean(error);
  $('#footer').hidden = Boolean(error) || !data;
  document.body.dataset.status = error ? 'error' : data ? 'ready' : 'loading';
}
async function load() {
  clearTimeout(timer);
  try {
    const result = await api.load(store.get());
    if (!result) return;
    data = result; render();
  } catch (error) { data = undefined; render(error); }
}
store.subscribe((state, source) => {
  renderFind(state);
  if (source === 'metric') {
    renderRing($('#ring'), data, state, select); numbers(data, state); chart.update(data); return;
  }
  api.invalidate(); clearTimeout(timer);
  if (source === 'range') chart.positionBand();
  timer = setTimeout(load, source === 'range' ? 150 : source === 'filter' ? 120 : 0);
});
$('#find').addEventListener('input', (event) => store.set({ q: event.target.value, service: '' }, 'filter'));
$('#clear').addEventListener('click', () => store.set({ q: '', service: '' }, 'filter'));
$('#find').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { event.preventDefault(); store.set({ q: '', service: '' }, 'filter'); }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  const editing = event.target.closest('input, textarea, select, [contenteditable]');
  if (!editing) { event.preventDefault(); $('#find').focus(); }
});
render(); load();
