import { useCallback, useEffect, useState } from 'react';
import { Product } from '../data/products';

type CatalogState = { products: Product[]; loading: boolean; error: string };
let sharedProducts: Product[] = [];
let sharedError = '';
let sharedLoading = true;
let lastSuccessAt = 0;
let consecutiveEmptyResponses = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(state: CatalogState) => void>();

function publish() {
  const state = { products: sharedProducts, loading: sharedLoading, error: sharedError };
  listeners.forEach(listener => listener(state));
}

async function fetchCatalog(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastSuccessAt < 15000) return;
  inFlight = (async () => {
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
      // Keep the last known-good catalogue through brief empty reads while Firestore
      // catches up. Only accept an empty catalogue after three successful reads.
      if (next.length === 0 && sharedProducts.length > 0) {
        consecutiveEmptyResponses += 1;
        if (consecutiveEmptyResponses >= 3) sharedProducts = [];
      } else {
        sharedProducts = next;
        consecutiveEmptyResponses = 0;
      }
      lastSuccessAt = Date.now();
      sharedError = '';
    } catch (cause) {
      // A transient network/auth/API failure must never blank a catalogue already shown.
      sharedError = cause instanceof Error ? cause.message : 'The VISBUY catalogue could not be loaded.';
    } finally {
      sharedLoading = false;
      inFlight = null;
      publish();
    }
  })();
  return inFlight;
}

/** One shared, cached catalogue for the browser storefront, APK and admin inventory. */
export function useLiveCatalog() {
  const [state, setState] = useState<CatalogState>(() => ({
    products: sharedProducts,
    loading: sharedLoading,
    error: sharedError,
  }));

  useEffect(() => {
    const listener = (next: CatalogState) => setState(next);
    listeners.add(listener);
    listener({ products: sharedProducts, loading: sharedLoading, error: sharedError });
    void fetchCatalog();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchCatalog(true);
    }, 30000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void fetchCatalog(true);
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      listeners.delete(listener);
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  const refresh = useCallback(() => fetchCatalog(true), []);
  return { ...state, refresh };
}
