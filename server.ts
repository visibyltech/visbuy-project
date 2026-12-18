import crypto from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand, CreateBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { cert, getApps as getAdminApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { fileURLToPath } from 'url';
import { ALL_54_AFRICAN_COUNTRIES } from './src/data/africanCountries.js';
import { PRODUCTS } from './src/data/products.js';

// Shared Nigeria FX configuration used by payment initialization and webhook finalization.
const nigeriaCurrency = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === 'NG')!;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Allow the native Capacitor WebView and the official storefront to call the same API.
const allowedOrigins = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost', 'https://shop.visibyltechnologies.biz']);
app.use((req, res, next) => {
  const origin = String(req.headers.origin || '');
  if (allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  next();
});

// Firebase project identity used when validating Firebase ID tokens.
const firebaseConfig = {
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'visbuy-3d76d',
};


app.use(express.json({ verify: (req: any, _res, buffer) => { req.rawBody = Buffer.from(buffer); } }));

// In-memory backend ledger & storage
const orderLedger: any[] = [];
const paymentTransactions: any[] = [];
const rewardsWithdrawals: any[] = [];

interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken?: string;
}

interface AuthedRequest extends Request {
  auth?: VerifiedAuthUser;
}

// In-memory replay & duplicate transaction guard + webhook log
const redeemedReferences = new Map<
  string,
  { uid: string; amountNgn: number; verifiedAt: string; purpose: string }
>();
const webhookEvents: Array<{ event: string; reference: string; receivedAt: string }> = [];

// Cached Google x509 public certs for Firebase ID Token verification (no IAM needed)
let cachedCerts: { keys: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAt) {
    return cachedCerts.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const keys = (await resp.json()) as Record<string, string>;
  cachedCerts = { keys, expiresAt: now + maxAgeMs };
  return keys;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedAuthUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key ID');
  }
  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing certificate');
  }
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(cert, base64UrlDecode(signatureB64));
  if (!validSig) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if ((process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '') && payload.aud !== firebaseConfig.projectId) {
    throw new Error('Token audience mismatch');
  }
  if (
    firebaseConfig.projectId &&
    payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`
  ) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing subject');
  }
  if (!payload.exp || payload.exp < nowSec) {
    throw new Error('Token expired');
  }
  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified),
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(token);
    req.auth = { ...user, idToken: token };
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid authentication token',
    });
  }
}

function validateExternalHttpsUrl(rawUrl: string, allowedHosts?: string[]): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('External API URL must use HTTPS');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '169.254.169.254' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Blocked private or loopback host');
  }
  if (allowedHosts && !allowedHosts.includes(host)) {
    throw new Error('Host not in allowlist');
  }
  return parsed;
}


// CredPal Connect BNPL: create a server-side checkout session and fulfil only from a verified webhook.
function credpalFindString(value: any, keys: string[]): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  for (const key of keys) if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim();
  for (const child of Object.values(value)) { const found = credpalFindString(child, keys); if (found) return found; }
  return undefined;
}
function credpalVerifySignature(rawBody: Buffer, header: string, secret: string): boolean {
  const parts = Object.fromEntries(header.split(',').map(part => {
    const index = part.indexOf('=');
    return index > 0 ? [part.slice(0, index).trim(), part.slice(index + 1).trim()] : ['', ''];
  }).filter(([key]) => Boolean(key)));
  const timestamp = String(parts.t || '');
  const received = String(parts.v1 || '');
  if (!/^\\d{10}$/.test(timestamp) || !/^[a-f0-9]{128}$/i.test(received)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha512', secret).update(timestamp + '.' ).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'hex'); const b = Buffer.from(received, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
app.post('/api/credpal/sessions', requireAuth, async (req: AuthedRequest, res: Response) => {
  const apiKey = process.env.CREDPAL_API_KEY;
  const baseUrl = process.env.CREDPAL_BASE_URL || 'https://sandbox.credpal.com/api/connect';
  if (!apiKey) return res.status(503).json({ error: 'CredPal API key is not configured on the server.' });
  if (req.body?.currency !== 'NGN' || req.body?.countryCode !== 'NG') return res.status(400).json({ error: 'CredPal checkout is currently available for Nigerian Naira orders only.' });
  const amountNgn = Number(req.body?.amountNgn);
  const amountKobo = Math.round(amountNgn * 100);
  const orderId = String(req.body?.orderId || '');
  const orderData = req.body?.orderData;
  const customer = req.body?.customer || {};
  const item = Array.isArray(req.body?.items) ? req.body.items[0] : null;
  if (!Number.isSafeInteger(amountKobo) || amountKobo < 100 || !/^[-a-zA-Z0-9_]{6,100}$/.test(orderId)
      || !customer.email || !customer.phone || !customer.name || !orderData || !item || req.body.items.length !== 1 || Number(item.quantity) !== 1) {
    return res.status(400).json({ error: 'Complete customer details and one product are required for CredPal checkout.' });
  }
  try {
    const parsedBase = new URL(baseUrl);
    if (parsedBase.protocol !== 'https:' || !['sandbox.credpal.com','api.credpal.com'].includes(parsedBase.hostname)) throw new Error('CREDPAL_BASE_URL must be CredPal’s official sandbox or live API URL.');
    const db = getVerifiedPaymentFirestore();
    const productId = String(item.productId || '');
    const productSnapshot = await db.collection('products').doc(productId).get();
    const catalogProduct: any = productSnapshot.exists ? productSnapshot.data() : PRODUCTS.find((p: any) => p.id === productId);
    const priceUsd = Number(catalogProduct?.basePriceUSD);
    if (!catalogProduct || !Number.isFinite(priceUsd) || priceUsd <= 0 || String(item.name) !== String(catalogProduct.name)) {
      return res.status(409).json({ error: 'The selected product could not be validated. Refresh the product and try again.' });
    }
    const minimumProductNgn = Math.round(priceUsd * nigeriaCurrency.exchangeRateToUSD);
    if (amountNgn < minimumProductNgn) return res.status(409).json({ error: 'Checkout amount is below the verified product price.' });
    const reference = 'VISBUY_' + req.auth!.uid.slice(0, 10) + '_' + crypto.randomUUID().replace(/-/g, '');
    const payload = {
      amount: amountKobo, currency: 'NGN', reference,
      items: [{ name: String(item.name).slice(0, 160), quantity: 1, unit_amount: amountKobo, sku: productId, description: String(item.name).slice(0, 240), image_url: String(item.imageUrl || '') }],
      customer: { email: String(customer.email).trim(), phone: String(customer.phone).trim() },
      redirect_url: 'https://shop.visibyltechnologies.biz/checkout?credpal=return',
      cancel_url: 'https://shop.visibyltechnologies.biz/checkout?credpal=cancelled',
      metadata: { order_id: orderId, user_id: req.auth!.uid },
      expires_in_minutes: 60, recovery_enabled: true
    };
    const response = await fetch(new URL(parsedBase.toString().replace(/\\/+$/, '') + '/v1/checkout/sessions'), {
      method: 'POST', headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload)
    });
    const raw = await response.text(); let data: any = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: raw.slice(0, 300) }; }
    if (!response.ok) return res.status(502).json({ error: data?.message || data?.error || 'CredPal could not create the checkout session.', providerStatus: response.status });
    const sessionId = credpalFindString(data, ['id','session_id','sessionId']);
    const clientSecret = credpalFindString(data, ['client_secret','clientSecret']);
    if (!sessionId || !clientSecret) return res.status(502).json({ error: 'CredPal returned an incomplete checkout session. Check the CredPal API response format.' });
    await db.collection('pendingPaymentIntents').doc(reference).create({
      uid: req.auth!.uid, provider: 'credpal', reference, sessionId, amountKobo, amountNgn,
      currency: 'NGN', orderId, orderData, customer, paymentMode: 'bnpl',
      status: 'awaiting_payment', createdAt: new Date().toISOString()
    });
    return res.status(201).json({ sessionId, clientSecret, reference });
  } catch (error) {
    console.error('CredPal session creation failed:', error);
    return res.status(502).json({ error: error instanceof Error ? error.message : 'CredPal checkout initialization failed.' });
  }
});

app.post('/api/webhooks/credpal', async (req: any, res: Response) => {
  const secret = process.env.CREDPAL_WEBHOOK_SECRET;
  const rawBody: Buffer | undefined = req.rawBody;
  const signature = String(req.headers['x-credpal-signature'] || '');
  if (!secret || !rawBody || !credpalVerifySignature(rawBody, signature, secret)) {
    return res.status(401).json({ received: false, error: 'Invalid CredPal webhook signature.' });
  }
  let event: any;
  try { event = JSON.parse(rawBody.toString('utf8')); } catch { return res.status(400).json({ received: false }); }
  const eventId = String(event?.id || req.headers['x-credpal-event-id'] || '');
  const eventType = String(event?.type || req.headers['x-credpal-event'] || '');
  const data = event?.data || {};
  const reference = String(data?.reference || data?.order?.reference || '');
  if (!eventId || !reference) return res.status(400).json({ received: false, error: 'CredPal event ID and order reference are required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const eventRef = db.collection('paymentWebhookEvents').doc('credpal_' + crypto.createHash('sha256').update(eventId).digest('hex'));
    const existingEvent = await eventRef.get();
    if (existingEvent.exists) return res.status(200).json({ received: true, duplicate: true });
    const intentRef = db.collection('pendingPaymentIntents').doc(reference);
    const intentSnapshot = await intentRef.get();
    if (!intentSnapshot.exists || intentSnapshot.data()?.provider !== 'credpal') {
      await eventRef.create({ provider: 'credpal', eventId, eventType, reference, ignored: true, receivedAt: new Date().toISOString() });
      return res.status(200).json({ received: true, ignored: true });
    }
    const intent: any = intentSnapshot.data();
    const status = String(data?.status || '').toLowerCase();
    const confirmed = eventType === 'order.created' && status === 'confirmed';
    const updates: any = { lastEventType: eventType, lastEventId: eventId, providerStatus: status, updatedAt: new Date().toISOString() };
    if (confirmed) {
      const order = {
        ...intent.orderData, id: intent.orderId, ownerUid: intent.uid,
        orderNumber: 'VB-' + Math.floor(100000 + Math.random() * 900000) + '-NG',
        date: new Date().toISOString(), paymentMethod: 'Buy Now, Pay Later · CredPal',
        paymentStatus: 'PAID', paymentReference: reference, paymentAmountKobo: intent.amountKobo,
        paymentProvider: 'credpal', deliveryStatus: 'ORDER_CONFIRMED',
        trackingNumber: 'VBLOG-NG-' + Math.floor(10000000 + Math.random() * 90000000),
        createdAt: new Date().toISOString(), credpalOrderId: String(data?.id || '')
      };
      const orderRef = db.collection('users').doc(intent.uid).collection('orders').doc(intent.orderId);
      await db.runTransaction(async transaction => {
        const [currentOrder, currentEvent] = await Promise.all([transaction.get(orderRef), transaction.get(eventRef)]);
        if (!currentOrder.exists) transaction.set(orderRef, order);
        else transaction.set(orderRef, { paymentStatus: 'PAID', paymentReference: reference, paymentProvider: 'credpal', updatedAt: new Date().toISOString() }, { merge: true });
        if (!currentEvent.exists) transaction.create(eventRef, { provider: 'credpal', eventId, eventType, reference, confirmed: true, receivedAt: new Date().toISOString() });
        transaction.set(intentRef, { ...updates, status: 'confirmed', confirmedAt: new Date().toISOString() }, { merge: true });
        transaction.set(db.collection('paymentVerifications').doc(reference), {
          uid: intent.uid, email: String(intent.customer?.email || ''), amountKobo: intent.amountKobo,
          amountNgn: intent.amountNgn, currency: 'NGN', status: 'success', provider: 'credpal',
          reference, paymentMode: 'bnpl', verifiedAt: new Date().toISOString(), source: 'webhook'
        }, { merge: true });
      });
    } else {
      await db.runTransaction(async transaction => {
        const currentEvent = await transaction.get(eventRef);
        if (!currentEvent.exists) transaction.create(eventRef, { provider: 'credpal', eventId, eventType, reference, providerStatus: status, receivedAt: new Date().toISOString() });
        transaction.set(intentRef, updates, { merge: true });
      });
    }
    return res.status(200).json({ received: true, confirmed });
  } catch (error) {
    console.error('CredPal webhook processing failed:', error);
    return res.status(500).json({ received: false, error: 'CredPal webhook processing failed.' });
  }
});

// Credably Merchant API integration (official v1 customer + installment flow)
function findStringDeep(value: unknown, keys: string[]): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  for (const candidate of Object.values(record)) {
    const found = findStringDeep(candidate, keys);
    if (found) return found;
  }
  return undefined;
}

function findBooleanDeep(value: unknown, keys: string[]): boolean | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    if (typeof record[key] === 'boolean') return record[key] as boolean;
  }
  for (const candidate of Object.values(record)) {
    const found = findBooleanDeep(candidate, keys);
    if (found !== undefined) return found;
  }
  return undefined;
}

function findArrayDeep(value: unknown): Array<Record<string, unknown>> | undefined {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object');
  }
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['data', 'items', 'results', 'products', 'customers']) {
    if (Array.isArray(record[key])) {
      return (record[key] as unknown[]).filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object');
    }
  }
  for (const candidate of Object.values(record)) {
    const found = findArrayDeep(candidate);
    if (found) return found;
  }
  return undefined;
}

function crediblyIdempotencyKey(uid: string, applicationNumber: string, action: string): string {
  return crypto.createHash('sha256').update(`visbuy:${uid}:${applicationNumber}:${action}`).digest('hex');
}

async function crediblyRequest(
  pathName: string,
  apiKey: string,
  baseOrigin: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; idempotencyKey?: string } = {}
): Promise<{ status: number; data: any }> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (method === 'POST') headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  const response = await fetch(new URL(`/v1${pathName}`, baseOrigin), {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify(options.body || {}) } : {}),
  });
  const raw = await response.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: raw.slice(0, 300) }; }
  if (!response.ok) {
    const message = data?.message || data?.error || `Credibly request failed (${response.status})`;
    const error = new Error(Array.isArray(message) ? message.join('; ') : String(message)) as Error & { status?: number; providerData?: unknown };
    error.status = response.status;
    error.providerData = data;
    throw error;
  }
  return { status: response.status, data };
}

app.post('/api/credably/apply', requireAuth, async (req: AuthedRequest, res: Response) => {
  const apiKey = process.env.CREDABLY_API_KEY;
  const baseUrl = process.env.CREDABLY_BASE_URL || 'https://api.credably.ng';
  const {
    applicationNumber, customerName, customerEmail, customerPhone, items,
  } = req.body as {
    applicationNumber?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    items?: Array<{ productId?: string; name?: string; quantity?: number; unitPriceNgn?: number }>;
  };

  if (!customerName || !customerEmail || !customerPhone || !Array.isArray(items) || items.length !== 1) {
    res.status(400).json({ error: 'Credibly financing currently requires one eligible product per application and complete customer contact details.' });
    return;
  }
  const item = items[0];
  if (!item.productId || !item.name || Number(item.quantity || 1) !== 1) {
    res.status(400).json({ error: 'Please apply for one unit of one product at a time through Credibly.' });
    return;
  }
  if (!apiKey) {
    res.status(503).json({ configured: false, isLiveCredibly: false, status: 'awaiting_credentials', providerMessage: 'Credibly API key is not configured.' });
    return;
  }

  const appRef = applicationNumber || `VISBUY_${req.auth!.uid}_${Date.now()}`;
  if (!Number.isFinite(Number(item.unitPriceNgn)) || Number(item.unitPriceNgn) <= 0) { res.status(400).json({ error: 'Invalid product amount.' }); return; }
  try {
    const paymentDb = getVerifiedPaymentFirestore();
    const savedProduct = await paymentDb.collection('products').doc(String(item.productId)).get();
    const catalogProduct = savedProduct.exists ? savedProduct.data() : PRODUCTS.find((product) => product.id === item.productId);
    const authoritativePrice = Number(catalogProduct?.basePriceUSD);
    const nigeria = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')!;
    const authoritativeNgn = Math.round(authoritativePrice * nigeria.exchangeRateToUSD);
    if (!catalogProduct || !Number.isFinite(authoritativePrice) || authoritativePrice <= 0
      || Number(item.unitPriceNgn) !== authoritativeNgn
      || String(item.name).trim() !== String(catalogProduct.name).trim()) {
      return res.status(409).json({ error: 'The product price or details changed. Refresh the product page and try again.' });
    }
    const validatedBase = validateExternalHttpsUrl(baseUrl, ['api.credably.ng']);
    const origin = validatedBase.origin;

    // Credably merchant catalog IDs are distinct from VISBUY's Firestore product IDs.
    const catalog = await crediblyRequest('/products?page=1&limit=100', apiKey, origin);
    let products = findArrayDeep(catalog.data) || [];
    const localSku = String(item.productId);
    const localName = String(item.name).trim().toLowerCase();
    const match = products.find((p) => {
      const sku = String(p.sku || p.SKU || p.externalId || p.externalReference || findStringDeep(p, ['sku', 'SKU', 'externalId']) || '').trim();
      const name = String(p.name || p.title || p.productName || '').trim().toLowerCase();
      return (sku && sku === localSku) || (name && name === localName);
    });
    let crediblyProductId = match ? findStringDeep(match, ['id', 'productId']) : undefined;

    // Automatically mirror a VISBUY product into Credably when it is missing.
    // A stable SKU lets later checkouts find and reuse the same merchant record.
    if (!crediblyProductId) {
      const createdProduct = await crediblyRequest('/products', apiKey, origin, {
        method: 'POST',
        idempotencyKey: crediblyIdempotencyKey('visbuy-catalog', localSku, 'product-create-v2'),
        body: {
          name: String(item.name).trim(),
          description: String(item.name).trim(),
          brand: String((item as any).brand || 'VISBUY').trim(),
          category: (() => { const raw = String((item as any).category || '').trim().toUpperCase(); return ['PHONE', 'TABLET', 'LAPTOP', 'ELECTRONICS'].includes(raw) ? raw : 'ELECTRONICS'; })(),
          sku: localSku,
          price: Number(item.unitPriceNgn),
          stockQuantity: Math.max(1, Number(item.quantity || 1)),
        },
      });
      crediblyProductId = findStringDeep(createdProduct.data, ['productId', 'id']);
      if (!crediblyProductId) {
        const refreshed = await crediblyRequest('/products?page=1&limit=100', apiKey, origin);
        products = findArrayDeep(refreshed.data) || [];
        const createdMatch = products.find((p) => {
          const sku = String(p.sku || p.SKU || p.externalId || p.externalReference || findStringDeep(p, ['sku', 'SKU', 'externalId']) || '').trim();
          const name = String(p.name || p.title || p.productName || '').trim().toLowerCase();
          return (sku && sku === localSku) || (name && name === localName);
        });
        crediblyProductId = createdMatch ? findStringDeep(createdMatch, ['id', 'productId']) : undefined;
      }
      if (!crediblyProductId) {
        throw new Error('Credably did not return the new product ID. Please retry checkout; no financing application was submitted.');
      }
    }

    // Find the Credably customer by phone before creating a new profile.
    let lookupData: any = null;
    try {
      const lookup = await crediblyRequest('/customers/lookup', apiKey, origin, {
        method: 'POST',
        idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'customer-lookup'),
        body: { phone: customerPhone },
      });
      lookupData = lookup.data;
    } catch (lookupError) {
      // Credably reports an unknown phone as an API error on some accounts.
      // Treat only that specific "not found" response as a new customer;
      // authentication, validation, rate-limit and service errors must still surface.
      const message = lookupError instanceof Error ? lookupError.message.toLowerCase() : '';
      const status = Number((lookupError as any)?.status || 0);
      const isMissingCustomer =
        status === 404 ||
        message.includes('no customer has this phone number') ||
        message.includes('customer not found') ||
        message.includes('no customer found');
      if (!isMissingCustomer) throw lookupError;
    }
    let customerId = lookupData ? findStringDeep(lookupData, ['customerId', 'id']) : undefined;
    let readyToApply = lookupData ? findBooleanDeep(lookupData, ['readyToApply', 'canApply']) : undefined;
    let customerWasJustCreated = false;

    if (!customerId) {
      const parts = customerName.trim().split(/\s+/);
      const firstName = parts.shift() || customerName.trim();
      const lastName = parts.join(' ') || firstName;
      const created = await crediblyRequest('/customers', apiKey, origin, {
        method: 'POST',
        idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'customer-create'),
        body: { firstName, lastName, email: customerEmail, phone: customerPhone },
      });
      customerId = findStringDeep(created.data, ['customerId', 'id']);
      readyToApply = findBooleanDeep(created.data, ['readyToApply', 'canApply']) ?? false;
      customerWasJustCreated = true;
      if (!customerId) {
        throw new Error('Credibly created the customer invite but did not return a customer ID. Contact Credably support with the request ID.');
      }
    }

    if (readyToApply === false) {
      if (!customerWasJustCreated) {
        await crediblyRequest(`/customers/${encodeURIComponent(customerId)}/resend-invite`, apiKey, origin, {
          method: 'POST',
          idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'customer-invite'),
        });
      }
      res.json({
        configured: true,
        isLiveCredibly: true,
        status: 'customer_invited',
        crediblyReference: customerId,
        providerMessage: 'Credably needs the customer to complete their profile from the secure invitation sent to their email before the credit application can proceed. No approval has been assumed.',
      });
      return;
    }

    // Credably must collect identity details such as date of birth directly
    // from the customer. Do not ask for those sensitive details on the VISBUY
    // checkout form. If the merchant API requires DOB before creating an
    // installment, send the customer to Credably's official customer portal
    // instead of leaving them stuck on a raw validation error.
    let started: { status: number; data: any };
    try {
      started = await crediblyRequest('/installments', apiKey, origin, {
        method: 'POST',
        idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'installment-start'),
        body: {
          productId: crediblyProductId,
          downPayment: 0,
          tenureMonths: 6,
          customerId,
        },
      });
    } catch (installmentError) {
      const providerMessage = installmentError instanceof Error ? installmentError.message : '';
      if (/dateOfBirth/i.test(providerMessage)) {
        res.json({
          configured: true,
          isLiveCredibly: true,
          status: 'awaiting_credentials',
          crediblyReference: customerId,
          checkoutUrl: 'https://customer.credably.ng',
          providerMessage: 'Credably needs the customer to complete their identity profile, including date of birth, in its secure customer portal before this installment can be created. Continue to Credably to complete those details. No financing decision or approval has been recorded yet.',
        });
        return;
      }
      throw installmentError;
    }
    const installmentId = findStringDeep(started.data, ['installmentId', 'id']);
    const state = String(findStringDeep(started.data, ['state', 'status']) || '').toLowerCase();
    if (!installmentId) throw new Error('Credibly did not return an installment ID; no checkout link was created.');

    if (state === 'declined') {
      const reason = findStringDeep(started.data, ['reason', 'declineReason', 'message']) || 'Credably declined this application.';
      const minimum = findStringDeep(started.data, ['minimumDownPayment', 'declineMinimumDownPayment']);
      res.status(422).json({
        configured: true,
        isLiveCredibly: true,
        status: 'declined',
        crediblyReference: installmentId,
        providerMessage: minimum ? `${reason} Credably's minimum down payment is ₦${minimum}. No application was approved.` : reason,
      });
      return;
    }

    if (state === 'requires_device') {
      const identifier = typeof req.body.deviceIdentifier === 'string' ? req.body.deviceIdentifier.trim() : '';
      if (!identifier) {
        res.status(409).json({
          configured: true,
          isLiveCredibly: true,
          status: 'requires_device',
          crediblyReference: installmentId,
          providerMessage: 'Credably requires the device IMEI or serial number before this application can be confirmed.',
        });
        return;
      }
      await crediblyRequest(`/installments/${encodeURIComponent(installmentId)}/device`, apiKey, origin, {
        method: 'POST',
        idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'device-verify'),
        body: { identifier },
      });
    }

    const confirmed = await crediblyRequest(`/installments/${encodeURIComponent(installmentId)}/confirm`, apiKey, origin, {
      method: 'POST',
      idempotencyKey: crediblyIdempotencyKey(req.auth!.uid, appRef, 'installment-confirm'),
      body: { tenureMonths: 6, paymentInterval: 'WEEKLY' },
    });
    const checkoutUrl = findStringDeep(confirmed.data, ['checkoutUrl', 'checkoutURL', 'checkout_url', 'paymentUrl', 'url']);
    if (!checkoutUrl) {
      const finalState = findStringDeep(confirmed.data, ['state', 'status']) || state || 'pending';
      res.json({
        configured: true,
        isLiveCredibly: true,
        status: finalState,
        crediblyReference: installmentId,
        providerMessage: findStringDeep(confirmed.data, ['message']) || 'Credibly received the application but has not returned a customer checkout link yet.',
      });
      return;
    }
    const parsedCheckout = validateExternalHttpsUrl(checkoutUrl);
    if (parsedCheckout.hostname !== 'credably.ng' && !parsedCheckout.hostname.endsWith('.credably.ng')) {
      throw new Error('Credably returned a checkout link outside its trusted domain. Please contact support.');
    }
    res.json({
      configured: true,
      isLiveCredibly: true,
      crediblyReference: installmentId,
      status: 'submitted',
      checkoutUrl: parsedCheckout.toString(),
      providerMessage: 'Credibly has completed its assessment step and created a secure repayment checkout link.',
    });
  } catch (err) {
    const providerMessage = err instanceof Error ? err.message : 'Unable to complete the Credably application.';
    if (/dateOfBirth/i.test(providerMessage)) {
      res.json({
        configured: Boolean(apiKey),
        isLiveCredibly: Boolean(apiKey),
        status: 'awaiting_credentials',
        checkoutUrl: 'https://customer.credably.ng',
        providerMessage: 'Credably needs the customer to complete their identity profile, including date of birth, in its secure customer portal before financing can proceed. Continue there to complete those details. No financing decision or approval has been recorded yet.',
      });
      return;
    }
    const status = Number((err as any)?.status) || 502;
    res.status(status >= 400 && status < 600 ? status : 502).json({
      configured: Boolean(apiKey),
      isLiveCredibly: Boolean(apiKey),
      status: 'error',
      providerMessage,
    });
  }
});

