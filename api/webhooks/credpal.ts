import type { VercelRequest, VercelResponse } from '@vercel/node';
import app from '../../api-handler.js';

// Preserve the raw request stream for CredPal webhook signature verification.
export const config = { api: { bodyParser: false } };

export default function handler(req: VercelRequest, res: VercelResponse) {
  const queryIndex = (req.url || '').indexOf('?');
  const query = queryIndex >= 0 ? (req.url || '').slice(queryIndex) : '';
  req.url = '/api/webhooks/credpal' + query;
  return app(req, res);
}
