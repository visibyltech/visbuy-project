import { auth } from '../firebase';

export async function uploadProductImageToR2(file: File): Promise<{ url: string; key: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in before uploading product images.');

  const idToken = await user.getIdToken();
  const prepareResponse = await fetch('/api/r2-upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    }),
  });

  const prepared = await prepareResponse.json();
  if (!prepareResponse.ok) throw new Error(prepared.error || 'Could not prepare image upload.');

  const uploadResponse = await fetch(prepared.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!uploadResponse.ok) throw new Error('Cloudflare could not store the image. Please try again.');

  return { url: prepared.publicUrl, key: prepared.key };
}