app.get('/api/credably/status/:reference', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(req.auth?.email?.toLowerCase() || '')) {
    return res.status(403).json({ error: 'Only the verified VISBUY super administrator can inspect raw Credably installment records.' });
  }
  const apiKey = process.env.CREDABLY_API_KEY;
  const baseUrl = process.env.CREDABLY_BASE_URL || 'https://api.credably.ng';
  if (!apiKey) {
    res.status(503).json({ configured: false, error: 'CREDABLY_API_KEY is not configured.' });
    return;
  }
  const reference = req.params.reference;
  if (!reference || !/^[a-zA-Z0-9_-]{4,128}$/.test(reference)) {
    res.status(400).json({ error: 'Invalid Credably installment ID.' });
    return;
  }
  try {
    const validatedBase = validateExternalHttpsUrl(baseUrl, ['api.credably.ng']);
    const result = await crediblyRequest(`/installments/${encodeURIComponent(reference)}`, apiKey, validatedBase.origin);
    res.json({
      configured: true,
      reference,
      status: findStringDeep(result.data, ['state', 'status']) || 'pending',
      providerMessage: findStringDeep(result.data, ['message']) || 'Live installment status retrieved from Credably.',
      installment: result.data,
    });
  } catch (err) {
    res.status(Number((err as any)?.status) || 502).json({
      error: err instanceof Error ? err.message : 'Failed to query Credably installment status.',
    });
  }
});

// Credibly BNPL Webhook Callback
app.post('/api/webhooks/credably', (_req: Request, res: Response) => {
  // Do not trust a caller merely because it supplied a signature header.
  // Verify installment status server-to-server using /api/credably/status/:reference.
  return res.status(501).json({ error: 'Credably webhook signature verification is not enabled. Use the authenticated live status endpoint.' });
});


// API: Health & Platform Info
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    platform: 'VISBUY — SHOP SMART',
    company: 'Visibyl Technologies',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    supportedCountries: 54,
  });
});

// API: 54 African Countries & Live FX
app.get('/api/countries', (_req: Request, res: Response) => {
  res.json({
    total: ALL_54_AFRICAN_COUNTRIES.length,
    countries: ALL_54_AFRICAN_COUNTRIES,
  });
});


app.post('/api/admin/discover-jumia-bulk', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(req.auth?.email?.toLowerCase() || '')) {
    return res.status(403).json({ error: 'Only a VISBUY super administrator can import products.' });
  }
  // Public category pages only. VISBUY identifies itself and honours Jumia's published robots.txt policy.
  const categories = [
    'phones-tablets', 'laptops', 'computing', 'kitchen-dining',
    'small-appliances', 'home-appliances', 'generators', 'electronics',
    'home-office', 'home-decor', 'home-theatre-systems', 'televisions'
  ];
  const categoryIndex = Math.max(0, Math.min(categories.length - 1, Number(req.body?.categoryIndex) || 0));
  const pageNumber = Math.max(1, Math.min(50, Number(req.body?.page) || 1));
  const limit = Math.max(1, Math.min(25, Number(req.body?.limit) || 25));
  const ownerContact = process.env.VISBUY_CATALOGUE_CONTACT || 'support@visibyltechnologies.biz';
  const userAgent = 'VISBUY-Catalogue-Importer/1.0 (+https://visibyltechnologies.biz; contact: https://visibyltechnologies.biz)';
  try {
    const categoryPath = categories[categoryIndex];
    const response = await fetch('https://www.jumia.com.ng/' + categoryPath + '/?page=' + pageNumber, {
      headers: { 'User-Agent': userAgent, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    });
    if (response.status === 403 || response.status === 429) {
      return res.status(502).json({ error: 'Jumia refused this public category request (HTTP ' + response.status + '). The importer stopped without bypassing the restriction.' });
    }
    if (!response.ok) return res.status(502).json({ error: 'Jumia category ' + categoryPath + ' returned HTTP ' + response.status + '.' });
    const html = await response.text();
    const urls = new Set<string>();
    for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
      try {
        const candidate = new URL(match[1].replace(/&amp;/g, '&'), 'https://www.jumia.com.ng');
        if (!['jumia.com.ng', 'www.jumia.com.ng'].includes(candidate.hostname)) continue;
        if (!candidate.pathname.toLowerCase().endsWith('.html')) continue;
        if (!/-[a-z0-9-]*\d{5,}\.html$/i.test(candidate.pathname)) continue;
        candidate.search = '';
        urls.add(candidate.toString());
        if (urls.size >= limit) break;
      } catch { /* ignore malformed and external links */ }
    }
    const list = Array.from(urls);
    // Rotate category on every page so TVs cannot consume the whole import run.
    const nextCategoryIndex = (categoryIndex + 1) % categories.length;
    const nextPage = nextCategoryIndex === 0 ? pageNumber + 1 : 1;
    const done = nextPage > 50;
    return res.json({ success: true, category: categoryPath, urls: list, nextCategoryIndex, nextPage, done });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Could not read the public Jumia category page.' });
  }
});

app.post('/api/admin/reprice-existing-jumia', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(req.auth?.email?.toLowerCase() || '')) {
    return res.status(403).json({ error: 'Only a VISBUY super administrator can reprice imported products.' });
  }
  const dryRun = req.body?.dryRun !== false;
  try {
    const db = getVerifiedPaymentFirestore();
    const nigeria = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')!;
    const snapshot = await db.collection('products').get();
    const candidates: Array<{ ref: any; data: any; original: number; markup: number; selling: number }> = [];
    let skipped = 0;
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const specs = data.specifications && typeof data.specifications === 'object' ? data.specifications : {};
      const sourceUrl = String(specs.SourceUrl || data.sourceUrl || '');
      const source = String(specs.Source || '');
      if (source !== 'Jumia Nigeria' && !/https?:\/\/(www\.)?jumia\.com\.ng\//i.test(sourceUrl)) { skipped++; continue; }
      const original = Number(specs.OriginalPriceNGN || data.sourcePriceNgn);
      if (!Number.isFinite(original) || original <= 0) { skipped++; continue; }
      const interpolate = (price: number, low: number, high: number, min: number, max: number) => Math.round(min + ((price - low) / (high - low)) * (max - min));
      const markup = original < 50000 ? 6000
        : original <= 100000 ? 8000
        : original <= 200000 ? 30000
        : original <= 300000 ? 40000
        : original < 500000 ? interpolate(original, 300001, 499999, 50000, 55000)
        : original <= 800000 ? 100000
        : original < 1000000 ? 150000
        : 200000;
      candidates.push({ ref: docSnap.ref, data, original, markup, selling: original + markup });
    }
    if (dryRun) {
      return res.json({ success: true, dryRun: true, matched: candidates.length, skipped, examples: candidates.slice(0, 12).map((item) => ({ id: item.ref.id, name: item.data.name || '', originalPriceNgn: item.original, markupNgn: item.markup, newSellingPriceNgn: item.selling })) });
    }
    let updated = 0;
    for (let offset = 0; offset < candidates.length; offset += 400) {
      const batch = db.batch();
      for (const item of candidates.slice(offset, offset + 400)) {
        const specs = item.data.specifications && typeof item.data.specifications === 'object' ? item.data.specifications : {};
        batch.update(item.ref, {
          basePriceUSD: Number((item.selling / Number(nigeria.exchangeRateToUSD || 1500)).toFixed(2)),
          sourcePriceNgn: item.original,
          markupNgn: item.markup,
          sellingPriceNgn: item.selling,
          specifications: { ...specs, OriginalPriceNGN: String(item.original), MarkupNGN: String(item.markup), SellingPriceNGN: String(item.selling), RepricedAt: new Date().toISOString(), PricingVersion: 'visbuy-ngn-markup-v2' }
        });
      }
      await batch.commit();
      updated += Math.min(400, candidates.length - offset);
    }
    return res.json({ success: true, dryRun: false, updated, skipped, message: 'Existing Jumia-imported products have been repriced.' });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not reprice existing imported products.' });
  }
});

