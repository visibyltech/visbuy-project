import { useCallback, useEffect, useState } from 'react';
import { Product } from '../data/products';

type CatalogState = { products: Product[]; loading: boolean; error: string };
let sharedProducts: Product[] = [];
let sharedError = '';
let sharedLoading = true;
let lastSuccessAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(state: CatalogState) => void>();
const CATALOG_FRESH_MS = 600_000;
const BROWSER_CACHE_KEY = 'visbuy-catalog-cache-v1';
const BROWSER_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function readBrowserCache(): Product[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = localStorage.getItem(BROWSER_CACHE_KEY);
    if (!raw) return [];
    const cached = JSON.parse(raw) as { savedAt?: number; products?: Product[] };
    if (!Array.isArray(cached.products) || !cached.savedAt || Date.now() - cached.savedAt > BROWSER_CACHE_MAX_AGE_MS) return [];
    return cached.products;
  } catch { return []; }
}

function writeBrowserCache(products: Product[]) {
  try {
    if (typeof window !== 'undefined') localStorage.setItem(BROWSER_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), products }));
  } catch { /* Browser storage can be full or disabled; the live catalogue still works. */ }
}

function publish() {
  const state = { products: sharedProducts, loading: sharedLoading, error: sharedError };
  listeners.forEach(listener => listener(state));
}

async function fetchCatalog(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastSuccessAt < CATALOG_FRESH_MS) return;
  inFlight = (async () => {
    try {
      const response = await fetch('/api/products', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The VISBUY catalogue could not be loaded.');
      if (!Array.isArray(payload.products)) throw new Error('The VISBUY catalogue response was invalid.');
      sharedProducts = (payload.products as Product[]).map((product: any) => {
        const safe = { ...product };
        for (const key of ['sourceUrl', 'sourcePriceNgn', 'markupNgn', 'sellingPriceNgn', 'importedAt']) delete safe[key];
        safe.specifications = Object.fromEntries(Object.entries(safe.specifications || {}).filter(([key, value]) =>
          !/^(source|sourceurl|importedat|originalprice|markup|sellingprice|sourceavailability|stockcountisplaceholder|repricedat|pricingversion)/i.test(key)
          && !(typeof value === 'string' && (/^https?:\\/\\//i.test(value) || /jumia/i.test(value)))
        )) as Record<string, string>;
        return safe as Product;
      });
      lastSuccessAt = Date.now();
      sharedError = '';
      writeBrowserCache(sharedProducts);
    } catch (cause) {
      // Keep the last known-good products visible during temporary network or quota failures.
      if (!sharedProducts.length) sharedProducts = readBrowserCache();
      sharedError = cause instanceof Error ? cause.message : 'The VISBUY catalogue could not be loaded.';
    } finally {
      sharedLoading = false;
      inFlight = null;
      publish();
    }
  })();
  return inFlight;
}

/** One shared catalogue for storefront, categories, Osusu product lookup and admin inventory. */
export function useLiveCatalog() {
  const [state, setState] = useState<CatalogState>(() => ({
    products: sharedProducts.length ? sharedProducts : readBrowserCache(),
    loading: sharedLoading,
    error: sharedError,
  }));

  useEffect(() => {
    const listener = (next: CatalogState) => setState(next);
    listeners.add(listener);
    listener({ products: sharedProducts, loading: sharedLoading, error: sharedError });
    void fetchCatalog();

    // Refresh only after the cache becomes stale; never poll every 30 seconds.
    const refreshWhenStale = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSuccessAt >= CATALOG_FRESH_MS) {
        void fetchCatalog();
      }
    };
    window.addEventListener('focus', refreshWhenStale);
    document.addEventListener('visibilitychange', refreshWhenStale);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('focus', refreshWhenStale);
      document.removeEventListener('visibilitychange', refreshWhenStale);
    };
  }, []);

  const refresh = useCallback(() => fetchCatalog(true), []);
  return { ...state, refresh };
}
