import type { VercelRequest, VercelResponse } from '@vercel/node';

export async function handleExpressRequest(req: VercelRequest, res: VercelResponse) {
  try {
    process.env.VERCEL = process.env.VERCEL || '1';
    const { default: app } = await import('./server.ts');
    return app(req, res);
  } catch (error) {
    console.error('[VISBUY_API_BOOT_ERROR]', error);
    return res.status(500).json({ error: 'VISBUY_API_BOOT_ERROR', message: error instanceof Error ? error.message : 'Unknown API startup error' });
  }
}