app.post('/api/admin/import-jumia', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(req.auth?.email?.toLowerCase() || '')) {
    return res.status(403).json({ error: 'Only the verified VISBUY super administrator can import products.' });
  }
  const rawUrl = String(req.body?.url || '').trim();
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { return res.status(400).json({ error: 'Enter a valid Jumia Nigeria product URL.' }); }
  if (parsed.protocol !== 'https:' || !['jumia.com.ng', 'www.jumia.com.ng'].includes(parsed.hostname)) {
    return res.status(400).json({ error: 'Only public product pages on jumia.com.ng are supported.' });
  }
  try {
    const rawProductId = 'jumia-' + crypto.createHash('sha1').update(parsed.toString()).digest('hex').slice(0, 14);
    const rawExistingProduct = await getVerifiedPaymentFirestore().collection('products').doc(rawProductId).get();
    if (rawExistingProduct.exists) return res.json({ success: true, existing: true, productId: rawProductId });
    const page = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'VISBUY-Catalogue-Importer/1.0 (+https://visibyltechnologies.biz; contact: https://visibyltechnologies.biz)', Accept: 'text/html,application/xhtml+xml' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const finalUrl = new URL(page.url);
    if (!['jumia.com.ng', 'www.jumia.com.ng'].includes(finalUrl.hostname)) return res.status(400).json({ error: 'Jumia redirected to an unsupported domain.' });
    if (!page.ok) return res.status(502).json({ error: 'Jumia returned HTTP ' + page.status + '. The page may block automated imports; try a different public product page.' });
    const productId = 'jumia-' + crypto.createHash('sha1').update(finalUrl.toString()).digest('hex').slice(0, 14);
    const existingProduct = await getVerifiedPaymentFirestore().collection('products').doc(productId).get();
    if (existingProduct.exists) return res.json({ success: true, existing: true, productId });
    const html = await page.text();
    const scripts = Array.from(html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi));
    const flatten = (value: any): any[] => Array.isArray(value) ? value.flatMap(flatten) : value && typeof value === 'object' ? [value, ...Object.values(value).flatMap(flatten)] : [];
    let product: any = null;
    for (const match of scripts) {
      try {
        const parsedJson = JSON.parse(match[1].replace(/&quot;/g, '"'));
        product = flatten(parsedJson).find((entry) => {
          const type = entry['@type'];
          return type === 'Product' || (Array.isArray(type) && type.includes('Product'));
        });
        if (product) break;
      } catch { /* try next JSON-LD block */ }
    }
    const meta = (property: string) => {
      const tags = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((match) => match[0]);
      const tag = tags.find((entry) => {
        const lower = entry.toLowerCase();
        return lower.includes('property="' + property.toLowerCase() + '"')
          || lower.includes("property='" + property.toLowerCase() + "'")
          || lower.includes('name="' + property.toLowerCase() + '"')
          || lower.includes("name='" + property.toLowerCase() + "'");
      });
      const contentMatch = tag?.match(/\bcontent=["']([^"']+)["']/i);
      return contentMatch?.[1]?.replace(/&amp;/g, '&').replace(/&quot;/g, '"') || '';
    };
    const name = String(product?.name || meta('og:title')).trim();
    const description = String(product?.description || meta('og:description') || name).trim();
    const imageValue = product?.image || meta('og:image');
    const imageEntries = Array.isArray(imageValue) ? imageValue : [imageValue];
    const imageCandidates = imageEntries.flatMap((entry: any) => {
      if (typeof entry === 'string') return [entry];
      if (!entry || typeof entry !== 'object') return [];
      const content = entry.contentUrl || entry.url || [];
      const thumbnails = entry.thumbnailUrl || [];
      return [...(Array.isArray(content) ? content : [content]), ...(Array.isArray(thumbnails) ? thumbnails : [thumbnails])];
    }).filter((entry: any): entry is string => typeof entry === 'string' && entry.startsWith('https://'));
    const htmlGallery = Array.from(html.matchAll(/https?:\/\/[^"'\s<>]+/gi))
      .map(match => match[0].replace(/\\\//g, '/').replace(/\\u0026/g, '&'))
      .filter(url => /jumia\.is\//i.test(url) && /\.(?:jpg|jpeg|png|webp|avif)(?:[?#]|$)/i.test(url));
    const galleryCandidates = [...imageCandidates, meta('og:image'), ...htmlGallery];
    let image = galleryCandidates.find((entry: string) => entry);
    const offer = Array.isArray(product?.offers) ? product.offers[0] : product?.offers;
    const availability = String(offer?.availability || '').toLowerCase();
    if (availability && !availability.endsWith('instock')) return res.status(422).json({ error: 'This Jumia product is not currently listed as in stock.' });
    const priceRaw = offer?.price || offer?.lowPrice || html.match(/"price"\s*:\s*"?([0-9,.]+)"?/)?.[1];
    const priceNgn = Number(String(priceRaw || '').replace(/,/g, ''));
    const categoryText = String(product?.category || '').toLowerCase();
    const titleText = name.toLowerCase();
    if (/food|grocery|rice|beans|noodles|beverage|snack|meat|fish|vegetable|fruit/.test(categoryText + ' ' + titleText)) {
      return res.status(422).json({ error: 'Groceries and food products are excluded from the VISBUY catalogue.' });
    }
    if (!/tv|television|home theatre|soundbar|speaker|audio|phone|iphone|tablet|laptop|notebook|chromebook|ultrabook|computer|fridge|refrigerator|freezer|air conditioner|microwave|blender|kettle|cooker|toaster|washing machine|generator|inverter|power station|fan|iron|vacuum|water dispenser|kitchen|cookware|utensil|home appliance|electronics|camera|router|monitor|printer|accessor|headphone|earbud|smart watch|lighting|home office|furniture/.test(categoryText + ' ' + titleText)) {
      return res.status(422).json({ error: 'This product is outside the agreed VISBUY electronics, appliances and household catalogue.' });
    }
    if (!name || !image || !Number.isFinite(priceNgn) || priceNgn <= 0) {
      return res.status(422).json({ error: 'Jumia did not expose a usable product title, image and price in its public page data. This page needs manual product entry.' });
    }
    // Copy the product image into the merchant's R2 bucket instead of hotlinking Jumia.
    const validGallery = Array.from(new Set(galleryCandidates.map((entry: string) => { try { const url = new URL(entry); return url.protocol === 'https:' && (url.hostname === 'jumia.is' || url.hostname.endsWith('.jumia.is')) ? url.toString() : ''; } catch { return ''; } }).filter(Boolean))).slice(0, 1);
    if (!validGallery.length) return res.status(422).json({ error: 'Jumia did not provide supported secure product gallery images.' });
    const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL, R2_ENDPOINT } = process.env;
    if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_PUBLIC_URL) {
      return res.status(503).json({ error: 'Configure Cloudflare R2 before importing Jumia product images.' });
    }
    const r2 = new S3Client({ region: 'auto', endpoint: R2_ENDPOINT || 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com', credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    const storedImages = (await Promise.all(validGallery.map(async (sourceImage) => {
      try {
        const imageResponse = await fetch(sourceImage, { headers: { 'User-Agent': 'VISBUY-Catalogue-Importer/1.0 (+https://visibyltechnologies.biz)' }, signal: AbortSignal.timeout(5000), redirect: 'follow' });
        const finalImageUrl = new URL(imageResponse.url);
        if (!imageResponse.ok || finalImageUrl.protocol !== 'https:' || !(finalImageUrl.hostname === 'jumia.is' || finalImageUrl.hostname.endsWith('.jumia.is'))) return null;
        const imageType = (imageResponse.headers.get('content-type') || '').split(';')[0].toLowerCase();
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(imageType)) return null;
        const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
        if (imageBytes.length === 0 || imageBytes.length > 8 * 1024 * 1024) return null;
        const imageKey = 'catalog/jumia-' + crypto.createHash('sha1').update(finalImageUrl.toString()).digest('hex') + '.' + imageType.split('/')[1];
        await r2.send(new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: imageKey, Body: imageBytes, ContentType: imageType }));
        return R2_PUBLIC_URL.replace(/\/+$/, '') + '/' + imageKey;
      } catch (imageError) {
        console.warn('VISBUY skipped an unavailable Jumia gallery image:', sourceImage, imageError);
        return null;
      }
    }))).filter((url): url is string => Boolean(url));
    if (!storedImages.length) return res.status(502).json({ error: 'None of the Jumia gallery images could be copied into Cloudflare R2.' });
    image = storedImages[0];
    let category = 'Electronics & Audio';
    if (/phone|iphone|samsung galaxy|tablet/.test(titleText)) category = 'Phones & Tablets';
    else if (/laptop|notebook|chromebook|ultrabook|macbook|computer/.test(titleText)) category = 'Computers & Laptops';
    else if (/fridge|refrigerator|freezer|washing machine|microwave|blender|air conditioner/.test(titleText)) category = 'Home Appliances';
    else if (/fashion|shoe|shirt|dress|bag/.test(categoryText + ' ' + titleText)) category = 'Fashion & Shoes';
    else if (/beauty|hair|wig|skincare/.test(categoryText + ' ' + titleText)) category = 'Beauty & Care';
    else if (/kitchen|cookware|utensil|kettle|blender|microwave|cooker|toaster/.test(titleText)) category = 'Home Appliances';
    else if (/tv|television|home theatre|soundbar|speaker|audio/.test(titleText)) category = 'Electronics & Audio';
    else if (/food|grocery|rice|beans|noodles|beverage|snack/.test(categoryText + ' ' + titleText)) return res.status(422).json({ error: 'Groceries and food products are excluded from the VISBUY catalogue.' });
    const nigeria = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG');
    const exchangeRate = Number(nigeria?.exchangeRateToUSD || 1500);
    const brand = String(product?.brand?.name || product?.brand || name.split(' ')[0]).trim();
    const interpolateMarkup = (price: number, lowerPrice: number, upperPrice: number, lowerMarkup: number, upperMarkup: number) =>
      Math.round(lowerMarkup + ((price - lowerPrice) / (upperPrice - lowerPrice)) * (upperMarkup - lowerMarkup));
    // VISBUY owner-approved markup schedule for new Jumia imports (NGN).
    // ₦300k–₦500k uses a graduated markup from ₦50k to ₦55k.
    const markupNgn = priceNgn < 50000 ? 6000
      : priceNgn <= 100000 ? 8000
      : priceNgn <= 200000 ? 30000
      : priceNgn <= 300000 ? 40000
      : priceNgn < 500000 ? interpolateMarkup(priceNgn, 300001, 499999, 50000, 55000)
      : priceNgn <= 800000 ? 100000
      : priceNgn < 1000000 ? 150000
      : 200000;
    const sellingPriceNgn = priceNgn + markupNgn;
    const importedAt = new Date().toISOString();
    const imported = {
      id: productId,
      name, brand, category, basePriceUSD: Number((sellingPriceNgn / exchangeRate).toFixed(2)),
      sourcePriceNgn: priceNgn, markupNgn, sellingPriceNgn, importedAt,
      rating: Number(product?.aggregateRating?.ratingValue || 0), ratingCount: Number(product?.aggregateRating?.reviewCount || 0),
      stockCount: [5, 10, 15, 20, 25][Math.floor(Math.random() * 5)], images: storedImages, description,
      specifications: { Source: 'Jumia Nigeria', SourceUrl: finalUrl.toString(), ImportedAt: importedAt, OriginalPriceNGN: String(priceNgn), MarkupNGN: String(markupNgn), SellingPriceNGN: String(sellingPriceNgn), SourceAvailability: availability || 'InStock', StockCountIsPlaceholder: 'true' },
      paymentOptions: { payNow: true, bnpl: false, saveToBuy: true, osusu: true },
      saveToBuyMinDepositPercent: 30, isFeatured: false, isPopular: false,
    };
    return res.json({ success: true, product: imported });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Could not retrieve the Jumia product page.' });
  }
});

// Shared warm-instance cache prevents every storefront request from scanning Firestore.
// CDN caching also reduces duplicate reads across Vercel serverless instances.
const PRODUCT_CATALOG_CACHE_MS = 600_000;
let productCatalogCache: { products: any[]; cachedAt: number } | null = null;
let productCatalogLoad: Promise<any[]> | null = null;

async function getCachedProductCatalog(): Promise<any[]> {
  const now = Date.now();
  if (productCatalogCache && now - productCatalogCache.cachedAt < PRODUCT_CATALOG_CACHE_MS) {
    return productCatalogCache.products;
  }
  if (productCatalogLoad) return productCatalogLoad;
  productCatalogLoad = (async () => {
    try {
      const db = getVerifiedPaymentFirestore();
      const snapshot = await db.collection('products').get();
      const products = snapshot.docs.map((document: any) => {
        const data = document.data();
        const safe = { ...data, id: document.id };
        for (const key of ['sourceUrl', 'sourcePriceNgn', 'markupNgn', 'sellingPriceNgn', 'importedAt']) delete safe[key];
        safe.specifications = Object.fromEntries(Object.entries(safe.specifications || {}).filter(([key, value]) =>
          !/^(source|sourceurl|importedat|originalprice|markup|sellingprice|sourceavailability|stockcountisplaceholder|repricedat|pricingversion)/i.test(key)
          && !(typeof value === 'string' && (/^https?:\/\//i.test(value) || /jumia/i.test(value)))
        ));
        return safe;
      });
      productCatalogCache = { products, cachedAt: Date.now() };
      return products;
    } catch (error) {
      // If Firestore is temporarily unavailable, serve the last known-good catalogue.
      if (productCatalogCache?.products?.length) {
        console.error('VISBUY catalogue refresh failed; serving cached catalogue:', error);
        return productCatalogCache.products;
      }
      throw error;
    } finally {
      productCatalogLoad = null;
    }
  })();
  return productCatalogLoad;
}

// API: serve the shared public catalogue with bounded refreshes and stale-on-error fallback.
app.get('/api/products', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const products = await getCachedProductCatalog();
    let result = products;
    const { category, search, paymentMode } = req.query;
    if (category && category !== 'All Categories') result = result.filter((p: any) => p.category === category);
    if (search) {
      const q = String(search).toLowerCase();
      result = result.filter((p: any) =>
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.brand || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q)
      );
    }
    if (paymentMode && ['payNow', 'bnpl', 'saveToBuy', 'osusu'].includes(String(paymentMode))) {
      result = result.filter((p: any) => Boolean(p.paymentOptions?.[String(paymentMode)]));
    }
    return res.json({ count: result.length, products: result });
  } catch (error) {
    console.error('VISBUY live product catalog API failed:', error);
    return res.status(502).json({ error: error instanceof Error ? error.message : 'The live product catalog could not be loaded.' });
  }
});


// Public APK download endpoint for the website. Always redirects to the latest published release asset.
app.get('/api/app-download', async (_req: Request, res: Response) => {
  try {
    const response = await fetch('https://api.github.com/repos/visibyltech/visbuy-project/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VISBUY-Web-App-Download' },
    });
    if (!response.ok) return res.status(503).send('The VISBUY Android app download is temporarily unavailable. Please try again shortly.');
    const release = await response.json() as { assets?: Array<{ name?: string; browser_download_url?: string }> };
    const apk = (release.assets || []).find(asset => asset.name?.toLowerCase().endsWith('.apk'));
    if (!apk?.browser_download_url) return res.status(404).send('No official VISBUY Android APK has been published yet.');
    return res.redirect(302, apk.browser_download_url);
  } catch (error) {
    console.error('VISBUY website APK download failed:', error);
    return res.status(503).send('The VISBUY Android app download is temporarily unavailable.');
  }
});

// Public release metadata used by the Android app to prompt users when a newer APK is available.
app.get('/api/app-update', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  try {
    const response = await fetch('https://api.github.com/repos/visibyltech/visbuy-project/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VISBUY-Android-Updater' },
    });
    if (!response.ok) return res.status(503).json({ error: 'The latest VISBUY release is not available yet.' });
    const release = await response.json() as {
      tag_name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const apk = (release.assets || []).find(asset => asset.name?.toLowerCase().endsWith('.apk'));
    if (!release.tag_name || !apk?.browser_download_url) {
      return res.status(404).json({ error: 'No installable VISBUY APK release is published yet.' });
    }
    return res.json({
      version: release.tag_name.replace(/^v/i, ''),
      downloadUrl: apk.browser_download_url,
      notes: release.body || '',
      publishedAt: release.published_at || '',
    });
  } catch (error) {
    console.error('VISBUY app update check failed:', error);
    return res.status(503).json({ error: 'Could not check for a VISBUY update.' });
  }
});


function getVerifiedPaymentFirestore() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is required to securely record verified payments.');
  let serviceAccount: any;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.'); }
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error('Firebase service-account JSON is missing project_id, client_email or private_key.');
  const app = getAdminApps().find((entry) => entry.name === 'visbuy-admin')
    || initializeAdminApp({ credential: cert({ projectId: serviceAccount.project_id, clientEmail: serviceAccount.client_email, privateKey: String(serviceAccount.private_key).replace(/\\n/g, '\n') }) }, 'visbuy-admin');
  return getAdminFirestore(app);
}

app.post('/api/notifications/register-device', requireAuth, async (req: AuthedRequest, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const platform = req.body?.platform === 'android' ? 'android' : '';
  if (!platform || token.length < 20 || token.length > 4096 || /\\s/.test(token)) {
    res.status(400).json({ error: 'A valid Android Firebase Cloud Messaging token is required.' });
    return;
  }
  try {
    const db = getVerifiedPaymentFirestore();
    const tokenId = crypto.createHash('sha256').update(token).digest('hex');
    // A physical device token must belong to only the currently authenticated account.
    const existing = await db.collectionGroup('pushTokens').where('tokenId', '==', tokenId).get();
    const batch = db.batch();
    existing.docs.forEach((entry) => {
      if (entry.ref.path !== 'users/' + req.auth!.uid + '/pushTokens/' + tokenId) batch.delete(entry.ref);
    });
    const tokenRef = db.collection('users').doc(req.auth!.uid).collection('pushTokens').doc(tokenId);
    batch.set(tokenRef, { tokenId, token, platform, updatedAt: new Date().toISOString() }, { merge: true });
    await batch.commit();

    // Deliver any previously persisted but undelivered alerts when this account
    // registers a device (for example, if payment verification beat FCM setup).
    const pending = await db.collection('users').doc(req.auth!.uid).collection('notifications')
      .orderBy('timestamp', 'desc').limit(40).get();
    const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
    if (adminApp) {
      for (const entry of pending.docs) {
        const alert = entry.data();
        if (alert.pushDeliveredAt || !alert.title || !alert.message) continue;
        try {
          const result = await getMessaging(adminApp).send({
            token,
            notification: { title: String(alert.title), body: String(alert.message) },
            android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default' } },
            data: {
              type: String(alert.type || 'order'),
              link: String(alert.link || 'notifications'),
              notificationId: String(alert.id || entry.id),
              ...(alert.paymentReference ? { reference: String(alert.paymentReference) } : {}),
              action: 'open_notifications',
            },
          });
          if (result) await entry.ref.set({ pushDeliveredAt: new Date().toISOString() }, { merge: true });
        } catch (deliveryError) {
          console.warn('VISBUY pending notification delivery will retry on next device registration:', entry.id, deliveryError);
        }
      }
    }
    res.json({ registered: true, platform });
  } catch (error) {
    console.error('VISBUY Android device registration failed:', error);
    res.status(500).json({ error: 'Could not register this device for VISBUY notifications.' });
  }
});

