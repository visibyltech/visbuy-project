import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleExpressRequest } from '../../../api-handler.ts';

export default function handler(req: VercelRequest, res: VercelResponse) {
  return handleExpressRequest(req, res);
}
