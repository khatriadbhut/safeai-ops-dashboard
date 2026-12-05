// Vercel rewrites /api/* here while preserving the original URL and query string.
export { handleRequest as default } from '../src/server.js';