app.post('/api/notifications/create', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  const type = ['order', 'osusu', 'savings', 'rewards', 'security'].includes(String(req.body?.type)) ? String(req.body.type) : 'order';
  const id = String(req.body?.id || '');
  const link = ['marketplace', 'customer-dashboard', 'save-to-buy', 'osusu-hub', 'rent-savings', 'cart', 'notifications'].includes(String(req.body?.link)) ? String(req.body.link) : 'notifications';
  if (!title || !message || !/^notif-[a-zA-Z0-9-]{6,80}$/.test(id)) return res.status(400).json({ error: 'A valid notification title, message and ID are required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const notification = { id, title, message, type, timestamp: new Date().toISOString(), read: false, link };
    const notificationRef = db.collection('users').doc(req.auth!.uid).collection('notifications').doc(id);
    await notificationRef.set(notification, { merge: true });
    let pushDelivered = false;
    let pushReason = '';
    const tokenSnapshot = await db.collection('users').doc(req.auth!.uid).collection('pushTokens').get();
    const tokens = tokenSnapshot.docs.map((entry) => String(entry.data().token || '')).filter(Boolean);
    if (!tokens.length) {
      pushReason = 'no_registered_device';
    } else {
      const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
      if (!adminApp) throw new Error('Firebase Admin app is not initialized for push delivery.');
      const delivery = await getMessaging(adminApp).sendEachForMulticast({
        tokens, notification: { title, body: message },
        android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default' } },
        data: { type, link: 'notifications', notificationId: id }
      });
      pushDelivered = delivery.successCount > 0;
      const stale = delivery.responses.map((result, index) => ({ result, token: tokens[index] }))
        .filter(({ result }) => !result.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(String(result.error?.code || '')));
      if (stale.length) {
        const batch = db.batch();
        for (const item of stale) {
          const tokenId = crypto.createHash('sha256').update(item.token).digest('hex');
          batch.delete(db.collection('users').doc(req.auth!.uid).collection('pushTokens').doc(tokenId));
        }
        await batch.commit();
      }
      if (!pushDelivered) pushReason = 'fcm_delivery_failed';
      console.info('VISBUY notification push delivery:', { uid: req.auth!.uid, successCount: delivery.successCount, failureCount: delivery.failureCount, staleTokenCount: stale.length });
    }
    return res.status(201).json({ created: true, pushDelivered, pushReason });
  } catch (error) {
    console.error('VISBUY notification creation failed:', error);
    return res.status(500).json({ error: 'Could not create or deliver this notification.' });
  }
});


function nextReminderDate(from: Date, frequency: string): Date {
  const next = new Date(from);
  if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (frequency === 'monthly') {
    const originalDay = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(originalDay, lastDay));
  } else next.setUTCDate(next.getUTCDate() + 1);
  // Vercel Cron runs at 07:00 UTC, which is 08:00 in Nigeria.
  next.setUTCHours(7, 0, 0, 0);
  return next;
}

app.get('/api/notifications/process-reminders', async (req: Request, res: Response) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return res.status(503).json({ error: 'Scheduled reminders are not configured.' });
  if (req.headers.authorization !== 'Bearer ' + cronSecret) {
    return res.status(401).json({ error: 'Unauthorized scheduled reminder request.' });
  }

  try {
    const dryRun = req.query.dryRun === '1';
    const db = getVerifiedPaymentFirestore();
    const now = new Date();
    const dayKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
    const plans = await db.collectionGroup('saveToBuyPlans').where('status', '==', 'SAVING').get();
    let notificationsCreated = 0;
    let pushSent = 0;
    let pushFailed = 0;
    let noRegisteredDevice = 0;
    let legacyPlansInitialized = 0;
    let duePlansReady = 0;

    for (const planDoc of plans.docs) {
      const plan = planDoc.data();
      const pathParts = planDoc.ref.path.split('/');
      if (pathParts.length !== 4 || pathParts[0] !== 'users' || pathParts[2] !== 'saveToBuyPlans') continue;
      const uid = pathParts[1];
      const frequency = ['daily', 'weekly', 'monthly'].includes(String(plan.frequency)) ? String(plan.frequency) : 'daily';
      const rawDue = plan.nextDepositDueAt;
      let dueAt = rawDue && typeof rawDue.toDate === 'function' ? rawDue.toDate() : new Date(String(rawDue || ''));

      // Older plans only stored labels such as "Tomorrow". Initialize a real
      // due timestamp from today, then start reminders on the next scheduler run.
      if (!rawDue || Number.isNaN(dueAt.getTime())) {
        dueAt = nextReminderDate(now, frequency);
        if (dryRun) { legacyPlansInitialized += 1; continue; }
        await planDoc.ref.set({
          nextDepositDueAt: dueAt.toISOString(),
          reminderScheduleVersion: 1,
        }, { merge: true });
        legacyPlansInitialized += 1;
        continue;
      }
      if (dueAt.getTime() > now.getTime()) continue;
      const lastReminderAt = Date.parse(String(plan.lastReminderSentAt || ''));
      const reminderCooldownMs = frequency === 'daily' ? 20 * 60 * 60 * 1000 : frequency === 'weekly' ? 72 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
      if (Number.isFinite(lastReminderAt) && now.getTime() - lastReminderAt < reminderCooldownMs) continue;
      duePlansReady += 1;
      if (dryRun) continue;

      const notificationId = 'notif-reminder-' + crypto.createHash('sha256')
        .update(uid + ':' + planDoc.id + ':' + dayKey).digest('hex').slice(0, 32);
      const title = dueAt.toDateString() === now.toDateString()
        ? 'Pay Small Small contribution due today'
        : 'Pay Small Small contribution overdue';
      const message = 'Your ' + String(plan.productName || 'Pay Small Small') +
        ' contribution is due. Please make your scheduled payment to keep your plan on track.';
      const notification = {
        id: notificationId,
        title,
        message,
        type: 'savings',
        timestamp: now.toISOString(),
        read: false,
        link: 'save-to-buy',
        planId: planDoc.id,
        scheduled: true,
        dueAt: dueAt.toISOString(),
      };
      const notificationRef = db.collection('users').doc(uid).collection('notifications').doc(notificationId);
      const created = await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(notificationRef);
        if (existing.exists) return false;
        transaction.create(notificationRef, notification);
        transaction.set(planDoc.ref, {
          lastReminderDate: dayKey,
          lastReminderSentAt: now.toISOString(),
        }, { merge: true });
        return true;
      });
      if (!created) continue;
      notificationsCreated += 1;

      try {
        const tokenSnapshot = await db.collection('users').doc(uid).collection('pushTokens').get();
        const tokens = [...new Set(tokenSnapshot.docs
          .map((entry) => String(entry.data().token || ''))
          .filter((token) => token.length > 20))];
        if (!tokens.length) {
          noRegisteredDevice += 1;
          continue;
        }
        const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
        if (!adminApp) throw new Error('Firebase Admin app is not initialized for scheduled reminders.');
        for (let index = 0; index < tokens.length; index += 500) {
          const batchTokens = tokens.slice(index, index + 500);
          const result = await getMessaging(adminApp).sendEachForMulticast({
            tokens: batchTokens,
            notification: { title, body: message },
            android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default' } },
            data: { type: 'savings', link: 'save-to-buy', notificationId, action: 'open_notifications' },
          });
          pushSent += result.successCount;
          pushFailed += result.failureCount;
          if (result.successCount > 0) await notificationRef.set({ pushDeliveredAt: now.toISOString() }, { merge: true });
          const stale = result.responses
            .map((response, tokenIndex) => ({ response, token: batchTokens[tokenIndex] }))
            .filter(({ response }) => !response.success && [
              'messaging/registration-token-not-registered',
              'messaging/invalid-registration-token',
            ].includes(String(response.error?.code || '')));
          if (stale.length) {
            const cleanup = db.batch();
            for (const item of stale) {
              const tokenId = crypto.createHash('sha256').update(item.token).digest('hex');
              cleanup.delete(db.collection('users').doc(uid).collection('pushTokens').doc(tokenId));
            }
            await cleanup.commit();
          }
        }
      } catch (pushError) {
        pushFailed += 1;
        console.error('VISBUY scheduled reminder push failed:', {
          uid, planId: planDoc.id,
          error: pushError instanceof Error ? pushError.message : String(pushError),
        });
      }
    }

    return res.json({
      ok: true,
      scannedPlans: plans.size,
      notificationsCreated,
      pushSent,
      pushFailed,
      noRegisteredDevice,
      legacyPlansInitialized,
      duePlansReady,
      dryRun,
      scheduleTimezone: 'Africa/Lagos',
    });
  } catch (error) {
    console.error('VISBUY scheduled reminder processing failed:', error);
    return res.status(500).json({ error: 'Could not process scheduled Pay Small Small reminders.' });
  }
});


const AFFILIATE_COMMISSION_RATE = 0.03;
function createAffiliateCode(uid: string) {
  return 'VB' + crypto.createHash('sha256').update(uid).digest('hex').slice(0, 8).toUpperCase();
}
async function processAffiliateCommission(db: any, input: { uid: string; reference: string; paymentMode: string; paymentContext: any }) {
  if (!['payNow', 'saveToBuy'].includes(input.paymentMode)) return;
  const code = String(input.paymentContext?.affiliateCode || '').trim().toUpperCase();
  if (!code) return;
  const affiliateSnapshot = await db.collection('affiliates').where('code', '==', code).where('status', '==', 'APPROVED').limit(1).get();
  if (affiliateSnapshot.empty) return;
  const affiliateDoc = affiliateSnapshot.docs[0];
  const affiliate = affiliateDoc.data();
  if (!affiliate.uid || affiliate.uid === input.uid) return;
  let productSubtotalNgn = 0;
  const productLines: Array<{productId:string;name:string;quantity:number;lineValueNgn:number}> = [];
  let commissionKey = input.reference;
  if (input.paymentMode === 'saveToBuy') {
    const planId = String(input.paymentContext?.saveToBuyPlanId || ('save-' + input.reference));
    const planSnapshot = await db.collection('users').doc(input.uid).collection('saveToBuyPlans').doc(planId).get();
    if (!planSnapshot.exists || planSnapshot.data()?.status !== 'COMPLETED') return;
    const plan = planSnapshot.data();
    const productId = String(plan.productId || '');
    const productSnapshot = await db.collection('products').doc(productId).get();
    if (!productSnapshot.exists) return;
    const product = productSnapshot.data();
    productSubtotalNgn = Math.round(Number(plan.totalAmountUSD || 0) * nigeriaCurrency.exchangeRateToUSD);
    if (!(productSubtotalNgn > 0)) return;
    productLines.push({ productId, name: String(product.name || plan.productName || 'VISBUY product'), quantity: 1, lineValueNgn: productSubtotalNgn });
    commissionKey = 'completed-save-plan:' + planId;
  } else {
    if (!Array.isArray(input.paymentContext?.cartItems)) return;
    const items = input.paymentContext.cartItems.slice(0, 20);
    for (const item of items) {
      const productId = String(item.productId || '');
      const quantity = Number(item.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return;
      const productSnap = await db.collection('products').doc(productId).get();
      if (!productSnap.exists) return;
      const product = productSnap.data();
      const unitPriceNgn = Number(product.basePriceUSD) * nigeriaCurrency.exchangeRateToUSD;
      if (!Number.isFinite(unitPriceNgn) || unitPriceNgn <= 0) return;
      const lineValueNgn = Math.round(unitPriceNgn * quantity);
      productSubtotalNgn += lineValueNgn;
      productLines.push({ productId, name: String(product.name || 'VISBUY product'), quantity, lineValueNgn });
    }
  }
  if (productSubtotalNgn <= 0) return;
  const commissionNgn = Math.round(productSubtotalNgn * AFFILIATE_COMMISSION_RATE * 100) / 100;
  const commissionId = crypto.createHash('sha256').update('affiliate:' + commissionKey).digest('hex');
  const commissionRef = db.collection('affiliateCommissions').doc(commissionId);
  await db.runTransaction(async (tx: any) => {
    const existing = await tx.get(commissionRef);
    const currentAffiliate = await tx.get(affiliateDoc.ref);
    if (existing.exists || !currentAffiliate.exists || currentAffiliate.data()?.status !== 'APPROVED') return;
    const current = currentAffiliate.data();
    tx.create(commissionRef, {
      affiliateUid: affiliate.uid, affiliateCode: code, referredCustomerUid: input.uid,
      paymentReference: input.reference, commissionKey, productLines, productSubtotalNgn,
      rate: AFFILIATE_COMMISSION_RATE, commissionNgn, status: 'PENDING',
      createdAt: new Date().toISOString()
    });
    tx.set(affiliateDoc.ref, {
      totalSalesNgn: Number(current.totalSalesNgn || 0) + productSubtotalNgn,
      totalCommissionNgn: Number(current.totalCommissionNgn || 0) + commissionNgn,
      pendingCommissionNgn: Number(current.pendingCommissionNgn || 0) + commissionNgn,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  });
}
app.post('/api/affiliate/apply', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const db = getVerifiedPaymentFirestore();
    const ref = db.collection('affiliates').doc(req.auth!.uid);
    const existing = await ref.get();
    if (existing.exists) return res.json({ success: true, affiliate: existing.data() });
    const code = createAffiliateCode(req.auth!.uid);
    const profile = { uid: req.auth!.uid, email: req.auth!.email, code, status: 'PENDING', commissionRate: AFFILIATE_COMMISSION_RATE, totalSalesNgn: 0, totalCommissionNgn: 0, pendingCommissionNgn: 0, paidCommissionNgn: 0, createdAt: new Date().toISOString() };
    await ref.create(profile);
    return res.status(201).json({ success: true, affiliate: profile });
  } catch (error) { return res.status(500).json({ error: error instanceof Error ? error.message : 'Affiliate application failed.' }); }
});
app.get('/api/affiliate/dashboard', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const db = getVerifiedPaymentFirestore();
    const profile = await db.collection('affiliates').doc(req.auth!.uid).get();
    const [commissions, payouts, clicks] = await Promise.all([
      db.collection('affiliateCommissions').where('affiliateUid', '==', req.auth!.uid).limit(500).get(),
      db.collection('affiliatePayouts').where('affiliateUid', '==', req.auth!.uid).limit(100).get(),
      db.collection('affiliateClicks').where('affiliateUid', '==', req.auth!.uid).limit(500).get()
    ]);
    return res.json({ affiliate: profile.exists ? profile.data() : null, commissions: commissions.docs.map((d:any)=>({id:d.id,...d.data()})), payouts: payouts.docs.map((d:any)=>({id:d.id,...d.data()})), clicks: clicks.size });
  } catch (error) { return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not load affiliate dashboard.' }); }
});
app.post('/api/affiliate/track', async (req: Request, res: Response) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const productId = String(req.body?.productId || '').slice(0, 180);
  const visitorId = String(req.body?.visitorId || '').slice(0, 100);
  if (!code || !visitorId) return res.status(400).json({ error: 'Affiliate code and visitor ID are required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const snapshot = await db.collection('affiliates').where('code','==',code).where('status','==','APPROVED').limit(1).get();
    if (snapshot.empty) return res.status(404).json({ tracked: false });
    const affiliate = snapshot.docs[0].data();
    await db.collection('affiliateClicks').doc(crypto.createHash('sha256').update(code+':'+visitorId).digest('hex')).set({ affiliateUid: affiliate.uid, code, productId, visitorId, createdAt: new Date().toISOString() }, { merge: true });
    return res.json({ tracked: true });
  } catch (error) { return res.status(500).json({ error: 'Could not track affiliate visit.' }); }
});
app.post('/api/affiliate/payout-request', requireAuth, async (req: AuthedRequest, res: Response) => {
  const amountNgn = Math.round(Number(req.body?.amountNgn) * 100) / 100;
  const bankDetails = String(req.body?.bankDetails || '').trim().slice(0, 500);
  if (!Number.isFinite(amountNgn) || amountNgn < 1000 || !bankDetails) return res.status(400).json({ error: 'Enter a payout of at least ₦1,000 and your bank details.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const affiliateRef = db.collection('affiliates').doc(req.auth!.uid);
    const payoutRef = db.collection('affiliatePayouts').doc();
    await db.runTransaction(async (tx:any) => {
      const snap = await tx.get(affiliateRef);
      if (!snap.exists || snap.data()?.status !== 'APPROVED') throw new Error('An approved affiliate account is required.');
      const profile = snap.data();
      const available = Number(profile.pendingCommissionNgn || 0);
      if (amountNgn > available) throw new Error('Requested payout exceeds your pending commission balance.');
      tx.create(payoutRef, { affiliateUid: req.auth!.uid, amountNgn, bankDetails, status: 'REQUESTED', createdAt: new Date().toISOString() });
      tx.update(affiliateRef, { pendingCommissionNgn: available - amountNgn, payoutRequestedNgn: Number(profile.payoutRequestedNgn || 0) + amountNgn });
    });
    return res.status(201).json({ success: true, payoutId: payoutRef.id });
  } catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Payout request failed.' }); }
});
app.get('/api/admin/affiliates', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const [affiliates, payouts] = await Promise.all([db.collection('affiliates').limit(500).get(), db.collection('affiliatePayouts').limit(500).get()]);
    return res.json({ affiliates: affiliates.docs.map((d:any)=>({id:d.id,...d.data()})), payouts: payouts.docs.map((d:any)=>({id:d.id,...d.data()})) });
  } catch (error) { return res.status(500).json({ error: 'Could not load affiliate records.' }); }
});
app.post('/api/admin/affiliates/review', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  const uid = String(req.body?.uid || '');
  const status = String(req.body?.status || '');
  if (!uid || !['APPROVED','REJECTED','SUSPENDED'].includes(status)) return res.status(400).json({ error: 'Invalid affiliate review request.' });
  try { await getVerifiedPaymentFirestore().collection('affiliates').doc(uid).set({ status, reviewedAt: new Date().toISOString(), reviewedBy: req.auth!.uid }, { merge: true }); return res.json({ success: true }); }
  catch { return res.status(500).json({ error: 'Could not update affiliate status.' }); }
});
app.post('/api/admin/affiliates/payout', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  const payoutId = String(req.body?.payoutId || '');
  const status = String(req.body?.status || '');
  if (!payoutId || !['PAID','REJECTED'].includes(status)) return res.status(400).json({ error: 'Invalid payout update.' });
  try {
    const db = getVerifiedPaymentFirestore(); const payoutRef = db.collection('affiliatePayouts').doc(payoutId);
    await db.runTransaction(async (tx:any) => {
      const payout = await tx.get(payoutRef); if (!payout.exists || payout.data()?.status !== 'REQUESTED') throw new Error('Payout is no longer pending.');
      const data = payout.data(); const affiliateRef = db.collection('affiliates').doc(data.affiliateUid);
      const affiliateSnap = await tx.get(affiliateRef);
      const affiliateData = affiliateSnap.data() || {};
      tx.update(payoutRef,{status,processedAt:new Date().toISOString(),processedBy:req.auth!.uid});
      tx.set(affiliateRef,{payoutRequestedNgn: Math.max(0,Number(affiliateData.payoutRequestedNgn||0)-Number(data.amountNgn)),...(status==='PAID'?{paidCommissionNgn: Number(affiliateData.paidCommissionNgn||0)+Number(data.amountNgn)}:{pendingCommissionNgn: Number(affiliateData.pendingCommissionNgn||0)+Number(data.amountNgn)})},{merge:true});
    });
    return res.json({success:true});
  } catch (error) { return res.status(400).json({error:error instanceof Error?error.message:'Payout processing failed.'}); }
});
async function notifyVerifiedPayment(input: {
  uid: string; email: string; amountNgn: number; reference: string;
  provider: 'paystack' | 'flutterwave'; paymentMode: string; paymentContext: any;
}) {
  const db = getVerifiedPaymentFirestore();
  try { await processAffiliateCommission(db, input); } catch (error) { console.error('VISBUY affiliate commission processing failed:', error); }
  const isSave = input.paymentMode === 'saveToBuy';
  const title = isSave ? 'Pay Small Small payment received' : 'Payment confirmed';
  const message = isSave
    ? `Your ₦${input.amountNgn.toLocaleString('en-NG')} Pay Small Small contribution was confirmed by ${input.provider}.`
    : `Your ₦${input.amountNgn.toLocaleString('en-NG')} payment was confirmed by ${input.provider}.`;
  const notificationId = 'payment-' + crypto.createHash('sha256').update(input.reference).digest('hex').slice(0, 40);
  const notification = {
    id: notificationId, title, message, type: isSave ? 'savings' : 'order',
    timestamp: new Date().toISOString(), read: false,
    link: isSave ? 'save-to-buy' : 'customer-dashboard',
    paymentReference: input.reference
  };
  const userRef = db.collection('users').doc(input.uid);
  const notificationRef = userRef.collection('notifications').doc(notificationId);
  try {
    await notificationRef.create(notification);
  } catch (error) {
    const existing = await notificationRef.get();
    if (!existing.exists) {
      console.error('Could not persist payment notification:', error);
      return;
    }
  }

  // A webhook and the customer's return verification can race. Persist the
  // alert once, but retry FCM delivery until at least one device accepts it.
  try {
    const current = await notificationRef.get();
    if (current.data()?.pushDeliveredAt) return;
    const tokenSnapshot = await userRef.collection('pushTokens').get();
    const tokens = [...new Set(tokenSnapshot.docs.map((entry) => String(entry.data().token || '')).filter(Boolean))];
    if (!tokens.length) {
      console.warn('VISBUY payment alert is queued until an Android device registers:', input.uid);
      return;
    }
    const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
    if (!adminApp) throw new Error('Firebase Admin app is not initialized for push delivery.');
    const delivery = await getMessaging(adminApp).sendEachForMulticast({
      tokens, notification: { title, body: message },
      android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default' } },
      data: { type: isSave ? 'savings' : 'payment', link: 'notifications', notificationId, reference: input.reference, action: 'open_notifications' }
    });
    const stale = delivery.responses
      .map((result, index) => ({ result, token: tokens[index] }))
      .filter(({ result }) => !result.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(String(result.error?.code || '')));
    if (stale.length) {
      const batch = db.batch();
      for (const item of stale) {
        const tokenId = crypto.createHash('sha256').update(item.token).digest('hex');
        batch.delete(userRef.collection('pushTokens').doc(tokenId));
      }
      await batch.commit();
    }
    if (delivery.successCount > 0) await notificationRef.set({ pushDeliveredAt: new Date().toISOString() }, { merge: true });
    console.info('VISBUY FCM delivery:', { uid: input.uid, successCount: delivery.successCount, failureCount: delivery.failureCount, staleTokenCount: stale.length });
  } catch (error) { console.error('VISBUY push notification delivery failed:', error); }

  // Send the merchant a system notification for every verified customer payment.
  try {
    const admins = await db.collection('adminUsers').get();
    for (const adminDoc of admins.docs) {
      const adminUid = adminDoc.id;
      const adminNotificationId = 'merchant-payment-' + crypto.createHash('sha256').update(input.reference + ':' + adminUid).digest('hex').slice(0, 32);
      const adminUserRef = db.collection('users').doc(adminUid);
      const adminNotificationRef = adminUserRef.collection('notifications').doc(adminNotificationId);
      const adminTitle = 'New VISBUY payment received';
      const adminMessage = '₦' + input.amountNgn.toLocaleString('en-NG') + ' payment received via ' + input.provider + ' (' + input.paymentMode + ').';
      const priorAlert = await adminNotificationRef.get();
      await adminNotificationRef.set({ id: adminNotificationId, title: adminTitle, message: adminMessage, type: 'order', timestamp: new Date().toISOString(), read: false, link: 'admin-dashboard', paymentReference: input.reference }, { merge: true });
      if (priorAlert.data()?.pushDeliveredAt) continue;
      const tokenDocs = await adminUserRef.collection('pushTokens').get();
      const adminTokens = [...new Set(tokenDocs.docs.map((entry:any) => String(entry.data().token || '')).filter(Boolean))];
      const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
      if (adminTokens.length && adminApp) {
        const delivery = await getMessaging(adminApp).sendEachForMulticast({
          tokens: adminTokens, notification: { title: adminTitle, body: adminMessage },
          android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default', color: '#0637B8' } },
          data: { type: 'payment', link: 'admin-dashboard', notificationId: adminNotificationId, reference: input.reference }
        });
        if (delivery.successCount > 0) await adminNotificationRef.set({ pushDeliveredAt: new Date().toISOString() }, { merge: true });
        console.info('VISBUY merchant payment alert:', { adminUid, successCount: delivery.successCount, failureCount: delivery.failureCount });
      }
    }
  } catch (adminAlertError) { console.error('VISBUY merchant payment alert failed:', adminAlertError); }
}

