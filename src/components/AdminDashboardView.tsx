import React, { useEffect, useState } from 'react';

let jumiaImportRunnerActive = false;
import { onAuthStateChanged } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, runTransaction, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useVisbuy } from '../context/VisbuyContext';
import { Product } from '../data/products';
import { useLiveCatalog } from '../lib/liveCatalog';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import {
  Shield,
  TrendingUp,
  Package,
  Users2,
  DollarSign,
  Globe,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Truck,
  Plus,
  Edit,
  Eye,
  Check,
  X,
  Sparkles,
  Search,
} from 'lucide-react';

async function readAdminApiJson(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    const body = await response.text();
    throw new Error(`Admin API returned HTTP ${response.status} instead of JSON. ${body.slice(0, 160).replace(/<[^>]*>/g, ' ').trim() || 'Check the deployment and API route.'}`);
  }
  try { return await response.json(); }
  catch { throw new Error('The admin API returned invalid JSON. Please refresh and try again; if it continues, check the server response.'); }
}

export const AdminDashboardView: React.FC = () => {
  const {
    formatPrice,
    orders,
    updateOrderStatus,
    osusuGroups,
    rentSavingsTargets,
    saveToBuyPlans,
    currentCountry,
    addNotification,
  } = useVisbuy();

  const [adminAccess, setAdminAccess] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [adminEmail, setAdminEmail] = useState('');
  useEffect(() => {
    let unsubscribeRole: (() => void) | undefined;
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubscribeRole) unsubscribeRole();
      if (!user) { setAdminAccess('denied'); return; }
      if (['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com', 'telvintiveh91@gmail.com'].includes(user.email?.toLowerCase() || '')) { setAdminAccess('granted'); }
      setAdminEmail(user.email || '');
      if (['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com', 'telvintiveh91@gmail.com'].includes(user.email?.toLowerCase() || '')) {
        try { await setDoc(doc(db, 'adminUsers', user.uid), { uid: user.uid, email: user.email, role: 'super_admin', updatedAt: new Date().toISOString() }, { merge: true }); } catch (error) { console.error('Super admin bootstrap failed:', error); }
      }
      const isVerifiedOwner = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com', 'telvintiveh91@gmail.com'].includes(user.email?.toLowerCase() || '');
      unsubscribeRole = onSnapshot(doc(db, 'adminUsers', user.uid), (snapshot) => setAdminAccess(snapshot.exists() || isVerifiedOwner ? 'granted' : 'denied'), () => setAdminAccess(isVerifiedOwner ? 'granted' : 'denied'));
    });
    return () => { unsubscribeAuth(); if (unsubscribeRole) unsubscribeRole(); };
  }, []);
  const isSuperAdmin = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com', 'telvintiveh91@gmail.com'].includes(auth.currentUser?.email?.toLowerCase() || '');
  const [activeTab, setActiveTab] = useState<'analytics' | 'products' | 'orders' | 'osusu' | 'saveToBuy' | 'applications' | 'team' | 'countries' | 'logs' | 'payments'>('analytics');
  const [osusuApplications, setOsusuApplications] = useState<Array<Record<string, any>>>([]);
  const [paymentRecords, setPaymentRecords] = useState<Array<Record<string, any>>>([]);
  const [paymentRecordsError, setPaymentRecordsError] = useState('');
  const [adminSavePlans, setAdminSavePlans] = useState<Array<Record<string, any>>>([]);
  const [adminSavePlansLoading, setAdminSavePlansLoading] = useState(false);
  const [adminSavePlansError, setAdminSavePlansError] = useState('');
  const [reconcileReference, setReconcileReference] = useState('vb_eyJ1aWQiOiJXMXQxdFRQTzlPYkxBek5WeEVVSHFhVGdMUnAyIiwiYW1vdW50S29ibyI6MTAwMDAwLCJub25jZSI6ImVjYmNjYWMyYzdmMjgyZjQ5MDIwZmUzYjhhNDUxYWMyIn0_b8974579f2c4166974345474608b510eeddb334159ad946bc85e2083205dd494');
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileMessage, setReconcileMessage] = useState('');
  const [teamAdmins, setTeamAdmins] = useState<Array<Record<string, any>>>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'finance' | 'logistics'>('admin');
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  const reconcilePaystackPayment = async () => {
    const reference = reconcileReference.trim();
    if (!reference) return;
    const user = auth.currentUser;
    if (!user) { setReconcileMessage('Sign in with an administrator account first.'); return; }
    setReconcileBusy(true); setReconcileMessage('');
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/admin/payments/reconcile-paystack', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ reference })
      });
      const result = await readAdminApiJson(response);
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not verify this Paystack transaction.');
      const ledgerResponse = await fetch('/api/admin/payment-records', { headers: { Authorization: 'Bearer ' + token } });
      const ledger = await readAdminApiJson(ledgerResponse);
      if (!ledgerResponse.ok) throw new Error(ledger.error || 'Payment was reconciled, but the admin ledger could not refresh.');
      setPaymentRecords(Array.isArray(ledger.payments) ? ledger.payments : []);
      await refreshAdminSavePlans();
      setReconcileMessage('Verified with Paystack: ₦' + Number(result.amountNgn).toLocaleString('en-NG') + ' · ' + (result.paymentMode || 'payment') + '. Customer savings and admin ledger have been synchronized.');
    } catch (error) { setReconcileMessage(error instanceof Error ? error.message : 'Payment reconciliation failed.'); }
    finally { setReconcileBusy(false); }
  };

  const refreshAdminSavePlans = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setAdminSavePlansLoading(true); setAdminSavePlansError('');
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/admin/save-to-buy-plans', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, cache: 'no-store' });
      const result = await readAdminApiJson(response);
      if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : result.error?.message || JSON.stringify(result.error || 'Could not load Pay Small Small plans.'));
      setAdminSavePlans(Array.isArray(result.plans) ? result.plans : []);
    } catch (error) {
      setAdminSavePlansError(error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error));
    } finally { setAdminSavePlansLoading(false); }
  };

  useEffect(() => {
    if (adminAccess !== 'granted') return;
    let cancelled = false;
    const loadDashboardPayments = async () => {
      // Reconcile first; only then load plans and ledger so the first render
      // cannot race ahead of the verified savings write.
      await reconcilePaystackPayment();
      if (cancelled) return;
      await refreshAdminSavePlans();
      const user = auth.currentUser;
      if (!user || cancelled) return;
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/admin/payment-records', {
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          cache: 'no-store'
        });
        const result = await readAdminApiJson(response);
        if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : result.error?.message || 'Could not load verified payment records.');
        if (!cancelled) {
          setPaymentRecords(Array.isArray(result.payments) ? result.payments : []);
          setPaymentRecordsError('');
        }
      } catch (error) {
        if (!cancelled) setPaymentRecordsError(error instanceof Error ? error.message : 'Payment ledger is temporarily unavailable.');
      }
    };
    void loadDashboardPayments();
    return () => { cancelled = true; };
  }, [adminAccess]);

  useEffect(() => {
    if (adminAccess !== 'granted') return;
    return onSnapshot(collection(db, 'osusuApplications'), snap => setOsusuApplications(snap.docs.map(entry => ({ ...entry.data(), id: entry.id }))), error => console.error('Osusu application sync failed:', error));
  }, [adminAccess]);
  useEffect(() => {
    if (adminAccess !== 'granted') return;
    let active = true;
    const loadPayments = async () => {
      const user = auth.currentUser;
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/admin/payment-records', { headers: { Authorization: 'Bearer ' + token } });
        const result = await readAdminApiJson(response);
        if (!response.ok) throw new Error(result.error || 'Could not load payment ledger.');
        if (active) {
          setPaymentRecords(Array.isArray(result.payments) ? result.payments : []);
          setPaymentRecordsError('');
        }
      } catch (error) { if (active) setPaymentRecordsError(error instanceof Error ? error.message : 'Payment ledger unavailable.'); }
    };
    void loadPayments();
    return () => { active = false; };
  }, [adminAccess]);

  useEffect(() => { if (!isSuperAdmin) return; return onSnapshot(collection(db, 'adminUsers'), snap => setTeamAdmins(snap.docs.map(entry => ({ ...entry.data(), id: entry.id }))), error => console.error('Admin team sync failed:', error)); }, [isSuperAdmin]);
  const grantAdminAccess = async () => {
    const email = newAdminEmail.trim().toLowerCase(); if (!email) return;
    setAdminActionBusy(true);
    try {
      const matches = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
      if (matches.empty) throw new Error('This person must first create a VISBUY account and sign in once. Then you can grant access using their registered email.');
      const member = matches.docs[0];
      await setDoc(doc(db, 'adminUsers', member.id), { uid: member.id, email, role: newAdminRole, updatedAt: new Date().toISOString(), grantedBy: auth.currentUser?.uid || '' }, { merge: true });
      setNewAdminEmail(''); window.alert(`Administrator access granted to ${email}.`);
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not grant administrator access.'); }
    finally { setAdminActionBusy(false); }
  };
  const viewOsusuIdCard = async (application: Record<string, any>) => {
    const user = auth.currentUser; if (!user) return;
    try { const token = await user.getIdToken(); const response = await fetch('/api/osusu/identity/view', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ key: application.idCardKey }) }); const result = await response.json(); if (!response.ok || !result.url) throw new Error(result.error || 'Could not open the ID card.'); window.open(result.url, '_blank', 'noopener,noreferrer'); }
    catch (error) { window.alert(error instanceof Error ? error.message : 'Could not open ID card.'); }
  };
  const updateOsusuApplicationStatus = async (application: Record<string, any>, status: 'APPROVED' | 'REJECTED') => { try { await updateDoc(doc(db, 'osusuApplications', application.id), { status, reviewedAt: new Date().toISOString(), reviewedBy: auth.currentUser?.uid || '' }); } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not update application.'); } };


  // Product management state
  const [deliveryFeeNgn, setDeliveryFeeNgn] = useState(9000);
  const [deliveryFeeSaving, setDeliveryFeeSaving] = useState(false);
  useEffect(() => onSnapshot(doc(db, 'platformSettings', 'delivery'), (snapshot) => {
    setDeliveryFeeNgn(Math.max(0, Number(snapshot.data()?.nigeriaDeliveryFeeNgn ?? 9000)));
  }, (error) => console.error('VISBUY delivery settings sync failed:', error)), []);
  const saveDeliveryFee = async () => {
    if (!isSuperAdmin) return;
    if (!Number.isFinite(deliveryFeeNgn) || deliveryFeeNgn < 0) { window.alert('Enter a valid delivery price.'); return; }
    setDeliveryFeeSaving(true);
    try {
      await setDoc(doc(db, 'platformSettings', 'delivery'), { nigeriaDeliveryFeeNgn: Math.round(deliveryFeeNgn), updatedAt: new Date().toISOString(), updatedBy: auth.currentUser?.uid || '' }, { merge: true });
      window.alert('VISBUY delivery price updated. Checkout and Paystack validation will use this amount.');
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not save delivery price.'); }
    finally { setDeliveryFeeSaving(false); }
  };
  const [productList, setProductList] = useState<Product[]>([]);
  const { products: liveProductList, loading: liveCatalogLoading, error: liveCatalogError, refresh: refreshLiveCatalog } = useLiveCatalog();
  useEffect(() => {
    // Sync an authoritative empty result too, but do not clear the last good list on a transient error.
    if (liveProductList.length > 0 || (!liveCatalogLoading && !liveCatalogError)) setProductList(liveProductList);
  }, [liveProductList, liveCatalogLoading, liveCatalogError]);

  // Admin-only inventory read: the public catalogue intentionally strips supplier cost
  // metadata, so fetch full product documents after admin authentication for accurate
  // cost, selling-price and margin reporting.
  useEffect(() => {
    if (adminAccess !== 'granted') return;
    let cancelled = false;
    getDocs(collection(db, 'products')).then((snapshot) => {
      if (cancelled) return;
      setProductList(snapshot.docs.map((productDoc) => ({ ...productDoc.data(), id: productDoc.id } as Product)));
    }).catch((error) => {
      console.error('VISBUY admin inventory cost data could not be loaded:', error);
    });
    return () => { cancelled = true; };
  }, [adminAccess]);

  // Provision one 8-position and one 10-position public Osusu circle for every eligible live product.
  // Deterministic IDs make this safe to rerun without creating duplicate circles.
  useEffect(() => {
    if (adminAccess !== 'granted' || !auth.currentUser || liveCatalogLoading || liveCatalogError || productList.length === 0) return;
    let cancelled = false;
    const provisionProductCircles = async () => {
      const ngnPerUsd = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;
      const eligibleProducts = productList.filter((product) => Number(product.basePriceUSD) * ngnPerUsd >= 50000 && Number(product.stockCount ?? 0) > 0);
      for (const product of eligibleProducts) {
        if (cancelled) return;
        const safeId = product.id.replace(/[^a-zA-Z0-9_-]/g, '-');
        for (const size of [8, 10]) {
          if (cancelled) return;
          const groupId = `product-${safeId}-osusu-${size}`;
          const groupRef = doc(db, 'osusuGroups', groupId);
          const totalPriceUSD = Number(product.basePriceUSD);
          const now = new Date();
          await runTransaction(db, async (transaction) => {
            const existing = await transaction.get(groupRef);
            if (existing.exists()) return;
            transaction.set(groupRef, {
              id: groupId, purposeType: 'product', targetDescription: product.name,
              title: `${product.name.slice(0, 32)} · ${size}-Person Circle`,
              productId: product.id, productName: product.name, productImage: product.images?.[0] || '',
              totalPriceUSD, maxMembers: size, reservedSlots: [1, 2, 3],
              contributionPerCycleUSD: Number((totalPriceUSD / (size - 3)).toFixed(2)),
              frequency: 'monthly', commencementDate: new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10),
              status: 'RECRUITING', currentCycle: 4, totalCycles: size - 3, countryCode: 'NG',
              disputeOpen: false, members: [], creatorUid: auth.currentUser!.uid, createdAt: now.toISOString(),
            });
          });
        }
      }
    };
    void provisionProductCircles().catch((error) => console.error('VISBUY product Osusu circle provisioning failed:', error));
    return () => { cancelled = true; };
  }, [adminAccess, productList, liveCatalogLoading, liveCatalogError]);
  const [isImportingJumia, setIsImportingJumia] = useState(false);
  const [isRepricingProducts, setIsRepricingProducts] = useState(false);
  const [jumiaImportProgress, setJumiaImportProgress] = useState({ imported: 0, skipped: 0, failed: 0 });
  const [isCleaningDemoProducts, setIsCleaningDemoProducts] = useState(false);

  const repriceExistingJumiaProducts = async () => {
    const user = auth.currentUser;
    if (!isSuperAdmin || !user) { window.alert('Sign in as the VISBUY super administrator to reprice imported products.'); return; }
    if (!window.confirm('Recalculate the selling prices of all existing Jumia-imported products using the latest VISBUY markup schedule? Non-Jumia products will not be changed.')) return;
    setIsRepricingProducts(true);
    try {
      const token = await user.getIdToken();
      const previewResponse = await fetch('/api/admin/reprice-existing-jumia', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ dryRun: true }) });
      const preview = await previewResponse.json();
      if (!previewResponse.ok) throw new Error(preview.error || 'Could not preview existing product prices.');
      if (!preview.matched) { window.alert('No existing Jumia-imported products with a saved original price were found. Nothing was changed.'); return; }
      const sample = (preview.examples || []).slice(0, 5).map((item: any) => item.name + ': ₦' + Number(item.originalPriceNgn).toLocaleString('en-NG') + ' + ₦' + Number(item.markupNgn).toLocaleString('en-NG') + ' = ₦' + Number(item.newSellingPriceNgn).toLocaleString('en-NG')).join('\n');
      if (!window.confirm('Found ' + preview.matched + ' existing Jumia products.\n\nSample new prices:\n' + sample + '\n\nProceed to update all ' + preview.matched + ' products now?')) return;
      const updateResponse = await fetch('/api/admin/reprice-existing-jumia', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ dryRun: false }) });
      const result = await updateResponse.json();
      if (!updateResponse.ok) throw new Error(result.error || 'Existing product repricing failed.');
      window.alert('Successfully updated ' + result.updated + ' existing Jumia products. Non-Jumia products were skipped.');
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not reprice existing Jumia products.'); }
    finally { setIsRepricingProducts(false); }
  };
  const importJumiaProduct = async (resume = false) => {
    if (jumiaImportRunnerActive) { setIsImportingJumia(true); return; }
    const user = auth.currentUser;
    if (!user) { window.alert('Please sign in as a VISBUY super administrator.'); return; }
    const storageKey = 'visbuy-jumia-import-v7';
    let saved: any = null;
    try { saved = JSON.parse(window.localStorage.getItem(storageKey) || 'null'); } catch { saved = null; }
    const canResume = saved && ['running', 'paused'].includes(saved.status);
    if (!resume && !canResume && !window.confirm('Start importing up to 1,000 assorted Jumia Nigeria products, prioritising phones, laptops, kitchen and household appliances? Existing products are preserved and skipped before their images are downloaded again.')) return;
    jumiaImportRunnerActive = true;
    setIsImportingJumia(true);
    let imported = Number(canResume ? saved.imported : 0) || 0;
    let skipped = Number(canResume ? saved.skipped : 0) || 0;
    let failed = Number(canResume ? saved.failed : 0) || 0;
    let processed = Number(canResume ? saved.processed : 0) || 0;
    let categoryIndex = Number(canResume ? saved.categoryIndex : 0) || 0;
    let page = Number(canResume ? saved.page : 1) || 1;
    const seen = new Set<string>(Array.isArray(saved?.seenUrls) ? saved.seenUrls : []);
    let urlOffset = 0; // Resume from the first URL not already recorded in the persistent seen set.
    let consecutiveEmpty = 0;
    const checkpoint = (status: string) => {
      const value = { version: 3, status, imported, skipped, failed, processed, categoryIndex, page, urlOffset, seenUrls: Array.from(seen), updatedAt: new Date().toISOString() };
      try { window.localStorage.setItem(storageKey, JSON.stringify(value)); } catch (error) { console.warn('Could not persist Jumia import checkpoint:', error); }
      setJumiaImportProgress({ imported, skipped, failed });
    };
    checkpoint('running');
    try {
      const token = await user.getIdToken();
      let catalogueDone = false;
      while (processed < 1000 && !catalogueDone && consecutiveEmpty < 24) {
        const discovery = await fetch('/api/admin/discover-jumia-bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ categoryIndex, page, limit: 25 })
        });
        const discoveryContentType = discovery.headers.get('content-type') || '';
        if (!discoveryContentType.toLowerCase().includes('application/json')) {
          const responseText = await discovery.text();
          throw new Error(`Jumia discovery API returned HTTP ${discovery.status} instead of JSON. ${responseText.slice(0, 120).replace(/<[^>]*>/g, ' ').trim() || 'Check Vercel API routing.'}`);
        }
        const found = await discovery.json();
        if (!discovery.ok) throw new Error(found.error || 'Jumia public category page could not be read.');
        const urls: string[] = Array.isArray(found.urls) ? Array.from(new Set(found.urls.filter((url: string) => typeof url === 'string' && !seen.has(url)))) : [];
        if (!urls.length) {
          consecutiveEmpty++;
          const nextCategoryIndex = Number(found.nextCategoryIndex ?? categoryIndex);
          page = Number(found.nextPage ?? page + 1);
          categoryIndex = nextCategoryIndex;
          urlOffset = 0;
          checkpoint('running');
          if (found.done) catalogueDone = true;
          continue;
        }
        consecutiveEmpty = 0;
        // Import five unique product pages concurrently. This removes the old fixed
        // 2.5-second wait after every single product while keeping supplier page
        // requests well below the crawler's stated rate ceiling.
        for (let batchStart = urlOffset; batchStart < urls.length && processed < 1000; batchStart += 5) {
          const batch = urls.slice(batchStart, Math.min(batchStart + 5, urls.length, batchStart + (1000 - processed)));
          const outcomes = await Promise.all(batch.map(async (url) => {
            try {
              const response = await fetch('/api/admin/import-jumia', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ url })
              });
              const importContentType = response.headers.get('content-type') || '';
              if (!importContentType.toLowerCase().includes('application/json')) {
                const responseText = await response.text();
                throw new Error(`Jumia import API returned HTTP ${response.status} instead of JSON. ${responseText.slice(0, 120).replace(/<[^>]*>/g, ' ').trim()}`);
              }
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || 'Product import failed.');
              if (result.existing) return { kind: 'existing' as const };
              if (!result.product) throw new Error(result.error || 'Product import returned no product.');
              const product = result.product as Product;
              await setDoc(doc(db, 'products', product.id), { ...product, specifications: product.specifications || {}, published: true }, { merge: false });
              setProductList(previous => [product, ...previous.filter(item => item.id !== product.id)]);
              return { kind: 'imported' as const };
            } catch (error) {
              console.warn('VISBUY public Jumia catalogue import skipped:', url, error);
              return { kind: 'failed' as const };
            }
          }));
          batch.forEach((url) => seen.add(url));
          imported += outcomes.filter(item => item.kind === 'imported').length;
          skipped += outcomes.filter(item => item.kind === 'existing').length;
          failed += outcomes.filter(item => item.kind === 'failed').length;
          processed += batch.length;
          urlOffset = batchStart + batch.length;
          checkpoint('running');
        }
        if (urlOffset >= urls.length) {
          page = Number(found.nextPage || page + 1);
          categoryIndex = Number(found.nextCategoryIndex ?? categoryIndex);
          urlOffset = 0;
          checkpoint('running');
          if (found.done) catalogueDone = true;
        }
      }
      checkpoint('complete');
      window.alert(`Jumia import finished. Checked: ${processed}/1000. Imported: ${imported}. Already present: ${skipped}. Unavailable/failed: ${failed}. You can leave this page; progress is saved and the import resumes if the browser is interrupted.`);
    } catch (error) {
      checkpoint('paused');
      window.alert(`Jumia import paused after checking ${processed} products. Imported: ${imported}; existing: ${skipped}; failed: ${failed}. Your checkpoint has been saved; tap Resume import to continue from this position. ${error instanceof Error ? error.message : 'The import was interrupted.'}`);
    } finally {
      jumiaImportRunnerActive = false;
      setJumiaImportProgress({ imported, skipped, failed });
      setIsImportingJumia(false);
    }
  };

  useEffect(() => {
    const storageKey = 'visbuy-jumia-import-v7';
    const syncCheckpoint = () => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
        if (!saved) return;
        setJumiaImportProgress({ imported: Number(saved.imported) || 0, skipped: Number(saved.skipped) || 0, failed: Number(saved.failed) || 0 });
        if (saved.status === 'running') {
          setIsImportingJumia(true);
          if (!jumiaImportRunnerActive) void importJumiaProduct(true);
        } else if (saved.status === 'paused' || saved.status === 'complete') {
          setIsImportingJumia(false);
        }
      } catch {}
    };
    syncCheckpoint();
    const timer = window.setInterval(syncCheckpoint, 1500);
    const onVisible = () => { if (document.visibilityState === 'visible') syncCheckpoint(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [adminAccess]);

  const removeSeededDemoProducts = async () => {
    const demoIds = new Set([
      'prod-iphone-16-pro', 'prod-samsung-s25-ultra', 'prod-macbook-pro-m4',
      'prod-lg-inverter-refrigerator', 'prod-hisense-65-qled', 'prod-sony-wh1000xm5',
      'prod-nordic-office-chair', 'prod-african-luxury-agbada',
      'prod-shea-baobab-luxury-skincare', 'prod-starlink-standard-kit',
      'prod-maxi-standing-cooker', 'prod-pampers-baby-pack',
    ]);
    const seeded = productList.filter((product) => demoIds.has(product.id));
    if (!seeded.length) { window.alert('No bundled demo products remain in the live catalogue.'); return; }
    if (!window.confirm('Permanently remove ' + seeded.length + ' bundled demo products from the VISBUY catalogue? This will not remove products you imported from Jumia.')) return;
    setIsCleaningDemoProducts(true);
    try {
      await Promise.all(seeded.map((product) => deleteDoc(doc(db, 'products', product.id))));
      setProductList((current) => current.filter((product) => !demoIds.has(product.id)));
      window.alert(seeded.length + ' bundled demo products removed. The catalogue now shows only real products.');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not remove the bundled demo products.');
    } finally {
      setIsCleaningDemoProducts(false);
    }
  };

  const [productSearch, setProductSearch] = useState('');
  const [productSort, setProductSort] = useState<'newest' | 'name' | 'price-low' | 'price-high'>('newest');
  const filteredProducts = productList
    .filter((product) => [product.name, product.brand, product.category].join(' ').toLowerCase().includes(productSearch.trim().toLowerCase()))
    .sort((a, b) => productSort === 'name' ? a.name.localeCompare(b.name) : productSort === 'price-low' ? a.basePriceUSD - b.basePriceUSD : productSort === 'price-high' ? b.basePriceUSD - a.basePriceUSD : 0);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const handleProductImageUpload = async (product: Product, file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) { window.alert('Choose a JPEG, PNG, WebP or AVIF image.'); return; }
    if (file.size > 4 * 1024 * 1024) { window.alert('Image must be 4 MB or smaller.'); return; }
    const user = auth.currentUser;
    if (!user) { window.alert('Please sign in as an administrator.'); return; }
    setUploadingProductId(product.id);
    try {
      const token = await user.getIdToken();
      const uploaded = await fetch('/api/storage/r2/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      const upload = await uploaded.json();
      if (!uploaded.ok || !upload.publicUrl) throw new Error(upload.error || 'Cloudflare R2 rejected the image upload.');
      const updated = { ...product, images: [upload.publicUrl, ...product.images.filter((url) => url !== upload.publicUrl)] };
      await setDoc(doc(db, 'products', product.id), updated, { merge: true });
      setProductList((previous) => previous.map((entry) => entry.id === product.id ? updated : entry));
      addNotification('Product image updated', `${product.name} image saved to Cloudflare R2.`, 'order');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Image upload failed.');
    } finally { setUploadingProductId(null); }
  };


  // System audit logs
  const [auditLogs] = useState<Array<{ id: string; time: string; user: string; action: string; status: string }>>([]);

  // Order status advance handler
  const handleAdvanceStatus = (orderId: string, currentStatus: string) => {
    let nextStatus: any = 'DELIVERED';
    if (currentStatus === 'ORDER_CONFIRMED') nextStatus = 'PROCESSING';
    else if (currentStatus === 'PROCESSING') nextStatus = 'DISPATCHED';
    else if (currentStatus === 'DISPATCHED') nextStatus = 'IN_TRANSIT';
    else if (currentStatus === 'IN_TRANSIT') nextStatus = 'OUT_FOR_DELIVERY';
    else if (currentStatus === 'OUT_FOR_DELIVERY') nextStatus = 'DELIVERED';

    updateOrderStatus(orderId, nextStatus);
    addNotification('Order Status Updated', `Order ${orderId} transitioned to ${nextStatus}`, 'order');
  };

  if (adminAccess === 'checking') return <div className="max-w-xl mx-auto p-10 text-center text-slate-600">Checking administrator access…</div>;
  if (adminAccess !== 'granted') return <div className="max-w-xl mx-auto p-10 text-center space-y-3"><Shield className="w-10 h-10 mx-auto text-red-500"/><h2 className="text-xl font-bold">Administrator access required</h2><p className="text-sm text-slate-600">Sign in with an account that has been granted VISBUY administrator access.</p></div>;

  const totalGMV_USD = orders.reduce((sum, order) => sum + (String(order.paymentStatus).toUpperCase() === 'PAID' ? Number(order.totalUSD || 0) : 0), 0);
  const ngnPerUsd = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;
  // Use the verified payment ledger as the source of truth for money collected.
  // Plan documents are a separate operational record and may lag a successful payment.
  const saveToBuyPayments = paymentRecords.filter((payment) => String(payment.status || '').toLowerCase() === 'success' && (payment.paymentMode === 'saveToBuy' || payment.paymentContext?.paymentMode === 'saveToBuy'));
  const totalPaySmallSmallUSD = saveToBuyPayments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amountNgn ?? Number(payment.amountKobo || 0) / 100)) / ngnPerUsd, 0);
  const totalPlanDepositsUSD = adminSavePlans.reduce((sum, plan) => sum + Math.max(0, Number(plan.totalDepositedUSD || 0)), 0);
  const paidOrdersCount = orders.filter((order) => String(order.paymentStatus).toUpperCase() === 'PAID').length;
  const pendingOrdersCount = orders.filter((order) => !['PAID','CANCELLED'].includes(String(order.paymentStatus).toUpperCase())).length;
  const getProductCostNgn = (product: Product) => {
    const specs = product.specifications || {};
    const direct = Number((product as any).sourcePriceNgn || (product as any).costPriceNgn || specs.OriginalPriceNGN || specs.CostPriceNGN || 0);
    return Number.isFinite(direct) && direct > 0 ? direct : 0;
  };
  const inventorySellingValueUSD = productList.reduce((sum, product) => sum + Math.max(0, Number(product.basePriceUSD || 0)) * Math.max(0, Number(product.stockCount || 0)), 0);
  const costTrackedProducts = productList.filter((product) => getProductCostNgn(product) > 0).length;
  const inventoryKnownCostUSD = productList.reduce((sum, product) => sum + (getProductCostNgn(product) / ngnPerUsd) * Math.max(0, Number(product.stockCount || 0)), 0);
  const inventoryKnownSellingUSD = productList.reduce((sum, product) => sum + (getProductCostNgn(product) > 0 ? Math.max(0, Number(product.basePriceUSD || 0)) * Math.max(0, Number(product.stockCount || 0)) : 0), 0);
  const inventoryKnownGrossProfitUSD = inventoryKnownSellingUSD - inventoryKnownCostUSD;
  const paymentModeCount = (mode: string) => orders.filter((order) => order.items.some((item) => item.selectedPaymentMode === mode)).length;
  const activeOsusuVolumeUSD = osusuGroups.reduce((sum, g) => sum + g.totalPriceUSD, 0);
  const lockedRentSavingsUSD = rentSavingsTargets.reduce((sum, t) => sum + t.savedAmountUSD, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 text-blue-700"><Shield className="w-5 h-5" /><span className="text-xs font-bold tracking-wider uppercase">VISBUY Administration</span></div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">Super Admin Dashboard</h1>
          <p className="text-xs text-slate-500">Sales, inventory value, customer savings and profit visibility.</p>
        </div>
        <div className="text-xs text-slate-500 sm:text-right">Signed in as <strong className="text-slate-700">{adminEmail}</strong></div>
      </div>

      {/* Financial and inventory KPIs */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {[
          { label: 'Total sales revenue', value: formatPrice(totalGMV_USD), note: 'Revenue from confirmed paid orders only.', color: 'text-emerald-700' },
          { label: 'Pay Small Small collected', value: formatPrice(totalPaySmallSmallUSD), note: 'Sum of successful, verified Pay Small Small payments. Savings-plan documents currently total ' + formatPrice(totalPlanDepositsUSD) + '; any difference needs reconciliation.', color: 'text-blue-700', action: 'saveToBuy' as const },
          { label: 'Total orders', value: orders.length.toLocaleString('en-NG'), note: paidOrdersCount + ' paid · ' + pendingOrdersCount + ' awaiting payment or processing.', color: 'text-slate-900', action: 'orders' as const },
          { label: 'Inventory selling value', value: formatPrice(inventorySellingValueUSD), note: 'Selling price multiplied by available stock quantity.', color: 'text-slate-900' },
          { label: 'Inventory cost value', value: formatPrice(inventoryKnownCostUSD), note: costTrackedProducts + ' of ' + productList.length + ' products have a recorded unit cost; multiplied by stock.', color: 'text-amber-700' },
          { label: 'Estimated gross profit on stock', value: formatPrice(inventoryKnownGrossProfitUSD), note: 'Only products with a recorded cost price; this is not net profit.', color: 'text-emerald-700' },
          { label: 'Products in inventory', value: productList.length.toLocaleString('en-NG'), note: 'Published catalogue products.', color: 'text-slate-900', action: 'products' as const },
        ].map((metric) => (
          <details key={metric.label} className="group rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="flex min-h-[92px] cursor-pointer list-none flex-col items-start justify-between gap-2 px-3 py-3 [&::-webkit-details-marker]:hidden">
              <span className="text-[11px] leading-4 font-semibold text-slate-600">{metric.label}</span>
              <div className="flex w-full items-center justify-between gap-1">
                <strong className={`min-w-0 break-words text-sm sm:text-base font-extrabold font-mono ${metric.color}`}>{metric.value}</strong>
                <span className="shrink-0 text-slate-400 transition-transform group-open:rotate-180">⌄</span>
              </div>
            </summary>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
              <p className="min-w-0 flex-1 text-[11px] leading-4 text-slate-500">{metric.note}</p>
              {metric.action && <button onClick={() => setActiveTab(metric.action!)} className="shrink-0 rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">View details</button>}
            </div>
          </details>
        ))}
      </div>

      {/* Admin Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 text-xs font-semibold">
        <button
          onClick={() => setActiveTab('analytics')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'analytics' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Analytics & Revenue Breakdown
        </button>

        <button
          onClick={() => setActiveTab('orders')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'orders' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Orders Fulfillment Pipeline ({orders.length})
        </button>

        <button
          onClick={() => setActiveTab('products')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'products' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Product & Stock Inventory ({productList.length})
        </button>

        <button
          onClick={() => setActiveTab('osusu')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'osusu' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Osusu Supervision ({osusuGroups.length})
        </button>


        <button onClick={() => setActiveTab('saveToBuy')} className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${activeTab === 'saveToBuy' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>Pay Small Small ({adminSavePlans.length})</button>
        <button onClick={() => setActiveTab('payments')} className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${activeTab === 'payments' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>Payment Ledger ({paymentRecords.length})</button>
        <button onClick={() => setActiveTab('applications')} className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${activeTab === 'applications' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>Osusu ID Applications ({osusuApplications.length})</button>
        {isSuperAdmin && <button onClick={() => setActiveTab('team')} className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${activeTab === 'team' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>Admin Team & Roles</button>}

        <button
          onClick={() => setActiveTab('countries')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'countries' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          54 African Countries & Exchange Rates
        </button>

        <button
          onClick={() => setActiveTab('logs')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all ${
            activeTab === 'logs' ? 'bg-[#0047FF] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Audit Logs
        </button>
      </div>

      {activeTab === 'saveToBuy' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-bold text-slate-900">Pay Small Small management</h2><p className="text-sm text-slate-500">All customer savings plans, verified contributions, balances and delivery readiness.</p></div>

            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Total plans</div><div className="text-xl font-bold">{adminSavePlans.length}</div></div>
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Active plans</div><div className="text-xl font-bold">{adminSavePlans.filter(p => p.status === 'SAVING').length}</div></div>
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Fully paid</div><div className="text-xl font-bold text-emerald-700">{adminSavePlans.filter(p => ['COMPLETED','DELIVERED'].includes(String(p.status))).length}</div></div>
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Verified contributions</div><div className="text-xl font-bold">{adminSavePlans.reduce((sum,p) => sum + (Array.isArray(p.deposits) ? p.deposits.length : 0),0)}</div></div>
            </div>
            {adminSavePlansError && <p className="mt-3 text-sm text-red-700">{adminSavePlansError}</p>}
          </div>
          {adminSavePlansLoading && adminSavePlans.length === 0 ? <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">Loading Pay Small Small plans…</p> : adminSavePlans.length === 0 ? <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">No Pay Small Small plans have been recorded yet.</p> : (
            <div className="space-y-3">{adminSavePlans.map((plan) => {
              const deposited = Number(plan.totalDepositedUSD || 0), target = Number(plan.totalAmountUSD || 0);
              const percent = target > 0 ? Math.min(100, Math.round(deposited / target * 100)) : 0;
              const customer = plan.customer || {};
              const completed = ['COMPLETED','DELIVERED'].includes(String(plan.status));
              return <details key={plan.id} className="group rounded-xl border border-slate-200 bg-white shadow-sm">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
                  {plan.productImage ? <img src={plan.productImage} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 object-cover"/> : <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100"/>}
                  <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-bold text-slate-900">{plan.productName || 'Pay Small Small item'}</h3><p className="mt-0.5 text-[11px] text-slate-500">{customer.name || customer.displayName || customer.fullName || customer.email || 'Customer'} · Paid {formatPrice(deposited)} of {formatPrice(target)}</p></div>
                  <div className="shrink-0 text-right"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${completed ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{plan.status || 'SAVING'}</span><div className="mt-1 text-xs font-bold text-slate-500">{percent}% <span className="inline-block transition-transform group-open:rotate-180">⌄</span></div></div>
                </summary>
                <div className="space-y-3 border-t border-slate-100 p-3">
                  <p className="text-[11px] text-slate-500">Plan ID: <span className="break-all font-mono">{plan.id}</span> · {String(plan.frequency || 'daily').toUpperCase()}</p>
                  <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                    <div><span className="text-xs text-slate-500">Customer</span><p className="font-semibold">{customer.name || customer.displayName || customer.fullName || 'Name not provided'}</p><p className="break-all text-xs text-slate-600">{customer.email || 'Email not provided'}</p></div>
                    <div><span className="text-xs text-slate-500">Phone / WhatsApp</span><p className="font-semibold">{customer.phone || customer.phoneNumber || customer.whatsapp || 'Not provided'}</p></div>
                    <div className="sm:col-span-2"><span className="text-xs text-slate-500">Delivery address</span><p className="font-semibold">{[customer.address,customer.city,customer.state,customer.country].filter(Boolean).join(', ') || 'Collect at checkout / confirm with customer'}</p></div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
                    <div><div className="text-[11px] text-slate-500">Product target</div><strong className="text-sm">{formatPrice(target)}</strong></div>
                    <div><div className="text-[11px] text-slate-500">Paid so far</div><strong className="text-sm text-emerald-700">{formatPrice(deposited)}</strong></div>
                    <div><div className="text-[11px] text-slate-500">Balance</div><strong className="text-sm">{formatPrice(Math.max(0,target-deposited))}</strong></div>
                    <div><div className="text-[11px] text-slate-500">Progress</div><strong className="text-sm">{percent}%</strong></div>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-600" style={{width: percent + '%'}}/></div>
                  <div><div className="mb-2 text-xs font-bold text-slate-700">Verified payment history ({Array.isArray(plan.deposits) ? plan.deposits.length : 0})</div>
                    {Array.isArray(plan.deposits) && plan.deposits.length ? <div className="space-y-1">{plan.deposits.map((deposit:any) => <div key={deposit.paymentRef || deposit.id} className="rounded-lg border border-slate-100 px-3 py-2 text-xs"><div className="text-slate-600">{deposit.date || 'Verified contribution'}</div><div className="my-1 break-all font-mono text-[10px] text-slate-400">{deposit.paymentRef || 'Reference unavailable'}</div><strong>{formatPrice(Number(deposit.amountUSD || 0))}</strong></div>)}</div> : <p className="text-xs text-slate-500">No verified deposits listed.</p>}
                  </div>
                  {completed && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">Fully paid — ready for customer contact and delivery processing.</div>}
                </div>
              </details>;
            })}</div>
          )}
        </div>
      )}

      {activeTab === 'payments' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Confirmed payment ledger</h2>
              <p className="text-sm text-slate-500">Verified Paystack and Flutterwave payments. Contributions are synchronized automatically.</p>
            </div>
            {paymentRecordsError && <p className="mt-3 text-xs text-slate-500">{paymentRecordsError}</p>}
          </div>
          {paymentRecords.length === 0 ? <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">No confirmed online payments have been recorded yet.</p> : (
            <div className="space-y-2">{paymentRecords.map((payment) => (
              <details key={payment.id} className="group rounded-xl border border-slate-200 bg-white">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1"><strong className="block truncate text-sm text-slate-900">{payment.customerName || payment.email || payment.uid || 'Customer'}</strong><span className="text-[11px] text-slate-500">{String(payment.provider || 'Payment').toUpperCase()} · {payment.paymentMode || payment.paymentContext?.paymentMode || 'Payment'}</span></div>
                  <div className="shrink-0 text-right"><strong className="text-sm text-emerald-700">{payment.currency || 'NGN'} {Number(payment.amountNgn ?? Number(payment.amountKobo || 0) / 100).toLocaleString('en-NG')}</strong><div className="text-[10px] text-slate-400">{payment.status || 'confirmed'} · <span className="inline-block transition-transform group-open:rotate-180">⌄</span></div></div>
                </summary>
                <div className="space-y-2 border-t border-slate-100 px-3 py-3 text-xs"><div><span className="text-slate-500">Customer email</span><p className="break-all font-medium">{payment.email || 'Not recorded'}</p></div><div><span className="text-slate-500">Date</span><p>{payment.paidAt || payment.verifiedAt || 'Not recorded'}</p></div><div><span className="text-slate-500">Payment reference</span><p className="mt-1 break-all rounded-lg bg-slate-50 p-2 font-mono text-[10px] leading-5 text-slate-600">{payment.id}</p></div><div><span className="text-slate-500">Product / payment details</span><p className="break-words">{payment.paymentContext?.productName || payment.paymentContext?.description || payment.paymentContext?.paymentMode || 'Details not supplied by checkout'}</p></div></div>
              </details>
            ))}</div>
          )}
        </div>
      )}

      {/* TAB 1: ANALYTICS & REGIONAL GMV */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Regional breakdown table */}
            <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
<h3 className="text-base font-bold text-slate-900 font-display">Recorded Orders by Country</h3>
              <div className="space-y-2 text-xs">
                {Object.entries(orders.reduce((totals, order) => {
                  const code = order.customer.countryCode || 'Unknown';
                  totals[code] = (totals[code] || 0) + 1;
                  return totals;
                }, {} as Record<string, number>)).map(([code, count]) => (
                  <div key={code} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === code)?.name || code}</span>
                    <span className="font-bold text-slate-700">{count} order(s)</span>
                  </div>
                ))}
                {orders.length === 0 && <p className="text-slate-500 py-6 text-center">No order records are available in this administrator session yet.</p>}
              </div>
            </div>

            {/* Payment Method distribution */}
            <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
              <h3 className="text-base font-bold text-slate-900 font-display">Payment Mode Adoption</h3>
              <div className="space-y-2.5 text-xs text-slate-600">
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Pay Now (Paystack):</span>
                  <strong className="text-slate-900 font-mono">{paymentModeCount('payNow')} orders</strong>
                </div>
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Buy with Osusu (Group Purchasing):</span>
                  <strong className="text-blue-700 font-mono">{paymentModeCount('osusu')} orders</strong>
                </div>
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Pay Small Small (Daily Contributions):</span>
                  <strong className="text-emerald-700 font-mono">{paymentModeCount('saveToBuy')} orders</strong>
                </div>
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Buy Now, Pay Later (BNPL Installments):</span>
                  <strong className="text-indigo-700 font-mono">{paymentModeCount('bnpl')} orders</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ORDERS FULFILLMENT */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Order Logistics Pipeline</h2>
            <span className="text-xs text-slate-500">Advance parcel milestones with live carrier sync</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
            {orders.map((order) => (
              <details key={order.id} className="group bg-white">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1"><strong className="block truncate text-xs text-slate-900">{order.orderNumber} · {order.customer.name || 'Customer'}</strong><span className="text-[11px] text-slate-500">{order.items.length} item(s) · {order.paymentMethod}</span></div>
                  <div className="shrink-0 text-right"><strong className="text-xs text-emerald-700">{formatPrice(order.totalUSD)}</strong><div className="text-[10px] text-slate-500">{String(order.deliveryStatus || '').replaceAll('_',' ')} · <span className="inline-block transition-transform group-open:rotate-180">⌄</span></div></div>
                </summary>
                <div className="space-y-3 border-t border-slate-100 p-3 text-xs">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div><span className="text-slate-500">Customer</span><p className="font-semibold">{order.customer.name} · {order.customer.countryCode}</p><p className="break-all">{order.customer.email || ''}</p></div><div><span className="text-slate-500">Delivery address</span><p>{order.customer.streetAddress}, {order.customer.city}</p><p>Tracking: {order.trackingNumber || 'Not assigned'}</p></div></div>
                  <div><span className="text-slate-500">Items</span>{order.items.map((item:any,index:number)=><p key={item.id || index} className="mt-1 break-words">{item.quantity} × {item.name || item.productName || 'Product'}</p>)}</div>
                  {order.receiptKey && <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={async () => { const popup=window.open('about:blank','_blank'); try { const user=auth.currentUser; if(!user) throw new Error('Please sign in again to view this receipt.'); const token=await user.getIdToken(); const response=await fetch('/api/payments/bank-transfer/receipt/view',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({key:order.receiptKey})}); const result=await response.json(); if(!response.ok||!result.url) throw new Error(result.error||'Unable to open receipt.'); if(popup) popup.location.href=result.url; else window.location.assign(result.url); } catch(error) { if(popup&&!popup.closed) popup.close(); window.alert(error instanceof Error?error.message:'Unable to open receipt.'); } }} className="font-semibold text-[#0047FF] underline">View bank transfer receipt</button><span className={order.receiptStatus === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}>{order.receiptStatus === 'VERIFIED' ? 'Verified' : 'Awaiting manual verification'}</span></div>}
                  <label className="block text-[11px] font-semibold text-slate-600">Update order status<select aria-label={'Update status for ' + order.orderNumber} value={order.deliveryStatus} onChange={(event) => { const next=event.target.value as typeof order.deliveryStatus; updateOrderStatus(order.id,next); addNotification('Order Status Updated','Order '+order.orderNumber+' is now '+next.replaceAll('_',' '),'order'); }} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-700">{['ORDER_CONFIRMED','PROCESSING','DISPATCHED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','CANCELLED'].map(status=><option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select></label>
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCT INVENTORY */}
      {activeTab === 'products' && (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-slate-900 font-display">Product inventory</h2>
              <p className="text-sm text-slate-500">{productList.length.toLocaleString()} products · Manage details, photos and stock</p>
            </div>
            {isSuperAdmin && productList.some((product) => product.id.startsWith('prod-')) && (
              <button onClick={() => void removeSeededDemoProducts()} disabled={isCleaningDemoProducts} className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-60">
                {isCleaningDemoProducts ? 'Removing demo products…' : 'Remove demo products'}
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-blue-50 p-2.5 text-blue-700"><Package className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-slate-900">Jumia Nigeria catalogue import</h3>
                <p className="mt-1 text-sm leading-5 text-slate-600">Import up to 1,000 assorted products across phones, TVs, home theatre, cookers, kitchenware and household appliances. The importer rotates categories after every page to prevent one category dominating. Existing products are preserved. Repeated Jumia URLs across category pages are counted once; groceries are excluded and product images are saved to Cloudflare R2.</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-blue-50 p-3"><div className="text-lg font-extrabold text-blue-800 tabular-nums">{jumiaImportProgress.imported}</div><div className="text-[11px] text-slate-600">Imported</div></div>
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-lg font-extrabold text-slate-800 tabular-nums">{jumiaImportProgress.skipped}</div><div className="text-[11px] text-slate-600">Existing Jumia records</div></div>
              <div className="rounded-xl bg-amber-50 p-3"><div className="text-lg font-extrabold text-amber-800 tabular-nums">{jumiaImportProgress.failed}</div><div className="text-[11px] text-slate-600">Fetch failures</div></div>
            </div>
            <button onClick={() => void importJumiaProduct()} disabled={isImportingJumia} className="w-full rounded-xl bg-[#0047FF] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
              {isImportingJumia ? 'Importing Jumia catalogue…' : 'Resume / import up to 1,000 Jumia products'}
            </button>
            <p className="text-[11px] leading-5 text-slate-500">Pricing markup is applied automatically according to the current VISBUY import pricing rules.</p>
            {isSuperAdmin && <button onClick={() => void repriceExistingJumiaProducts()} disabled={isRepricingProducts || isImportingJumia} className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800 disabled:opacity-60">{isRepricingProducts ? 'Checking and updating existing prices…' : 'Update prices of existing Jumia products'}</button>}
            <p className="text-[11px] leading-5 text-slate-500">This tool previews affected products first and updates only Jumia imports with a saved original price.</p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Search products by name, brand or category…" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3 text-sm outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-slate-600">Showing {filteredProducts.length} of {productList.length} products</p>
              <select value={productSort} onChange={(event) => setProductSort(event.target.value as 'newest' | 'name' | 'price-low' | 'price-high')} className="max-w-[170px] rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="newest">Recently added</option>
                <option value="name">Name A–Z</option>
                <option value="price-low">Price: low to high</option>
                <option value="price-high">Price: high to low</option>
              </select>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
              <Package className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 font-semibold text-slate-700">{productSearch.trim() ? 'No matching products found' : liveCatalogLoading ? 'Loading product catalogue…' : liveCatalogError ? 'Could not load the product catalogue' : 'No products have been published yet'}</p>
              <p className="mt-1 text-sm text-slate-500">{liveCatalogError || (productSearch.trim() ? 'Try another search term.' : 'The admin inventory uses the same live catalogue as the storefront and Android app.')}</p>
              <button onClick={() => void refreshLiveCatalog()} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white">Refresh product catalogue</button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredProducts.map((prod) => (
                <details key={prod.id} className="group min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 p-2.5 [&::-webkit-details-marker]:hidden">
                    <img src={prod.images?.[0] || ''} alt={prod.name} onError={(event) => { event.currentTarget.style.visibility='hidden'; }} className="h-11 w-11 shrink-0 rounded-lg border border-slate-100 bg-slate-50 object-contain"/>
                    <div className="min-w-0 flex-1"><h3 className="truncate text-xs font-bold text-slate-900">{prod.name}</h3><p className="truncate text-[10px] text-slate-500">{prod.brand || 'Unbranded'} · {prod.category}</p></div>
                    <div className="shrink-0 text-right"><strong className="block text-xs text-slate-900">Sell {formatPrice(prod.basePriceUSD)}</strong><span className="block text-[10px] text-slate-500">{getProductCostNgn(prod) > 0 ? 'Cost ₦' + getProductCostNgn(prod).toLocaleString('en-NG') : 'Cost not recorded'}</span><span className="text-[10px] text-slate-500">Stock {prod.stockCount ?? 0} · <span className="inline-block transition-transform group-open:rotate-180">⌄</span></span></div>
                  </summary>
                  <div className="space-y-2 border-t border-slate-100 p-3">
                    <p className="text-xs text-slate-600">{prod.description || 'No product description added.'}</p>
                    <p className="text-[10px] text-slate-400 break-all">Product ID: {prod.id}</p>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => setEditingProduct({ ...prod, images: Array.isArray(prod.images) ? prod.images : [] })} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700"><Edit className="h-3.5 w-3.5"/>Edit</button>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">{uploadingProductId === prod.id ? 'Uploading…' : 'Change photo'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" disabled={uploadingProductId === prod.id} onChange={(event)=>{void handleProductImageUpload(prod,event.target.files?.[0]);event.currentTarget.value='';}}/></label>
                      <button onClick={async()=>{if(!window.confirm('Delete "'+prod.name+'" from the live catalogue? This cannot be undone.'))return;try{await deleteDoc(doc(db,'products',prod.id));setProductList(previous=>previous.filter(item=>item.id!==prod.id));}catch(error){window.alert(error instanceof Error?error.message:'Could not delete product.');}}} className="inline-flex items-center gap-1.5 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"><X className="h-3.5 w-3.5"/>Delete</button>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>
      )}

      {editingProduct && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setEditingProduct(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="edit-product-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6" onClick={(event) => event.stopPropagation()}>
            <div className="mb-5 flex items-start justify-between gap-3">
              <div><h2 id="edit-product-title" className="text-lg font-extrabold text-slate-900">Edit product</h2><p className="mt-1 text-xs text-slate-500">Changes are saved to the live product catalogue.</p></div>
              <button onClick={() => setEditingProduct(null)} aria-label="Close editor" className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200"><X className="h-5 w-5" /></button>
            </div>
            <form className="space-y-4" onSubmit={async (event) => {
              event.preventDefault();
              if (!editingProduct) return;
              const updated = { ...editingProduct, name: editingProduct.name.trim(), brand: editingProduct.brand.trim(), description: editingProduct.description.trim(), stockCount: Math.max(0, Number(editingProduct.stockCount) || 0), basePriceUSD: Math.max(0, Number(editingProduct.basePriceUSD) || 0), images: Array.isArray(editingProduct.images) ? editingProduct.images : [] };
              if (!updated.name) { window.alert('Product name is required.'); return; }
              try {
                await updateDoc(doc(db, 'products', updated.id), { name: updated.name, brand: updated.brand, category: updated.category, description: updated.description, basePriceUSD: updated.basePriceUSD, sourcePriceNgn: Number((updated as any).sourcePriceNgn || 0), stockCount: updated.stockCount });
                setProductList((previous) => previous.map((item) => item.id === updated.id ? updated : item));
                addNotification('Product updated', updated.name + ' was updated in the catalogue.', 'order');
                setEditingProduct(null);
              } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not save product changes.'); }
            }}>
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Product name</label><input required value={editingProduct.name} onChange={(event) => setEditingProduct({ ...editingProduct, name: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Brand</label><input value={editingProduct.brand || ''} onChange={(event) => setEditingProduct({ ...editingProduct, brand: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></div>
                <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Category</label><select value={editingProduct.category} onChange={(event) => setEditingProduct({ ...editingProduct, category: event.target.value as Product['category'] })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none focus:border-blue-400"><option>Phones &amp; Tablets</option><option>Computers &amp; Laptops</option><option>Electronics &amp; Audio</option><option>Home Appliances</option><option>Furniture</option><option>Fashion &amp; Shoes</option><option>Beauty &amp; Care</option><option>Baby Products</option><option>Sports &amp; Fitness</option></select></div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Selling price (USD base)</label><input type="number" min="0" step="0.01" value={editingProduct.basePriceUSD} onChange={(event) => setEditingProduct({ ...editingProduct, basePriceUSD: Number(event.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400" /></div>
                <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Cost price (NGN)</label><input type="number" min="0" step="1" value={Number((editingProduct as any).sourcePriceNgn || (editingProduct as any).costPriceNgn || editingProduct.specifications?.OriginalPriceNGN || 0)} onChange={(event) => setEditingProduct({ ...editingProduct, sourcePriceNgn: Math.max(0, Number(event.target.value) || 0) } as Product)} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400" placeholder="Enter purchase cost" /></div>
                <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Stock quantity</label><input type="number" min="0" step="1" value={editingProduct.stockCount} onChange={(event) => setEditingProduct({ ...editingProduct, stockCount: Number(event.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400" /></div>
              </div>
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Description</label><textarea rows={4} value={editingProduct.description || ''} onChange={(event) => setEditingProduct({ ...editingProduct, description: event.target.value })} className="w-full resize-y rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-blue-400" /></div>
              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setEditingProduct(null)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#0047FF] px-5 py-3 text-sm font-bold text-white hover:bg-blue-700">Save changes</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {/* TAB 4: OSUSU SUPERVISION */}
      {activeTab === 'osusu' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Osusu Circles Oversight</h2>
            <span className="text-xs text-slate-500">Monitor rotation compliance & replacement rules</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {osusuGroups.map((g) => (
              <div key={g.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm font-display">{g.title}</h4>
                    <p className="text-xs text-slate-500">{g.productName}</p>
                  </div>
                  <span className="text-xs font-bold text-[#0047FF] bg-blue-50 px-2 py-0.5 rounded font-mono">
                    Cycle {g.currentCycle}/{g.totalCycles}
                  </span>
                </div>

                <div className="text-xs text-slate-600 flex justify-between">
                  <span>Pool: {formatPrice(g.totalPriceUSD)}</span>
                  <span>Members: {g.members.length}/{g.maxMembers}</span>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-emerald-700 font-semibold">Zero Active Disputes</span>
                  <button
                    onClick={() => addNotification('Audit Check', `Verified ledger for ${g.title}`, 'osusu')}
                    className="text-xs font-semibold text-[#0047FF] hover:underline"
                  >
                    Audit Ledger
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: 54 AFRICAN COUNTRIES & FX */}
      {activeTab === 'countries' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">54 African Countries Database</h2>
            <span className="text-xs text-slate-500">Live interbank exchange rates and local payment routing</span>
          </div>

          {isSuperAdmin && <div className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 space-y-3">
            <div><h3 className="font-bold text-slate-900">Nigeria delivery pricing</h3><p className="mt-1 text-xs text-slate-500">Set the delivery charge shown at checkout. Paystack verifies against this same saved amount.</p></div>
            <div className="flex items-center gap-3"><label className="flex-1"><span className="mb-1 block text-xs font-semibold text-slate-600">Delivery fee (NGN)</span><input type="number" min="0" step="100" value={deliveryFeeNgn} onChange={(event) => setDeliveryFeeNgn(Number(event.target.value))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-bold"/></label><button onClick={() => void saveDeliveryFee()} disabled={deliveryFeeSaving} className="mt-5 rounded-xl bg-[#0047FF] px-4 py-3 text-sm font-bold text-white disabled:opacity-60">{deliveryFeeSaving ? 'Saving…' : 'Save price'}</button></div>
          </div>}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {ALL_54_AFRICAN_COUNTRIES.map((c) => (
              <div key={c.code} className="p-3.5 flex items-center justify-between text-xs hover:bg-slate-50">
                <div className="flex items-center gap-3">
                  <span className="text-xl">{c.flag}</span>
                  <div>
                    <div className="font-bold text-slate-900">{c.name} ({c.code})</div>
                    <div className="text-slate-500 text-[11px]">
                      {c.region} · Dial: {c.phonePrefix} · Tax: {c.taxRatePercent}%
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="font-bold font-mono text-slate-900">
                    1 USD = {c.exchangeRateToUSD} {c.currencyCode} ({c.currencySymbol})
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Gateways: {c.supportedGateways.join(', ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: AUDIT LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
          <h3 className="text-base font-bold text-slate-900 font-display">System Audit Logs</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-3 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{log.action}</div>
                  <div className="text-slate-400 text-[11px] mt-0.5">By {log.user} · {log.time}</div>
                </div>
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-mono text-[10px] font-bold rounded">
                  {log.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'applications' && (
        <div className="space-y-4"><h2 className="text-lg font-bold text-slate-900">Osusu Identity Verification Applications</h2>
          {osusuApplications.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No Osusu identity applications have been submitted.</p> : osusuApplications.map(app => <div key={app.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"><div><div className="font-bold text-slate-900">{app.applicantName || app.email}</div><div className="text-xs text-slate-500">{app.email} · {app.groupTitle} · Slot #{app.position}</div><div className="text-xs text-slate-600 mt-2 space-y-1"><div><strong>Profile legal name:</strong> {app.profileLegalName || app.applicantName || '—'}</div><div><strong>Residential address:</strong> {app.address || 'Not provided'}</div><div><strong>Second phone:</strong> {app.secondPhoneNumber || 'Not provided'}</div><div><strong>ID type:</strong> {app.idType || 'Not specified'}</div><div><strong>Name match confirmed:</strong> {app.nameMatchConfirmed ? 'Yes' : 'No'}</div></div><div className="text-xs text-slate-500 mt-1">Submitted: {app.submittedAt ? new Date(app.submittedAt).toLocaleString() : '—'}</div><span className="text-xs font-semibold">{app.status}</span></div><div className="flex flex-wrap gap-2"><button onClick={() => void viewOsusuIdCard(app)} className="px-3 py-2 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold">View ID card</button>{app.status === 'PENDING' && <><button onClick={() => void updateOsusuApplicationStatus(app,'APPROVED')} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Approve</button><button onClick={() => void updateOsusuApplicationStatus(app,'REJECTED')} className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">Reject</button></>}</div></div>)}
        </div>
      )}
      {activeTab === 'team' && isSuperAdmin && (
        <div className="space-y-5"><div><h2 className="text-lg font-bold text-slate-900">Administrator Team & Permissions</h2><p className="text-sm text-slate-500">Grant or revoke access for people who already have a VISBUY account. Only the super administrator can manage this list.</p></div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap gap-3"><input type="email" value={newAdminEmail} onChange={e => setNewAdminEmail(e.target.value)} placeholder="Registered VISBUY account email" className="flex-1 min-w-[220px] rounded-xl border border-slate-200 px-3 py-2 text-sm"/><select value={newAdminRole} onChange={e => setNewAdminRole(e.target.value as any)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm"><option value="admin">Administrator</option><option value="finance">Finance</option><option value="logistics">Logistics</option></select><button disabled={adminActionBusy} onClick={() => void grantAdminAccess()} className="rounded-xl bg-[#0047FF] text-white px-4 py-2 text-sm font-semibold disabled:opacity-60">{adminActionBusy ? 'Saving…' : 'Grant access'}</button></div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">{teamAdmins.map(member => <div key={member.id} className="p-4 flex flex-wrap items-center justify-between gap-3"><div><div className="font-semibold text-slate-900">{member.email}</div><div className="text-xs text-slate-500">Role: {member.role} · UID: {member.uid}</div></div>{member.role !== 'super_admin' && <button onClick={() => { if (window.confirm(`Revoke administrator access for ${member.email}?`)) void deleteDoc(doc(db,'adminUsers',member.id)); }} className="text-xs font-semibold text-red-600">Revoke access</button>}</div>)}</div>
        </div>
      )}
    </div>
  );
};
