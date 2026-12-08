import app from './server';

// Static import is required so Vercel bundles the Express app and all route code
// into the serverless function. A runtime dynamic import of server.ts can fail
// with FUNCTION_INVOCATION_FAILED because the TypeScript source is not bundled.
export default app;
