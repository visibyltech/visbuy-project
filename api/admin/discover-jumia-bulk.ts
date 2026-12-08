import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleExpressRequest } from '../../api-handler';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  return handleExpressRequest(req, res);
}