app.post('/api/orders/cancel', requireAuth, async (req: AuthedRequest, res: Response) => {
  const orderId = String(req.body?.orderId || '').trim();
  if (!orderId || orderId.length > 180) return res.status(400).json({ error: 'A valid order ID is required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const orderRef = db.collection('users').doc(req.auth!.uid).collection('orders').doc(orderId);
    const result = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(orderRef);
      if (!snapshot.exists) throw Object.assign(new Error('Order not found.'), { status: 404 });
      const order = snapshot.data()!;
      const createdAt = Date.parse(String(order.createdAt || ''));
      if (!Number.isFinite(createdAt)) throw Object.assign(new Error('This order does not have a verifiable placement time, so online cancellation is unavailable. Contact VISBUY support.'), { status: 409 });
      if (Date.now() - createdAt > 24 * 60 * 60 * 1000) throw Object.assign(new Error('The 24-hour cancellation window has expired.'), { status: 409 });
      if (['CANCELLED', 'DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(String(order.deliveryStatus))) {
        throw Object.assign(new Error('This order can no longer be cancelled online because it has already moved to fulfilment.'), { status: 409 });
      }
      const now = new Date().toISOString();
      const timeline = Array.isArray(order.timeline) ? order.timeline : [];
      const updatedTimeline = [...timeline, { title: 'Order Cancelled', location: 'VISBUY', time: now, isDone: true }];
      transaction.update(orderRef, { deliveryStatus: 'CANCELLED', cancelledAt: now, cancellationReason: 'Customer request', timeline: updatedTimeline, updatedAt: now });
      return { orderNumber: order.orderNumber || orderId, now, updatedTimeline };
    });
    const notificationId = 'order-cancel-' + crypto.createHash('sha256').update(req.auth!.uid + ':' + orderId).digest('hex').slice(0, 32);
    const cancellationMessage = 'Your order ' + result.orderNumber + ' has been cancelled successfully.';
    await db.collection('users').doc(req.auth!.uid).collection('notifications').doc(notificationId).set({
      id: notificationId, title: 'Order cancelled', message: cancellationMessage,
      type: 'order', timestamp: result.now, read: false, link: 'notifications'
    }, { merge: true });
    try {
      const tokenSnapshot = await db.collection('users').doc(req.auth!.uid).collection('pushTokens').get();
      const tokens = tokenSnapshot.docs.map((entry) => String(entry.data().token || '')).filter(Boolean);
      const adminApp = getAdminApps().find((entry) => entry.name === 'visbuy-admin');
      if (tokens.length && adminApp) await getMessaging(adminApp).sendEachForMulticast({
        tokens, notification: { title: 'Order cancelled', body: cancellationMessage },
        android: { priority: 'high', notification: { channelId: 'visbuy_updates', sound: 'default' } },
        data: { type: 'order', link: 'notifications', notificationId }
      });
    } catch (pushError) { console.error('VISBUY order cancellation push delivery failed:', pushError); }
    return res.json({ success: true, orderId, deliveryStatus: 'CANCELLED', timeline: result.updatedTimeline });
  } catch (error) {
    const status = Number((error as any)?.status) || 500;
    return res.status(status).json({ error: error instanceof Error ? error.message : 'Could not cancel this order.' });
  }
});

function paystackReference(uid: string, amountKobo: number, nonce: string) {
  // Keep the provider reference compact. Full checkout metadata is stored
  // server-side in pendingPaymentIntents and never packed into Paystack's ID.
  const payload = Buffer.from(JSON.stringify({ uid, amountKobo, nonce })).toString('base64url');
  const signature = crypto.createHmac('sha256', process.env.PAYSTACK_SECRET_KEY || '').update(payload).digest('hex');
  return `vb_${payload}_${signature}`;
}
function readPaystackReference(reference: string) {
  const parts = reference.match(/^vb_([A-Za-z0-9_-]+)_([a-f0-9]{64})$/i);
  if (!parts) throw new Error('Invalid payment reference');
  const expected = crypto.createHmac('sha256', process.env.PAYSTACK_SECRET_KEY || '').update(parts[1]).digest();
  const actual = Buffer.from(parts[2], 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(expected, actual)) throw new Error('Invalid payment reference signature');
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (!payload.uid || !Number.isSafeInteger(payload.amountKobo) || payload.amountKobo <= 0) throw new Error('Invalid payment reference payload');
  return payload as { uid: string; amountKobo: number; nonce: string };
}

// Paystack: initialize using server-calculated NGN amount and verify against a signed reference.
// Paystack webhook: verify the exact raw payload, then independently verify the transaction with Paystack.
app.get('/api/admin/save-to-buy-plans', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const snapshot = await db.collectionGroup('saveToBuyPlans').limit(500).get();
    const plans = await Promise.all(snapshot.docs.map(async (entry) => {
      const path = entry.ref.path.split('/');
      const uid = path.length === 4 && path[0] === 'users' && path[2] === 'saveToBuyPlans' ? path[1] : String(entry.data()?.userId || '');
      const userSnapshot = uid ? await db.collection('users').doc(uid).get() : null;
      const user = userSnapshot?.data() || {};
      const profile = user.profile || user.customer || {};
      const adminApp = getAdminApps().find((candidate) => candidate.name === 'visbuy-admin');
      const authUser = uid && adminApp ? await getAdminAuth(adminApp).getUser(uid).catch(() => null) : null;
      const pick = (...values: any[]) => values.find(value => typeof value === 'string' && value.trim()) || '';
      const plan = entry.data() || {};
      return {
        id: entry.id, ...plan, userId: uid,
        customer: {
          name: pick(user.name, user.fullName, user.displayName, profile.name, profile.fullName, profile.displayName, authUser?.displayName),
          email: pick(user.email, profile.email, authUser?.email),
          phone: pick(user.phone, user.phoneNumber, user.mobile, profile.phone, profile.phoneNumber, profile.mobile, authUser?.phoneNumber),
          whatsapp: pick(user.whatsapp, profile.whatsapp),
          address: pick(user.address, user.deliveryAddress, profile.address, profile.deliveryAddress),
          city: pick(user.city, profile.city), state: pick(user.state, profile.state), country: pick(user.country, profile.country),
        }
      };
    }));
    plans.sort((a: any, b: any) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    return res.json({ plans });
  } catch (error) {
    console.error('VISBUY admin Pay Small Small plans load failed:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not load Pay Small Small plans.' });
  }
});

app.get('/api/customer/save-to-buy', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const db = getVerifiedPaymentFirestore();
    const uid = req.auth!.uid;
    const email = String(req.auth?.email || '').trim().toLowerCase();
    const ownPayments = await db.collection('paymentVerifications').where('uid', '==', uid).get();
    const paymentById = new Map<string, any>(ownPayments.docs.map((entry: any) => [entry.id, entry]));
    // Also recover verified history created under an earlier UID only when the
    // payment provider's recorded customer email exactly matches this account.
    if (email) {
      const emailMatches = await db.collection('paymentVerifications').where('email', '==', req.auth!.email).get();
      emailMatches.docs.forEach((entry: any) => {
        if (String(entry.data()?.email || '').trim().toLowerCase() === email) paymentById.set(entry.id, entry);
      });
    }
    const paymentDocs = Array.from(paymentById.values());
    const ownerUids = new Set<string>([uid]);
    paymentDocs.forEach((entry: any) => {
      const data = entry.data() || {};
      if (data.uid && (data.uid === uid || String(data.email || '').trim().toLowerCase() === email)) {
        ownerUids.add(String(data.uid));
      }
    });
    const planSnapshots = await Promise.all(Array.from(ownerUids).map((ownerUid) =>
      db.collection('users').doc(ownerUid).collection('saveToBuyPlans').get()
    ));
    const plans = planSnapshots.flatMap((snapshot: any) => snapshot.docs.map((entry: any) => ({
      id: entry.id, ...entry.data()
    })));
    const payments = paymentDocs.map((entry: any) => ({ id: entry.id, ...entry.data() }))
      .filter((payment: any) => payment.status === 'success'
        && (payment.uid === uid || String(payment.email || '').trim().toLowerCase() === email)
        && (payment.paymentMode === 'saveToBuy' || payment.paymentContext?.paymentMode === 'saveToBuy'))
      .sort((a: any, b: any) => String(b.verifiedAt || b.paidAt || '').localeCompare(String(a.verifiedAt || a.paidAt || '')));
    plans.sort((a: any, b: any) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    return res.json({ plans, payments });
  } catch (error) {
    console.error('VISBUY customer Pay Small Small history failed:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not load your verified savings history.' });
  }
});

