import { useCallback, useEffect, useState } from 'react';
import { Product } from '../data/products';

/**
 * One catalogue source for the browser storefront, Android APK and admin inventory.
 * The server reads Firestore with the same Firebase Admin project used by payment
 * validation, so a client-side Firestore snapshot cannot silently replace a valid
 * catalogue with an empty/unauthorized snapshot on Android.
 */
export function useLiveCatalog() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/products', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The VISBUY catalogue could not be loaded.');
      if (!Array.isArray(payload.products)) throw new Error('The VISBUY catalogue response was invalid.');

      const next = payload.products as Product[];
      setProducts((current) => {
        // Do not let a transient empty response wipe products already displayed.
        if (next.length === 0 && current.length > 0) return current;
        return next;
      });
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The VISBUY catalogue could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refresh]);

  return { products, loading, error, refresh };
}
