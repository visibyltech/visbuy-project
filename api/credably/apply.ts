import type { VercelRequest, VercelResponse } from '@vercel/node';
import app from '../../api-handler.js';

// Reuse this already-deployed function for CredPal's explicit API paths.
// Vercel rewrites these URLs here so no additional serverless functions are created.
export const config = { api: { bodyParser: false } };

export default function handler(req: VercelRequest, res: VercelResponse) {
  const url = new URL(req.url || '/', 'https://visbuy.internal');
  const route = url.searchParams.get('__visbuy_route');

  if (route === 'credpal-session') {
    req.url = '/api/credpal/sessions';
  } else if (route === 'credpal-webhook') {
    req.url = '/api/webhooks/credpal';
  }

  return app(req, res);
}
