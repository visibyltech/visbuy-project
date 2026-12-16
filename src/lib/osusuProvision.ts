import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';

const completed = new Set<string>();
const pending = new Map<string, Promise<void>>();

export async function ensureOsusuCircles(productIds: string[]): Promise<void> {
  const uniqueIds = [...new Set(productIds.filter(Boolean))];
  if (uniqueIds.length === 0) return;
  const user = auth.currentUser || await new Promise<import('firebase/auth').User | null>((resolve) => {
    let unsubscribe = () => {};
    unsubscribe = onAuthStateChanged(auth, (currentUser) => { unsubscribe(); resolve(currentUser); });
  });
  if (!user) return;
  const token = await user.getIdToken();
  for (let offset = 0; offset < uniqueIds.length; offset += 80) {
    const batch = uniqueIds.slice(offset, offset + 80).filter(id => !completed.has(id));
    if (!batch.length) continue;
    const key = batch.slice().sort().join('|');
    let task = pending.get(key);
    if (!task) {
      task = (async () => {
        const response = await fetch('/api/osusu/provision', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ productIds: batch }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not prepare Osusu circles.');
        // Do not permanently cache an empty result: the product document may still be syncing
        // from the storefront import when the customer first opens Osusu.
        if (Number(result.eligibleProducts) > 0) batch.forEach(id => completed.add(id));
      })();
      pending.set(key, task);
    }
    try { await task; } finally { pending.delete(key); }
  }
}
