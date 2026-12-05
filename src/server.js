import { createServer as httpServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanRecords } from './data/clean.js';
import { addDays, isIsoDate } from './data/dates.js';
import { dataRange, listServices, selectRows, view } from './data/metrics.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const raw = JSON.parse(await readFile(resolve(ROOT, 'data/service-usage.json'), 'utf8'));
const { rows, issues } = cleanRecords(raw);
const services = listServices(rows);
const bounds = dataRange(rows);
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function roundResponse(key, value) {
  if (typeof value !== 'number' || Number.isInteger(value)) return value;
  const places = ['errorRate', 'previousErrorRate'].includes(key) || (['before', 'after', 'value'].includes(key) && this.metric === 'errorRate') ? 8 : 2;
  return Number(value.toFixed(places));
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body, roundResponse));
}

function parseFilters(params, isView = false) {
  const service = params.get('service')?.trim().toLowerCase() || undefined;
  const from = params.get('from') || (isView ? [bounds.from, addDays(bounds.to, -6)].sort().at(-1) : bounds.from);
  const to = params.get('to') || bounds.to;
  if (service && !services.includes(service)) throw new Error('Unknown service.');
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) {
    throw new Error('Dates must be valid calendar dates in YYYY-MM-DD form.');
  }
  if (from && to && from > to) throw new Error('from must be on or before to.');
  if (isView && (from < bounds.from || to > bounds.to)) throw new Error('Dates must be inside the data range.');
  return { service, from, to, q: params.get('q') || '' };
}

function isInsidePublic(path) {
  const location = relative(PUBLIC, path);
  return location !== '..' && !location.startsWith(`..${sep}`) && !isAbsolute(location);
}

async function serveStatic(response, pathname) {
  const target = resolve(PUBLIC, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!isInsidePublic(target)) {
    json(response, 403, { error: 'Path traversal is not allowed.' });
    return;
  }
  try {
    // Check symlinks too, so a file inside public cannot expose an outside file.
    const actual = await realpath(target);
    if (!isInsidePublic(actual)) {
      json(response, 403, { error: 'Path traversal is not allowed.' });
      return;
    }
    const content = await readFile(actual);
    response.writeHead(200, { 'Content-Type': CONTENT_TYPES[extname(actual).toLowerCase()] || 'application/octet-stream' });
    response.end(content);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) {
      json(response, 404, { error: 'File not found.' });
      return;
    }
    throw error;
  }
}

async function dispatchRequest(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    json(response, 405, { error: 'Only GET requests are supported.' });
    return;
  }
  let pathname;
  let params;
  try {
    // Decode before URL normalisation can erase a traversal attempt's dot segments.
    const rawPath = request.url.split('?')[0];
    pathname = decodeURIComponent(rawPath);
    if (pathname.includes('\0')) throw new Error('Invalid path.');
    if (pathname.includes('\\') || pathname.split('/').includes('..')) {
      json(response, 403, { error: 'Path traversal is not allowed.' });
      return;
    }
    params = new URL(request.url, 'http://localhost').searchParams;
  } catch {
    json(response, 400, { error: 'Invalid request URL.' });
    return;
  }
  if (!pathname.startsWith('/api/') && pathname !== '/api') {
    await serveStatic(response, pathname);
    return;
  }
  serveApi(response, pathname, params);
}

function serveApi(response, pathname, params) {
  const routes = new Set(['/api/services', '/api/usage', '/api/issues', '/api/health', '/api/view']);
  if (!routes.has(pathname)) {
    json(response, 404, { error: 'API route not found.' });
    return;
  }
  let filters;
  try {
    filters = parseFilters(params, pathname === '/api/view');
  } catch (error) {
    json(response, 400, { error: error.message });
    return;
  }
  switch (pathname) {
    case '/api/view':
      json(response, 200, view(rows, issues, filters));
      break;
    case '/api/services':
      json(response, 200, services);
      break;
    case '/api/usage':
      json(response, 200, selectRows(rows, filters));
      break;
    case '/api/issues':
      json(response, 200, issues);
      break;
    case '/api/health':
      json(response, 200, { status: 'ok', asOf: bounds.to, rows: rows.length, issues: issues.length });
      break;
  }
}

/** Shared request handler for the local server and Vercel Function. */
export function handleRequest(request, response) {
  return dispatchRequest(request, response).catch(() => {
    json(response, 500, { error: 'Internal server error.' });
  });
}

/** Create an unbound HTTP server using the dataset loaded once when this module boots. */
export function createServer() {
  return httpServer(handleRequest);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.listen(process.env.PORT || 3000, '127.0.0.1', () => {
    console.log(`Operations dashboard: http://127.0.0.1:${server.address().port}`);
  });
}
