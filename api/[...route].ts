// Load the shared Express API lazily so startup failures are visible in function logs.
export default async function handler(req: any, res: any) {
  try {
    // Vercel functions must not start the standalone local development server.
    process.env.VERCEL = process.env.VERCEL || '1';
    const { default: app } = await import('../server.ts');
    return app(req, res);
  } catch (error) {
    console.error('[VISBUY_API_BOOT_ERROR]', error);
    return res.status(500).json({
      error: 'VISBUY_API_BOOT_ERROR',
      message: error instanceof Error ? error.message : 'Unknown API startup error',
    });
  }
}