app.get('/api/admin/payment-records', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  try {
    const db = getVerifiedPaymentFirestore();
    const snapshot = await db.collection('paymentVerifications').orderBy('verifiedAt', 'desc').limit(500).get();
    return res.json({ payments: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not load payment records.' });
  }
});

async function applyVerifiedSaveToBuyPayment(db: any, uid: string, paymentContext: any, reference: string, amountKobo: number) {
  if (paymentContext?.paymentMode !== 'saveToBuy') return;
  const amountNgn = amountKobo / 100;
  const amountUSD = amountNgn / (ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === 'NG')?.exchangeRateToUSD || 1500);
  const frequency = ['daily', 'weekly', 'monthly'].includes(String(paymentContext.saveFrequency)) ? paymentContext.saveFrequency : 'daily';
  const dueDate = (from = new Date()) => {
    const due = new Date(from);
    due.setUTCDate(due.getUTCDate() + (frequency === 'daily' ? 1 : frequency === 'weekly' ? 7 : 30));
    due.setUTCHours(7, 0, 0, 0);
    return due;
  };
  const deposit = { id: 'dep-' + reference, date: 'Today', amountUSD, paymentRef: reference };
  if (paymentContext.saveToBuyPlanId) {
    const planRef = db.collection('users').doc(uid).collection('saveToBuyPlans').doc(String(paymentContext.saveToBuyPlanId));
    await db.runTransaction(async (transaction: any) => {
      const snapshot = await transaction.get(planRef);
      if (!snapshot.exists) throw new Error('The Pay Small Small plan could not be found for this contribution.');
      const plan = snapshot.data() || {};
      const deposits = Array.isArray(plan.deposits) ? plan.deposits : [];
      if (deposits.some((entry: any) => entry.paymentRef === reference)) return;
      const totalDepositedUSD = Number(plan.totalDepositedUSD || 0) + amountUSD;
      const completed = totalDepositedUSD >= Number(plan.totalAmountUSD || 0);
      transaction.update(planRef, {
        totalDepositedUSD,
        nextDepositDue: completed ? 'Completed' : frequency === 'daily' ? 'Tomorrow' : frequency === 'weekly' ? 'In 7 days' : 'In 30 days',
        nextDepositDueAt: completed ? null : dueDate().toISOString(),
        status: completed ? 'COMPLETED' : 'SAVING',
        deposits: [...deposits, deposit],
        updatedAt: new Date().toISOString()
      });
    });
    return;
  }
  const firstItem = Array.isArray(paymentContext.cartItems) ? paymentContext.cartItems[0] : null;
  const productId = String(firstItem?.productId || '');
  if (!productId) throw new Error('The Pay Small Small payment is missing its product reference.');
  const productSnapshot = await db.collection('products').doc(productId).get();
  if (!productSnapshot.exists) throw new Error('The Pay Small Small product could not be found after payment verification.');
  const product = productSnapshot.data() || {};
  const totalAmountUSD = Number(product.basePriceUSD || 0) * Math.max(1, Number(firstItem?.quantity || 1));
  if (!(totalAmountUSD > 0)) throw new Error('The Pay Small Small product price is invalid.');
  const completed = amountUSD >= totalAmountUSD;
  const planId = 'save-' + reference;
  const planRef = db.collection('users').doc(uid).collection('saveToBuyPlans').doc(planId);
  await db.runTransaction(async (transaction: any) => {
    const snapshot = await transaction.get(planRef);
    if (snapshot.exists) return;
    transaction.create(planRef, {
      id: planId, userId: uid, productId, productName: String(product.name || 'Pay Small Small product'),
      productImage: Array.isArray(product.images) ? String(product.images[0] || '') : '',
      totalAmountUSD, minDepositPercent: 0, initialDepositUSD: amountUSD, totalDepositedUSD: amountUSD,
      frequency, nextDepositDue: completed ? 'Completed' : frequency === 'daily' ? 'Tomorrow' : frequency === 'weekly' ? 'In 7 days' : 'In 30 days',
      nextDepositDueAt: completed ? null : dueDate().toISOString(), status: completed ? 'COMPLETED' : 'SAVING',
      deposits: [deposit], createdAt: new Date().toISOString(), paymentReference: reference
    });
  });
}


app.post('/api/admin/payments/reconcile-paystack', requireAuth, async (req: AuthedRequest, res: Response) => {
  if (!await isAuthorizedAdminRequest(req)) return res.status(403).json({ error: 'Administrator access required.' });
  const reference = String(req.body?.reference || '').trim();
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return res.status(503).json({ error: 'Paystack secret key is not configured on the server.' });
  try {
    const signed = readPaystackReference(reference);
    const db = getVerifiedPaymentFirestore();
    const intentSnapshot = await db.collection('pendingPaymentIntents').doc(reference).get();
    const intent = intentSnapshot.data();
    if (!intentSnapshot.exists || intent?.uid !== signed.uid || intent?.provider !== 'paystack' || Number(intent?.amountKobo) !== signed.amountKobo) {
      return res.status(404).json({ error: 'No matching VISBUY checkout intent exists for this reference.' });
    }
    const response = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
      headers: { Authorization: 'Bearer ' + secret, Accept: 'application/json' }
    });
    const result = await response.json() as any;
    if (!response.ok || !result.status || result.data?.status !== 'success' || result.data?.reference !== reference
      || result.data?.currency !== 'NGN' || Number(result.data?.amount) !== signed.amountKobo) {
      return res.status(409).json({ error: 'Paystack has not confirmed a successful ₦' + (signed.amountKobo / 100).toLocaleString('en-NG') + ' transaction for this reference.' });
    }
    const paymentContext = intent.paymentContext || {};
    const paymentRef = db.collection('paymentVerifications').doc(reference);
    const record = {
      uid: signed.uid, email: String(result.data?.customer?.email || ''),
      customerName: String(result.data?.customer?.first_name || '') + ' ' + String(result.data?.customer?.last_name || ''),
      amountKobo: signed.amountKobo, amountNgn: signed.amountKobo / 100, currency: 'NGN',
      status: 'success', provider: 'paystack', reference,
      paymentMode: paymentContext.paymentMode || 'unknown', paymentContext,
      transactionId: String(result.data?.id || ''), paidAt: result.data?.paid_at || null,
      verifiedAt: new Date().toISOString(), source: 'admin-reconciliation'
    };
    try { await paymentRef.create(record); }
    catch {
      const existing = await paymentRef.get();
      const prior = existing.data();
      if (!existing.exists || prior?.uid !== signed.uid || prior?.provider !== 'paystack' || Number(prior?.amountKobo) !== signed.amountKobo) {
        throw new Error('An existing payment record does not match this Paystack transaction.');
      }
      await paymentRef.set({ ...record, verifiedAt: prior?.verifiedAt || record.verifiedAt }, { merge: true });
    }
    await applyVerifiedSaveToBuyPayment(db, signed.uid, paymentContext, reference, signed.amountKobo);
    await notifyVerifiedPayment({ uid: signed.uid, email: String(result.data?.customer?.email || ''), amountNgn: signed.amountKobo / 100, reference, provider: 'paystack', paymentMode: paymentContext.paymentMode || 'unknown', paymentContext });
    return res.json({ success: true, reference, amountNgn: signed.amountKobo / 100, paymentMode: paymentContext.paymentMode || 'unknown', customerEmail: String(result.data?.customer?.email || '') });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Could not reconcile this Paystack payment.' });
  }
});

app.post('/api/webhooks/paystack', async (req: any, res: Response) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const rawBody: Buffer | undefined = req.rawBody;
  if (!rawBody) return res.status(401).json({ received: false });

  // Prefer Paystack's modern timestamped signing-secret header when configured.
  // Keep the legacy API-secret signature as a backwards-compatible fallback.
  let signatureValid = false;
  const modernHeader = String(req.headers['paystack-signature'] || '');
  if (modernHeader && signingSecret) {
    let timestamp = '';
    const signatures: string[] = [];
    for (const part of modernHeader.split(',')) {
      const index = part.indexOf('=');
      if (index < 0) continue;
      const key = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (key === 't') timestamp = value;
      if (key === 'v1') {
        const colon = value.indexOf(':');
        if (colon >= 0) signatures.push(value.slice(colon + 1));
      }
    }
    const seconds = Number(timestamp);
    if (/^\d+$/.test(timestamp) && Number.isSafeInteger(seconds) && Math.abs(Math.floor(Date.now() / 1000) - seconds) <= 300) {
      const expected = crypto.createHmac('sha512', signingSecret).update(String(seconds) + '.').update(rawBody).digest();
      signatureValid = signatures.some((value) => {
        if (!/^[a-f0-9]{128}$/i.test(value)) return false;
        const received = Buffer.from(value, 'hex');
        return received.length === expected.length && crypto.timingSafeEqual(expected, received);
      });
    }
  }
  if (!signatureValid && secret) {
    const legacy = String(req.headers['x-paystack-signature'] || '');
    if (/^[a-f0-9]{128}$/i.test(legacy)) {
      const expected = crypto.createHmac('sha512', secret).update(rawBody).digest();
      const received = Buffer.from(legacy, 'hex');
      signatureValid = received.length === expected.length && crypto.timingSafeEqual(expected, received);
    }
  }
  if (!signatureValid) return res.status(401).json({ received: false, error: 'Invalid Paystack webhook signature.' });
  let event: any;
  try { event = JSON.parse(rawBody.toString('utf8')); } catch { return res.status(400).json({ received: false }); }
  if (event?.event !== 'charge.success' || !event?.data?.reference) return res.status(200).json({ received: true, ignored: true });
  const reference = String(event.data.reference);
  try {
    const signed = readPaystackReference(reference);
    const intentSnapshot = await getVerifiedPaymentFirestore().collection('pendingPaymentIntents').doc(reference).get();
    const intent = intentSnapshot.data();
    if (!intentSnapshot.exists || intent?.uid !== signed.uid || intent?.provider !== 'paystack' || Number(intent?.amountKobo) !== signed.amountKobo) throw new Error('Paystack checkout intent is missing or does not match this reference.');
    const paymentContext = intent.paymentContext || {};
    const verifyResponse = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), { headers: { Authorization: 'Bearer ' + secret, Accept: 'application/json' } });
    const verified = await verifyResponse.json() as any;
    if (!verifyResponse.ok || !verified.status || verified.data?.status !== 'success'
      || verified.data?.reference !== reference || verified.data?.currency !== 'NGN'
      || Number(verified.data?.amount) !== signed.amountKobo) return res.status(400).json({ received: false, error: 'Transaction verification failed.' });
    const db = getVerifiedPaymentFirestore();
    const paymentRef = db.collection('paymentVerifications').doc(reference);
    const record = {
      uid: signed.uid, email: String(verified.data?.customer?.email || ''),
      amountKobo: signed.amountKobo, amountNgn: signed.amountKobo / 100, currency: 'NGN',
      status: 'success', provider: 'paystack', reference,
      paymentMode: paymentContext.paymentMode || 'unknown',
      paymentContext,
      customerName: String(verified.data?.customer?.first_name || '') + ' ' + String(verified.data?.customer?.last_name || ''),
      transactionId: String(verified.data?.id || ''), paidAt: verified.data?.paid_at || null,
      verifiedAt: new Date().toISOString(), source: 'webhook'
    };
    try { await paymentRef.create(record); }
    catch {
      const existing = await paymentRef.get();
      const prior = existing.data();
      if (!existing.exists || prior?.uid !== signed.uid || prior?.provider !== 'paystack' || Number(prior?.amountKobo) !== signed.amountKobo) {
        throw new Error('An existing payment reference does not match this verified Flutterwave transaction.');
      }
    }
    await applyVerifiedSaveToBuyPayment(db, signed.uid, paymentContext, reference, signed.amountKobo);
    await notifyVerifiedPayment({ uid: signed.uid, email: String(verified.data?.customer?.email || ''), amountNgn: signed.amountKobo / 100, reference, provider: 'paystack', paymentMode: paymentContext.paymentMode || 'unknown', paymentContext });
    return res.status(200).json({ received: true });
  } catch (error) {
    return res.status(400).json({ received: false, error: error instanceof Error ? error.message : 'Webhook processing failed.' });
  }
});

app.post('/api/payments/paystack/initialize', requireAuth, async (req: AuthedRequest, res: Response) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const amountKobo = Math.round(Number(req.body?.amountNgn) * 100);
  const email = String(req.body?.email || req.auth?.email || '').trim();
  if (!secret) return res.status(503).json({ error: 'Paystack secret key is not configured on the server.' });
  let adminDb: ReturnType<typeof getVerifiedPaymentFirestore>;
  try { adminDb = getVerifiedPaymentFirestore(); } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : 'Verified payment storage is not configured.' }); }
  const paymentContext = req.body?.paymentContext;
  if (!paymentContext || !['osusu', 'payNow', 'saveToBuy'].includes(String(paymentContext.paymentMode))) {
    return res.status(400).json({ error: 'A supported checkout payment context is required.' });
  }
  const country = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === paymentContext.countryCode);
  if (!country) return res.status(400).json({ error: 'Unsupported checkout country.' });
  const nigeriaCurrency = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === 'NG')!;
  try {
    if (paymentContext.paymentMode === 'osusu') {
      if (!paymentContext.osusuGroupId || !Number.isInteger(paymentContext.osusuPosition)) return res.status(400).json({ error: 'A valid Osusu group and allocation position are required.' });
      const groupDoc = await adminDb.collection('osusuGroups').doc(String(paymentContext.osusuGroupId)).get();
      if (!groupDoc.exists) return res.status(404).json({ error: 'This Osusu group is no longer available.' });
      const group = groupDoc.data()!;
      const reservedSlots = Number(group.maxMembers) === 8 ? [1] : (Array.isArray(group.reservedSlots) && [2, 3].includes(group.reservedSlots.length) ? group.reservedSlots.map(Number) : [1, 2, 3]);
      const participantCapacity = Number(group.maxMembers) - reservedSlots.length;
      const requestedPosition = Number(paymentContext.osusuPosition);
      if (group.status !== 'RECRUITING' || !Array.isArray(group.members) || ![8, 10].includes(Number(group.maxMembers)) || Number(group.totalPriceUSD) * nigeriaCurrency.exchangeRateToUSD < 50000 || group.members.length >= participantCapacity) return res.status(409).json({ error: 'This Osusu group is full, closed, or does not meet the eligible product rules.' });
      if (group.members.some((member: any) => member.userId === req.auth!.uid)) return res.status(409).json({ error: 'You have already joined this Osusu group.' });
      if (!Number.isInteger(requestedPosition) || requestedPosition < 1 || requestedPosition > Number(group.maxMembers) || reservedSlots.includes(requestedPosition)) return res.status(400).json({ error: 'That Osusu position is reserved or invalid. Select an available position.' });
      if (group.members.some((member: any) => Number(member.allocationPosition) === Number(paymentContext.osusuPosition))) return res.status(409).json({ error: 'That Osusu position has just been taken.' });
      const contributionPerCycleUSD = Number((Number(group.totalPriceUSD) / participantCapacity).toFixed(2));
       const expectedKobo = Math.round(contributionPerCycleUSD * nigeriaCurrency.exchangeRateToUSD) * 100;
      if (!Number.isSafeInteger(amountKobo) || amountKobo !== expectedKobo) return res.status(409).json({ error: 'The Osusu contribution amount changed. Refresh the group and try again.' });
    } else {
      if (!Array.isArray(paymentContext.cartItems) || paymentContext.cartItems.length < 1 || paymentContext.cartItems.length > 20) return res.status(400).json({ error: 'A valid checkout cart is required.' });
      if (!['payNow', 'saveToBuy'].includes(String(paymentContext.paymentMode))) return res.status(400).json({ error: 'This payment mode is not available through Paystack checkout.' });
      let subtotalUSD = 0;
      for (const cartItem of paymentContext.cartItems) {
      const productId = String(cartItem.productId || '');
      const quantity = Number(cartItem.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return res.status(400).json({ error: 'Invalid product or quantity in checkout cart.' });
      const savedProduct = await adminDb.collection('products').doc(productId).get();
      const productData = savedProduct.exists ? savedProduct.data() : null;
      const unitPrice = Number(productData?.basePriceUSD);
      const stockCount = Number(productData?.stockCount ?? 0);
      if (!productData || !Number.isFinite(unitPrice) || unitPrice <= 0) return res.status(400).json({ error: 'A product in your cart is no longer available at a verified price. Refresh the marketplace and try again.' });
      if (stockCount > 0 && quantity > stockCount) return res.status(409).json({ error: 'The requested product quantity is not currently in stock.' });
      subtotalUSD += unitPrice * quantity;
    }
    const deliveryDoc = await adminDb.collection('platformSettings').doc('delivery').get();
    const configuredDeliveryFeeNgn = Math.max(0, Number(deliveryDoc.data()?.nigeriaDeliveryFeeNgn ?? 9000));
    const shippingUSD = paymentContext.deliveryMethod === 'DOORSTEP_EXPRESS' ? configuredDeliveryFeeNgn / country.exchangeRateToUSD : 0;
    const taxUSD = subtotalUSD * country.taxRatePercent / 100;
    const fullTotalUSD = subtotalUSD + shippingUSD + taxUSD;
    const saveContributionNgn = Number(paymentContext.saveContributionNgn);
    if (paymentContext.paymentMode === 'saveToBuy' && (!Number.isFinite(saveContributionNgn) || saveContributionNgn < 1000)) {
      return res.status(400).json({ error: 'Choose a Pay Small Small contribution of at least ₦1,000.' });
    }
    const expectedUSD = paymentContext.paymentMode === 'saveToBuy'
      ? Math.min(fullTotalUSD, saveContributionNgn / nigeriaCurrency.exchangeRateToUSD)
      : fullTotalUSD;
    const expectedKobo = Math.round(expectedUSD * nigeriaCurrency.exchangeRateToUSD) * 100;
    if (amountKobo !== expectedKobo) return res.status(409).json({ error: 'The checkout total changed or a reward discount is not supported by the verified payment quote. Refresh checkout and try again without rewards.' });
    }
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 100 || amountKobo > 100000000000 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid customer email and payment amount of at least ₦1 are required.' });
    }
    const reference = paystackReference(req.auth!.uid, amountKobo, crypto.randomBytes(16).toString('hex'));
    await adminDb.collection('pendingPaymentIntents').doc(reference).set({
      uid: req.auth!.uid, amountKobo, provider: 'paystack', paymentContext,
      createdAt: new Date().toISOString(), status: 'pending'
    });
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, amount: amountKobo, currency: 'NGN', reference, callback_url: 'https://shop.visibyltechnologies.biz/payment-return.html?provider=paystack' }),
    });
    const data = await response.json() as any;
    if (!response.ok || !data.status || !data.data?.authorization_url) return res.status(502).json({ error: data.message || 'Paystack could not initialize this payment.' });
    return res.json({ authorizationUrl: data.data.authorization_url, reference });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Paystack initialization failed.' });
  }
});

