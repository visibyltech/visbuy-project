import type { VercelRequest, VercelResponse } from '@vercel/node';
import app from '../../api-handler.js';

// Route this dedicated Vercel function through the shared Express application.
// Pin the Express path because Vercel may expose a nested function's URL
// relative to the function rather than the original /api path.
export const config = { api: { bodyParser: false } };

export default function handler(req: VercelRequest, res: VercelResponse) {
  const queryIndex = (req.url || '').indexOf('?');
  const query = queryIndex >= 0 ? (req.url || '').slice(queryIndex) : '';
  req.url = '/api/credpal/sessions' + query;
  return app(req, res);
}
