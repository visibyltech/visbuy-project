import app from '../api-handler';

// Let the Express application consume the original request stream itself.
// This is required for req.rawBody to be captured for Paystack/Flutterwave
// webhook signature verification; Vercel's default parser would consume it first.
export const config = { api: { bodyParser: false } };

// Export the Express application as the Vercel Node.js function handler.
export default app;