app.post('/api/payments/paystack/verify', requireAuth, async (req: AuthedRequest, res: Response) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const reference = String(req.body?.reference || '');
  if (!secret) return res.status(503).json({ error: 'Paystack secret key is not configured on the server.' });
  try {
    const signed = readPaystackReference(reference);
    if (signed.uid !== req.auth!.uid) return res.status(403).json({ error: 'This payment reference belongs to another account.' });
    const intentSnapshot = await getVerifiedPaymentFirestore().collection('pendingPaymentIntents').doc(reference).get();
    const intent = intentSnapshot.data();
    if (!intentSnapshot.exists || intent?.uid !== signed.uid || intent?.provider !== 'paystack' || Number(intent?.amountKobo) !== signed.amountKobo) return res.status(404).json({ success: false, error: 'Paystack checkout session has expired. Please start checkout again.' });
    const paymentContext = intent.paymentContext || {};
    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    });
    const result = await response.json() as any;
    if (!response.ok || !result.status || result.data?.status !== 'success') return res.status(402).json({ success: false, error: result.message || 'Paystack has not confirmed this payment.' });
    if (Number(result.data.amount) !== signed.amountKobo || result.data.currency !== 'NGN' || result.data.reference !== reference) {
      return res.status(409).json({ success: false, error: 'The confirmed payment amount or currency does not match this checkout.' });
    }
    const paymentDoc = getVerifiedPaymentFirestore().collection('paymentVerifications').doc(reference);
    const paymentRecord = { uid: req.auth!.uid, email: String(result.data?.customer?.email || req.auth!.email || ''), customerName: String(result.data?.customer?.first_name || '') + ' ' + String(result.data?.customer?.last_name || ''), amountKobo: signed.amountKobo, amountNgn: signed.amountKobo / 100, currency: 'NGN', status: 'success', provider: 'paystack', reference, transactionId: String(result.data?.id || ''), paidAt: result.data?.paid_at || null, paymentMode: paymentContext.paymentMode || 'unknown', paymentContext, verifiedAt: new Date().toISOString(), source: 'customer-verification' };
    try { await paymentDoc.create(paymentRecord); }
    catch (writeError) {
      const existing = await paymentDoc.get();
      if (!existing.exists || existing.data()?.uid !== req.auth!.uid || existing.data()?.amountKobo !== signed.amountKobo) throw writeError;
    }
    await applyVerifiedSaveToBuyPayment(getVerifiedPaymentFirestore(), signed.uid, paymentContext, reference, signed.amountKobo);
    if (paymentContext?.paymentMode === 'osusu') {
      const groupRef = getVerifiedPaymentFirestore().collection('osusuGroups').doc(String(paymentContext.osusuGroupId));
      await getVerifiedPaymentFirestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(groupRef);
        if (!snapshot.exists) throw new Error('The Osusu group was removed before membership could be confirmed.');
        const group = snapshot.data()!;
        const members = Array.isArray(group.members) ? group.members : [];
        if (members.some((member: any) => member.paymentReference === reference && member.userId === req.auth!.uid)) return;
        const position = Number(paymentContext.osusuPosition);
        const reservedSlots = Number(group.maxMembers) === 8 ? [1] : (Array.isArray(group.reservedSlots) && [2, 3].includes(group.reservedSlots.length) ? group.reservedSlots.map(Number) : [1, 2, 3]);
        const participantCapacity = Number(group.maxMembers) - reservedSlots.length;
        if (group.status !== 'RECRUITING' || ![8, 10].includes(Number(group.maxMembers)) || Number(group.totalPriceUSD) * nigeriaCurrency.exchangeRateToUSD < 50000 || members.length >= participantCapacity || !Number.isInteger(position) || position < 1 || position > Number(group.maxMembers) || reservedSlots.includes(position) || members.some((member: any) => member.userId === req.auth!.uid || Number(member.allocationPosition) === position)) {
          throw new Error('This Osusu position is reserved or no longer available. Contact VISBUY support with your Paystack reference.');
        }
        const nextMembers = [...members, { userId: req.auth!.uid, name: req.auth!.email, avatar: '', countryCode: 'NG', allocationPosition: position, paymentStatus: 'PAID', deliveryStatus: 'AWAITING_CYCLE', joinedAt: new Date().toISOString(), paymentReference: reference }];
        transaction.update(groupRef, { members: nextMembers, status: nextMembers.length >= participantCapacity ? 'ACTIVE' : 'RECRUITING', updatedAt: new Date().toISOString() });
      });
    }
    await notifyVerifiedPayment({ uid: signed.uid, email: req.auth!.email, amountNgn: signed.amountKobo / 100, reference, provider: 'paystack', paymentMode: paymentContext.paymentMode || 'unknown', paymentContext });
    return res.json({ success: true, reference, amountNgn: signed.amountKobo / 100, currency: 'NGN', status: 'success' });
  } catch (error) {
    return res.status(400).json({ success: false, error: error instanceof Error ? error.message : 'Payment verification failed.' });
  }
});


function flutterwaveReference(uid: string, amountKobo: number, nonce: string, paymentContext?: any) {
  const payload = Buffer.from(JSON.stringify({ uid, amountKobo, nonce, paymentContext })).toString('hex');
  const signature = crypto.createHmac('sha256', process.env.FLW_SECRET_KEY || '').update(payload).digest('hex');
  return `vb_${payload}_${signature}`;
}
function readFlutterwaveReference(reference: string) {
  const parts = reference.match(/^vb_([a-f0-9]+)_([a-f0-9]{64})$/i);
  if (!parts) throw new Error('Invalid payment reference');
  const expected = crypto.createHmac('sha256', process.env.FLW_SECRET_KEY || '').update(parts[1]).digest();
  const actual = Buffer.from(parts[2], 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error('Invalid payment reference signature');
  const payload = JSON.parse(Buffer.from(parts[1], 'hex').toString('utf8'));
  if (!payload.uid || !Number.isSafeInteger(payload.amountKobo) || payload.amountKobo <= 0) throw new Error('Invalid payment reference payload');
  return payload as { uid: string; amountKobo: number; nonce: string; paymentContext?: any };
}

// Flutterwave: initialize using server-calculated NGN amount and verify against a signed reference.
app.post('/api/webhooks/flutterwave', async (req: any, res: Response) => {
  const secretHash = process.env.FLW_WEBHOOK_SECRET_HASH;
  const rawBody: Buffer | undefined = req.rawBody;
  const modernSignature = String(req.headers['flutterwave-signature'] || '');
  const legacyHash = String(req.headers['verif-hash'] || '');
  if (!secretHash || !rawBody) return res.status(401).json({ received: false });
  // Current Flutterwave webhook signature is HMAC-SHA256 over the exact raw body.
  // Also accept the legacy verif-hash header used by existing dashboard settings.
  const expectedModern = crypto.createHmac('sha256', secretHash).update(rawBody).digest('base64');
  const modernBuffer = Buffer.from(modernSignature);
  const expectedBuffer = Buffer.from(expectedModern);
  const modernValid = Boolean(modernSignature) && modernBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(modernBuffer, expectedBuffer);
  const legacyBuffer = Buffer.from(legacyHash);
  const secretBuffer = Buffer.from(secretHash);
  const legacyValid = Boolean(legacyHash) && legacyBuffer.length === secretBuffer.length && crypto.timingSafeEqual(legacyBuffer, secretBuffer);
  if (!modernValid && !legacyValid) return res.status(401).json({ received: false, error: 'Invalid Flutterwave webhook signature.' });
  const event = req.body;
  const transactionId = String(event?.data?.id || '');
  const reference = String(event?.data?.tx_ref || '');
  if (!transactionId || !/^\d+$/.test(transactionId) || !reference) return res.status(200).json({ received: true, ignored: true });
  const secret = process.env.FLW_SECRET_KEY;
  if (!secret) return res.status(503).json({ received: false });
  try {
    const signed = readFlutterwaveReference(reference);
    const response = await fetch('https://api.flutterwave.com/v3/transactions/' + encodeURIComponent(transactionId) + '/verify', { headers: { Authorization: 'Bearer ' + secret, Accept: 'application/json' } });
    const verified = await response.json() as any;
    if (!response.ok || !verified.status || verified.data?.status !== 'successful'
      || verified.data?.tx_ref !== reference || verified.data?.currency !== 'NGN'
      || Number(verified.data?.amount) !== signed.amountKobo / 100) return res.status(400).json({ received: false, error: 'Transaction verification failed.' });
    const db = getVerifiedPaymentFirestore();
    const paymentRef = db.collection('paymentVerifications').doc(reference);
    const record = {
      uid: signed.uid, email: String(verified.data?.customer?.email || ''),
      amountKobo: signed.amountKobo, amountNgn: signed.amountKobo / 100, currency: 'NGN',
      status: 'success', provider: 'flutterwave', reference,
      paymentMode: signed.paymentContext?.paymentMode || 'unknown',
      paymentContext: signed.paymentContext || {},
      customerName: String(verified.data?.customer?.name || ''),
      transactionId, paidAt: verified.data?.created_at || null,
      verifiedAt: new Date().toISOString(), source: 'webhook'
    };
    try { await paymentRef.create(record); }
    catch {
      const existing = await paymentRef.get();
      const prior = existing.data();
      if (!existing.exists || prior?.uid !== signed.uid || prior?.provider !== 'flutterwave'
        || Number(prior?.amountKobo) !== signed.amountKobo) throw new Error('An existing payment reference does not match this verified Flutterwave transaction.');
    }
    const paymentContext = signed.paymentContext || {};
    if (paymentContext.paymentMode === 'saveToBuy') {
      await applyVerifiedSaveToBuyPayment(db, signed.uid, paymentContext, reference, signed.amountKobo);
    }
    await notifyVerifiedPayment({
      uid: signed.uid, email: String(verified.data?.customer?.email || ''),
      amountNgn: signed.amountKobo / 100, reference, provider: 'flutterwave',
      paymentMode: paymentContext.paymentMode || 'unknown', paymentContext
    });
    return res.status(200).json({ received: true });
  } catch (error) {
    return res.status(400).json({ received: false, error: error instanceof Error ? error.message : 'Webhook processing failed.' });
  }
});

app.post('/api/payments/flutterwave/initialize', requireAuth, async (req: AuthedRequest, res: Response) => {
  const secret = process.env.FLW_SECRET_KEY;
  const amountKobo = Math.round(Number(req.body?.amountNgn) * 100);
  const email = String(req.body?.email || req.auth?.email || '').trim();
  if (!secret) return res.status(503).json({ error: 'Flutterwave secret key is not configured on the server.' });
  let adminDb: ReturnType<typeof getVerifiedPaymentFirestore>;
  try { adminDb = getVerifiedPaymentFirestore(); } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : 'Verified payment storage is not configured.' }); }
  const paymentContext = req.body?.paymentContext;
  if (!paymentContext || !['osusu', 'payNow', 'saveToBuy'].includes(String(paymentContext.paymentMode))) {
    return res.status(400).json({ error: 'A supported checkout payment context is required.' });
  }
  const country = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === paymentContext.countryCode);
  if (!country) return res.status(400).json({ error: 'Unsupported checkout country.' });
  const nigeriaCurrency = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === 'NG')!;
  try {
    if (paymentContext.paymentMode === 'osusu') {
      if (!paymentContext.osusuGroupId || !Number.isInteger(paymentContext.osusuPosition)) return res.status(400).json({ error: 'A valid Osusu group and allocation position are required.' });
      const groupDoc = await adminDb.collection('osusuGroups').doc(String(paymentContext.osusuGroupId)).get();
      if (!groupDoc.exists) return res.status(404).json({ error: 'This Osusu group is no longer available.' });
      const group = groupDoc.data()!;
      const reservedSlots = Number(group.maxMembers) === 8 ? [1] : (Array.isArray(group.reservedSlots) && [2, 3].includes(group.reservedSlots.length) ? group.reservedSlots.map(Number) : [1, 2, 3]);
      const participantCapacity = Number(group.maxMembers) - reservedSlots.length;
      const requestedPosition = Number(paymentContext.osusuPosition);
      if (group.status !== 'RECRUITING' || !Array.isArray(group.members) || ![8, 10].includes(Number(group.maxMembers)) || Number(group.totalPriceUSD) * nigeriaCurrency.exchangeRateToUSD < 50000 || group.members.length >= participantCapacity) return res.status(409).json({ error: 'This Osusu group is full, closed, or does not meet the eligible product rules.' });
      if (group.members.some((member: any) => member.userId === req.auth!.uid)) return res.status(409).json({ error: 'You have already joined this Osusu group.' });
      if (!Number.isInteger(requestedPosition) || requestedPosition < 1 || requestedPosition > Number(group.maxMembers) || reservedSlots.includes(requestedPosition)) return res.status(400).json({ error: 'That Osusu position is reserved or invalid. Select an available position.' });
      if (group.members.some((member: any) => Number(member.allocationPosition) === Number(paymentContext.osusuPosition))) return res.status(409).json({ error: 'That Osusu position has just been taken.' });
      const contributionPerCycleUSD = Number((Number(group.totalPriceUSD) / participantCapacity).toFixed(2));
       const expectedKobo = Math.round(contributionPerCycleUSD * nigeriaCurrency.exchangeRateToUSD) * 100;
      if (!Number.isSafeInteger(amountKobo) || amountKobo !== expectedKobo) return res.status(409).json({ error: 'The Osusu contribution amount changed. Refresh the group and try again.' });
    } else {
      if (!Array.isArray(paymentContext.cartItems) || paymentContext.cartItems.length < 1 || paymentContext.cartItems.length > 20) return res.status(400).json({ error: 'A valid checkout cart is required.' });
      if (!['payNow', 'saveToBuy'].includes(String(paymentContext.paymentMode))) return res.status(400).json({ error: 'This payment mode is not available through Flutterwave checkout.' });
      let subtotalUSD = 0;
      for (const cartItem of paymentContext.cartItems) {
      const productId = String(cartItem.productId || '');
      const quantity = Number(cartItem.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return res.status(400).json({ error: 'Invalid product or quantity in checkout cart.' });
      const savedProduct = await adminDb.collection('products').doc(productId).get();
      const productData = savedProduct.exists ? savedProduct.data() : null;
      const unitPrice = Number(productData?.basePriceUSD);
      const stockCount = Number(productData?.stockCount ?? 0);
      if (!productData || !Number.isFinite(unitPrice) || unitPrice <= 0) return res.status(400).json({ error: 'A product in your cart is no longer available at a verified price. Refresh the marketplace and try again.' });
      if (stockCount > 0 && quantity > stockCount) return res.status(409).json({ error: 'The requested product quantity is not currently in stock.' });
      subtotalUSD += unitPrice * quantity;
    }
    const deliveryDoc = await adminDb.collection('platformSettings').doc('delivery').get();
    const configuredDeliveryFeeNgn = Math.max(0, Number(deliveryDoc.data()?.nigeriaDeliveryFeeNgn ?? 9000));
    const shippingUSD = paymentContext.deliveryMethod === 'DOORSTEP_EXPRESS' ? configuredDeliveryFeeNgn / country.exchangeRateToUSD : 0;
    const taxUSD = subtotalUSD * country.taxRatePercent / 100;
    const fullTotalUSD = subtotalUSD + shippingUSD + taxUSD;
    const saveContributionNgn = Number(paymentContext.saveContributionNgn);
    if (paymentContext.paymentMode === 'saveToBuy' && (!Number.isFinite(saveContributionNgn) || saveContributionNgn < 1000)) {
      return res.status(400).json({ error: 'Choose a Pay Small Small contribution of at least ₦1,000.' });
    }
    const expectedUSD = paymentContext.paymentMode === 'saveToBuy'
      ? Math.min(fullTotalUSD, saveContributionNgn / nigeriaCurrency.exchangeRateToUSD)
      : fullTotalUSD;
    const expectedKobo = Math.round(expectedUSD * nigeriaCurrency.exchangeRateToUSD) * 100;
    if (amountKobo !== expectedKobo) return res.status(409).json({ error: 'The checkout total changed or a reward discount is not supported by the verified payment quote. Refresh checkout and try again without rewards.' });
    }
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 100 || amountKobo > 100000000000 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid customer email and payment amount of at least ₦1 are required.' });
    }
    const reference = flutterwaveReference(req.auth!.uid, amountKobo, crypto.randomBytes(16).toString('hex'), paymentContext);
    const response = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tx_ref: reference, amount: amountKobo / 100, currency: 'NGN', redirect_url: 'https://shop.visibyltechnologies.biz/payment-return.html?provider=flutterwave', customer: { email }, customizations: { title: 'VISBUY Secure Checkout' } }),
    });
    const data = await response.json() as any;
    if (!response.ok || !data.status || !data.data?.link) return res.status(502).json({ error: data.message || 'Flutterwave could not initialize this payment.' });
    return res.json({ authorizationUrl: data.data.link, reference });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Flutterwave initialization failed.' });
  }
});

