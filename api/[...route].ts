import type { VercelRequest, VercelResponse } from '@vercel/node';
import app from '../api-handler.js';

// Vercel's catch-all function can receive the path relative to /api.
// Normalize it to the full Express route while preserving query parameters.
export const config = { api: { bodyParser: false } };

export default function handler(req: VercelRequest, res: VercelResponse) {
  const currentUrl = req.url || '/';
  const queryIndex = currentUrl.indexOf('?');
  const pathname = queryIndex >= 0 ? currentUrl.slice(0, queryIndex) : currentUrl;
  const query = queryIndex >= 0 ? currentUrl.slice(queryIndex) : '';
  req.url = pathname === '/api' || pathname.startsWith('/api/')
    ? pathname + query
    : '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname) + query;
  return app(req, res);
}
