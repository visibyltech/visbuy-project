import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);
const maxBytes = 8 * 1024 * 1024;
const superAdminEmail = 'talk2visibyl@gmail.com';

function send(res: VercelResponse, status: number, body: Record<string, unknown>) {
  return res.status(status).json(body);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return send(res, 401, { error: 'Sign in is required.' });

    const accountId = process.env.R2_ACCOUNT_ID;
    const bucket = process.env.R2_BUCKET_NAME;
    const endpoint = process.env.R2_ENDPOINT;
    const publicUrl = process.env.R2_PUBLIC_URL;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const firebaseApiKey = process.env.VITE_FIREBASE_API_KEY;

    if (!accountId || !bucket || !endpoint || !publicUrl || !accessKeyId || !secretAccessKey || !firebaseApiKey) {
      return send(res, 500, { error: 'R2 or Firebase server configuration is incomplete.' });
    }

    const identityResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!identityResponse.ok) return send(res, 401, { error: 'Your sign-in session is invalid. Please sign in again.' });

    const identity = await identityResponse.json() as { users?: Array<{ localId: string; email?: string; emailVerified?: boolean }> };
    const user = identity.users?.[0];
    if (!user?.localId) return send(res, 401, { error: 'Unable to verify your account.' });

    let authorized = user.email?.toLowerCase() === superAdminEmail && user.emailVerified === true;
    if (!authorized) {
      const adminResponse = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(process.env.VITE_FIREBASE_PROJECT_ID || 'visbuy-3d76d')}/databases/(default)/documents/adminUsers/${encodeURIComponent(user.localId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (adminResponse.ok) {
        const adminDoc = await adminResponse.json() as { fields?: { active?: { booleanValue?: boolean } } };
        authorized = adminDoc.fields?.active?.booleanValue === true;
      }
    }
    if (!authorized) return send(res, 403, { error: 'Only an active VISBUY administrator can upload product images.' });

    const { fileName, contentType, size } = (req.body || {}) as {
      fileName?: string; contentType?: string; size?: number;
    };
    if (!contentType || !allowedTypes.has(contentType)) {
      return send(res, 400, { error: 'Choose a JPG, PNG, WebP, AVIF or GIF image.' });
    }
    if (!Number.isFinite(size) || Number(size) <= 0 || Number(size) > maxBytes) {
      return send(res, 400, { error: 'Image must be between 1 byte and 8 MB.' });
    }

    const safeName = String(fileName || 'product-image')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .slice(-80);
    const extension = contentType.split('/')[1].replace('jpeg', 'jpg');
    const key = `products/${Date.now()}-${crypto.randomUUID()}-${safeName || `image.${extension}`}`;

    const client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
    });
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: Number(size),
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
    return send(res, 200, {
      uploadUrl,
      publicUrl: `${publicUrl.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`,
      key,
      expiresIn: 300,
    });
  } catch (error) {
    console.error('R2 upload URL error:', error);
    return send(res, 500, { error: 'Unable to prepare image upload. Please try again.' });
  }
}