app.post('/api/payments/flutterwave/verify', requireAuth, async (req: AuthedRequest, res: Response) => {
  const secret = process.env.FLW_SECRET_KEY;
  const reference = String(req.body?.reference || '');
  const transactionId = String(req.body?.transactionId || '');
  if (transactionId && !/^\d+$/.test(transactionId)) return res.status(400).json({ success: false, error: 'Invalid Flutterwave transaction ID.' });
  if (!secret) return res.status(503).json({ error: 'Flutterwave secret key is not configured on the server.' });
  try {
    const signed = readFlutterwaveReference(reference);
    if (signed.uid !== req.auth!.uid) return res.status(403).json({ error: 'This payment reference belongs to another account.' });
    // The Android app cannot inspect the external browser's return URL. Verify the
    // signed merchant reference directly with Flutterwave when no transaction ID is supplied.
    const verifyUrl = transactionId
      ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`
      : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`;
    const response = await fetch(verifyUrl, {
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    });
    const result = await response.json() as any;
    if (!response.ok || !result.status || result.data?.status !== 'successful') return res.status(402).json({ success: false, error: result.message || 'Flutterwave has not confirmed this payment.' });
    if (Number(result.data.amount) !== signed.amountKobo / 100 || result.data.currency !== 'NGN' || result.data.tx_ref !== reference) {
      return res.status(409).json({ success: false, error: 'The confirmed payment amount or currency does not match this checkout.' });
    }
    const db = getVerifiedPaymentFirestore();
    const paymentContext = signed.paymentContext || {};
    const paymentDoc = db.collection('paymentVerifications').doc(reference);
    const paymentRecord = {
      uid: req.auth!.uid, email: String(result.data?.customer?.email || req.auth!.email || ''),
      customerName: String(result.data?.customer?.name || ''),
      amountKobo: signed.amountKobo, amountNgn: signed.amountKobo / 100,
      currency: 'NGN', status: 'success', provider: 'flutterwave', reference,
      transactionId: String(result.data?.id || transactionId || ''),
      paidAt: result.data?.created_at || null,
      paymentMode: paymentContext.paymentMode || 'unknown', paymentContext,
      verifiedAt: new Date().toISOString(), source: 'customer-verification'
    };
    try { await paymentDoc.create(paymentRecord); }
    catch (writeError) {
      const existing = await paymentDoc.get();
      const prior = existing.data();
      if (!existing.exists || prior?.uid !== req.auth!.uid || prior?.provider !== 'flutterwave'
        || Number(prior?.amountKobo) !== signed.amountKobo) throw writeError;
    }
    if (paymentContext.paymentMode === 'saveToBuy') {
      await applyVerifiedSaveToBuyPayment(db, signed.uid, paymentContext, reference, signed.amountKobo);
    }
    if (signed.paymentContext?.paymentMode === 'osusu') {
      const groupRef = getVerifiedPaymentFirestore().collection('osusuGroups').doc(String(signed.paymentContext.osusuGroupId));
      await getVerifiedPaymentFirestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(groupRef);
        if (!snapshot.exists) throw new Error('The Osusu group was removed before membership could be confirmed.');
        const group = snapshot.data()!;
        const members = Array.isArray(group.members) ? group.members : [];
        if (members.some((member: any) => member.paymentReference === reference && member.userId === req.auth!.uid)) return;
        const position = Number(signed.paymentContext.osusuPosition);
        const reservedSlots = Number(group.maxMembers) === 8 ? [1] : (Array.isArray(group.reservedSlots) && [2, 3].includes(group.reservedSlots.length) ? group.reservedSlots.map(Number) : [1, 2, 3]);
        const participantCapacity = Number(group.maxMembers) - reservedSlots.length;
        if (group.status !== 'RECRUITING' || ![8, 10].includes(Number(group.maxMembers)) || Number(group.totalPriceUSD) * nigeriaCurrency.exchangeRateToUSD < 50000 || members.length >= participantCapacity || !Number.isInteger(position) || position < 1 || position > Number(group.maxMembers) || reservedSlots.includes(position) || members.some((member: any) => member.userId === req.auth!.uid || Number(member.allocationPosition) === position)) {
          throw new Error('This Osusu position is reserved or no longer available. Contact VISBUY support with your Flutterwave reference.');
        }
        const nextMembers = [...members, { userId: req.auth!.uid, name: req.auth!.email, avatar: '', countryCode: 'NG', allocationPosition: position, paymentStatus: 'PAID', deliveryStatus: 'AWAITING_CYCLE', joinedAt: new Date().toISOString(), paymentReference: reference }];
        transaction.update(groupRef, { members: nextMembers, status: nextMembers.length >= participantCapacity ? 'ACTIVE' : 'RECRUITING', updatedAt: new Date().toISOString() });
      });
    }
    await notifyVerifiedPayment({ uid: signed.uid, email: req.auth!.email, amountNgn: signed.amountKobo / 100, reference, provider: 'flutterwave', paymentMode: signed.paymentContext?.paymentMode || 'unknown', paymentContext: signed.paymentContext || {} });
    return res.json({ success: true, reference, amountNgn: signed.amountKobo / 100, currency: 'NGN', status: 'successful' });
  } catch (error) {
    return res.status(400).json({ success: false, error: error instanceof Error ? error.message : 'Payment verification failed.' });
  }
});


// Private Cloudflare R2 storage for Osusu identity documents. These objects are never served from the public catalog domain.
function getPrivateIdentityR2() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  const bucket = process.env.R2_PRIVATE_BUCKET_NAME || 'visbuy-private-documents';
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) throw new Error('Cloudflare R2 credentials are not configured.');
  return { bucket, client: new S3Client({ region: 'auto', endpoint: process.env.R2_ENDPOINT || 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com', credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } }) };
}
async function ensurePrivateIdentityBucket(client: S3Client, bucket: string) {
  try { await client.send(new HeadBucketCommand({ Bucket: bucket })); }
  catch { try { await client.send(new CreateBucketCommand({ Bucket: bucket })); } catch (error) { if (!String(error).includes('BucketAlreadyOwnedByYou') && !String(error).includes('BucketAlreadyExists')) throw error; } }
}
async function isAuthorizedAdminRequest(req: AuthedRequest): Promise<boolean> {
  if (!req.auth?.idToken) return false;
  if (['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(req.auth.email.toLowerCase())) return true;
  const url = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId + '/databases/(default)/documents/adminUsers/' + encodeURIComponent(req.auth.uid);
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + req.auth.idToken } });
  return response.ok;
}
// Public read endpoint for published Osusu circles. Android WebView uses
// this production API rather than native Firestore realtime transport.
app.get('/api/osusu/groups', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  try {
    const adminDb = getVerifiedPaymentFirestore();
    const snapshot = await adminDb.collection('osusuGroups').where('status', '==', 'RECRUITING').get();
    const groups = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    groups.sort((left: any, right: any) => String(left.commencementDate || '').localeCompare(String(right.commencementDate || '')));
    return res.json({ success: true, count: groups.length, groups });
  } catch (error) {
    console.error('VISBUY public Osusu groups API failed:', error);
    return res.status(503).json({ error: 'Available Osusu circles are temporarily unavailable.' });
  }
});

app.post('/api/osusu/provision', requireAuth, async (req: AuthedRequest, res: Response) => {
  const productIds: string[] = Array.isArray(req.body?.productIds)
    ? Array.from(new Set<string>(req.body.productIds.map((value: unknown) => String(value || '').trim()).filter((value: string) => Boolean(value))))
    : [];
  if (!productIds.length || productIds.length > 80 || productIds.some((id: string) => id.length > 160)) return res.status(400).json({ error: 'Provide between 1 and 80 valid product IDs.' });
  try {
    const adminDb = getVerifiedPaymentFirestore();
    const nigeriaRate = ALL_54_AFRICAN_COUNTRIES.find((entry) => entry.code === 'NG')!.exchangeRateToUSD;
    const productDocs = await adminDb.getAll(...productIds.map((id: string) => adminDb.collection('products').doc(id)));
    let created = 0, eligible = 0;
    for (const productDoc of productDocs) {
      if (!productDoc.exists) continue;
      const product = productDoc.data() || {}, priceUSD = Number(product.basePriceUSD);
      if (!Number.isFinite(priceUSD) || priceUSD * nigeriaRate < 50000) continue;
      eligible++;
      const existing = await adminDb.collection('osusuGroups').where('productId', '==', productDoc.id).get();
      const existingKeys = new Set(existing.docs.map((entry) => String(entry.data().maxMembers) + ':' + String(entry.data().frequency || 'monthly')));
      const productName = String(product.name || product.title || 'VISBUY product');
      const images = Array.isArray(product.images) ? product.images : [];
      const productImage = String(images.find((image: unknown) => typeof image === 'string' && image) || '');
      for (const maxMembers of [8, 10]) for (const frequency of ['weekly', 'biweekly', 'monthly'] as const) {
        if (existingKeys.has(maxMembers + ':' + frequency)) continue;
        const label = frequency === 'biweekly' ? 'Every 2 Weeks' : frequency === 'weekly' ? 'Weekly' : 'Monthly';
        const id = 'auto-' + crypto.createHash('sha256').update(productDoc.id).digest('hex').slice(0, 24) + '-' + maxMembers + '-' + frequency;
        const reservedCount = maxMembers === 8 ? 1 : crypto.randomInt(2, 4);
        const positions = Array.from({ length: maxMembers }, (_, index) => index + 1);
        for (let i = positions.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [positions[i], positions[j]] = [positions[j], positions[i]]; }
        const reservedSlots = positions.slice(0, reservedCount).sort((a, b) => a - b);
        const participantCapacity = maxMembers - reservedSlots.length;
        const firstParticipantPosition = positions.find((position) => !reservedSlots.includes(position)) || 1;
        const group = {
          id, purposeType: 'product', title: productName.slice(0, 28) + ' · ' + maxMembers + ' Members · ' + label,
          productId: productDoc.id, productName, productImage, totalPriceUSD: priceUSD, maxMembers, reservedSlots,
          contributionPerCycleUSD: Number((priceUSD / participantCapacity).toFixed(2)), frequency,
          commencementDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          status: 'RECRUITING', currentCycle: firstParticipantPosition, totalCycles: participantCapacity, members: [],
          disputeOpen: false, countryCode: 'NG', creatorUid: 'visbuy-system', createdAt: new Date().toISOString(), autoProvisioned: true,
        };
        try { await adminDb.collection('osusuGroups').doc(id).create(group); created++; }
        catch (error: any) { if (error?.code !== 6 && error?.code !== 'already-exists') throw error; }
      }
    }
    return res.json({ eligibleProducts: eligible, circlesCreated: created });
  } catch (error) {
    console.error('VISBUY Osusu circle provisioning failed:', error);
    return res.status(503).json({ error: 'Could not prepare Osusu circles right now.' });
  }
});

app.post('/api/osusu/identity/upload', requireAuth, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], limit: '5mb' }), async (req: AuthedRequest, res: Response) => {
  const groupId = String(req.headers['x-osusu-group'] || '').trim();
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (!groupId || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(contentType) || !Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Provide a valid Osusu group and ID card file.' });
  try {
    const { bucket, client } = getPrivateIdentityR2(); await ensurePrivateIdentityBucket(client, bucket);
    const ext = contentType === 'application/pdf' ? 'pdf' : contentType.split('/')[1];
    const key = 'identity/osusu/' + req.auth!.uid + '/' + Date.now() + '-' + crypto.randomUUID() + '.' + ext;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: req.body, ContentType: contentType, CacheControl: 'private, no-store', Metadata: { owneruid: req.auth!.uid, groupid: groupId } }));
    return res.status(201).json({ success: true, key });
  } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : 'Private identity document storage is unavailable.' }); }
});
app.post('/api/payments/bank-transfer/receipt', requireAuth, express.raw({ type: ['image/jpeg', 'image/png', 'application/pdf'], limit: '5mb' }), async (req: AuthedRequest, res: Response) => {
  const orderId = String(req.headers['x-order-id'] || '').trim();
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (!/^ord-[a-zA-Z0-9-]{6,80}$/.test(orderId) || !['image/jpeg', 'image/png', 'application/pdf'].includes(contentType) || !Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Provide a valid order ID and a JPG, PNG or PDF receipt no larger than 5 MB.' });
  }
  try {
    const { bucket, client } = getPrivateIdentityR2();
    await ensurePrivateIdentityBucket(client, bucket);
    const ext = contentType === 'application/pdf' ? 'pdf' : contentType === 'image/jpeg' ? 'jpg' : 'png';
    const key = 'payment-receipts/' + req.auth!.uid + '/' + orderId + '/' + crypto.randomUUID() + '.' + ext;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: req.body, ContentType: contentType, CacheControl: 'private, no-store', Metadata: { owneruid: req.auth!.uid, orderid: orderId } }));
    return res.status(201).json({ success: true, key });
  } catch (error) {
    return res.status(503).json({ error: error instanceof Error ? error.message : 'Private receipt storage is unavailable.' });
  }
});
app.post('/api/payments/bank-transfer/receipt/view', requireAuth, async (req: AuthedRequest, res: Response) => {
  const key = String(req.body?.key || '');
  if (!key.startsWith('payment-receipts/') || key.includes('..')) return res.status(400).json({ error: 'Invalid receipt reference.' });
  try {
    if (!(await isAuthorizedAdminRequest(req))) return res.status(403).json({ error: 'Administrator access is required to view payment receipts.' });
    const { bucket, client } = getPrivateIdentityR2();
    const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseCacheControl: 'private, no-store' }), { expiresIn: 300 });
    return res.json({ url, expiresIn: 300 });
  } catch (error) {
    return res.status(503).json({ error: error instanceof Error ? error.message : 'Could not create a secure receipt viewing link.' });
  }
});

app.post('/api/osusu/identity/view', requireAuth, async (req: AuthedRequest, res: Response) => {
  const key = String(req.body?.key || '');
  if (!key.startsWith('identity/osusu/') || key.includes('..')) return res.status(400).json({ error: 'Invalid identity document reference.' });
  try {
    if (!(await isAuthorizedAdminRequest(req))) return res.status(403).json({ error: 'Administrator access is required to view identity documents.' });
    const { bucket, client } = getPrivateIdentityR2();
    const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseCacheControl: 'private, no-store' }), { expiresIn: 300 });
    return res.json({ url, expiresIn: 300 });
  } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : 'Could not create a secure ID-card viewing link.' }); }
});

// Authenticated Cloudflare R2 uploads: browser receives a short-lived signed PUT URL, never R2 credentials.
app.post('/api/storage/r2/upload', requireAuth, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'], limit: '4mb' }), async (req: AuthedRequest, res: Response) => {
  const superAdminEmails = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'];
  if (!superAdminEmails.includes(req.auth?.email?.toLowerCase() || '')) return res.status(403).json({ error: 'Only a VISBUY super administrator can upload catalog assets.' });
  const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL, R2_ENDPOINT } = process.env;
  if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_PUBLIC_URL) return res.status(503).json({ error: 'Cloudflare R2 is not fully configured in the server environment.' });
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
  if (!allowed.has(contentType) || !Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Upload a valid JPEG, PNG, WebP or AVIF image.' });
  const originalName = String(req.headers['x-file-name'] || 'product-image').split(/[\\/]/).pop() || 'product-image';
  const safeName = originalName.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-100);
  const key = 'catalog/' + Date.now() + '-' + crypto.randomUUID() + '-' + safeName;
  try {
    const client = new S3Client({ region: 'auto', endpoint: R2_ENDPOINT || 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com', credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    await client.send(new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, Body: req.body, ContentType: contentType, Metadata: { uploadedby: req.auth!.uid } }));
    return res.json({ success: true, publicUrl: R2_PUBLIC_URL.replace(/\/+$/, '') + '/' + key, key });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Cloudflare R2 upload failed.' });
  }
});

app.post('/api/storage/r2/sign-upload', requireAuth, async (req: AuthedRequest, res: Response) => {
  const superAdminEmails = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'];
  if (!superAdminEmails.includes(req.auth?.email?.toLowerCase() || '')) return res.status(403).json({ error: 'Only a VISBUY super administrator can upload catalog assets.' });
  const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL, R2_ENDPOINT } = process.env;
  if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_PUBLIC_URL) return res.status(503).json({ error: 'Cloudflare R2 is not fully configured in the server environment.' });
  const filename = String(req.body?.filename || '').split(/[\\/]/).pop() || '';
  const contentType = String(req.body?.contentType || '');
  if (!filename || !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(contentType)) return res.status(400).json({ error: 'Only JPEG, PNG, WebP and AVIF images are accepted.' });
  const key = 'catalog/' + Date.now() + '-' + crypto.randomUUID() + '-' + filename.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-100);
  try {
    const client = new S3Client({ region: 'auto', endpoint: R2_ENDPOINT || 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com', credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    const uploadUrl = await getSignedUrl(client, new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, ContentType: contentType }), { expiresIn: 300 });
    return res.json({ uploadUrl, publicUrl: R2_PUBLIC_URL.replace(/\/+$/, '') + '/' + key, key, expiresIn: 300 });
  } catch (error) { return res.status(502).json({ error: error instanceof Error ? error.message : 'Could not create R2 upload URL.' }); }
});


// Legacy verification route intentionally disabled; payment status must be verified with Paystack.
app.post('/api/payments/verify', (_req: Request, res: Response) => {
  return res.status(410).json({ error: 'This legacy client-trusted endpoint is disabled. Use /api/payments/paystack/verify.' });
});
/*
app.post('/api/payments/verify', (req: Request, res: Response) => {
  const { reference, amountUSD, gateway, countryCode, currencyCode } = req.body;

  if (!reference || !amountUSD) {
    res.status(400).json({ error: 'Missing payment verification parameters' });
    return;
  }

  const txRecord = {
    id: `TX-${Date.now()}`,
    reference,
    amountUSD,
    gateway: gateway || 'Paystack',
    countryCode: countryCode || 'NG',
    currencyCode: currencyCode || 'NGN',
    status: 'VERIFIED',
    verifiedAt: new Date().toISOString(),
    signatureVerified: true,
  };

  paymentTransactions.push(txRecord);

  res.json({
    success: true,
    message: 'Payment verified and confirmed by bank switch',
    transaction: txRecord,
  });
});

*/
// Legacy in-memory order and demo-metrics endpoints are intentionally disabled.
// Orders and administrator analytics are sourced from authenticated Firestore records.
app.all('/api/orders', (_req: Request, res: Response) => {
  return res.status(410).json({ error: 'Legacy order endpoint is disabled. Use authenticated checkout and verified payment flows.' });
});
app.all('/api/admin/metrics', (_req: Request, res: Response) => {
  return res.status(410).json({ error: 'Legacy demo metrics endpoint is disabled. Read live Firestore records in the admin dashboard.' });
});

// Dev server with Vite middleware or static prod files
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VISBUY server running on http://0.0.0.0:${PORT}`);
  });
}

// Vercel serves this Express application through api/[...route].ts.
export default app;
if (!process.env.VERCEL) void startServer();