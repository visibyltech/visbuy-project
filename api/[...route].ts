import app from '../api-handler.js';

// Preserve the raw request stream for Paystack/Flutterwave webhook signatures.
export const config = { api: { bodyParser: false } };

export default app;
