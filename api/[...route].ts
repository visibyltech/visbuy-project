import app from '../server';

// Route every /api/* request through the existing Express application.
// Keep API endpoints, authentication middleware and JSON error handling in server.ts.
export default app;
