import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useVisbuy } from '../context/VisbuyContext';
import { Product } from '../data/products';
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

export const AdminDashboardView: React.FC = () => {
  const {
    formatPrice,
    orders,
    updateOrderStatus,
    osusuGroups,
    rentSavingsTargets,
    saveToBuyPlans,
    rewardsWallet,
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
      if (['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(user.email?.toLowerCase() || '')) { setAdminAccess('granted'); }
      setAdminEmail(user.email || '');
      if (['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(user.email?.toLowerCase() || '')) {
        try { await setDoc(doc(db, 'adminUsers', user.uid), { uid: user.uid, email: user.email, role: 'super_admin', updatedAt: new Date().toISOString() }, { merge: true }); } catch (error) { console.error('Super admin bootstrap failed:', error); }
      }
      const isVerifiedOwner = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(user.email?.toLowerCase() || '');
      unsubscribeRole = onSnapshot(doc(db, 'adminUsers', user.uid), (snapshot) => setAdminAccess(snapshot.exists() || isVerifiedOwner ? 'granted' : 'denied'), () => setAdminAccess(isVerifiedOwner ? 'granted' : 'denied'));
    });
    return () => { unsubscribeAuth(); if (unsubscribeRole) unsubscribeRole(); };
  }, []);
  const isSuperAdmin = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(auth.currentUser?.email?.toLowerCase() || '');
  const [activeTab, setActiveTab] = useState<'analytics' | 'products' | 'orders' | 'osusu' | 'applications' | 'team' | 'countries' | 'logs'>('analytics');
  const [osusuApplications, setOsusuApplications] = useState<Array<Record<string, any>>>([]);
  const [teamAdmins, setTeamAdmins] = useState<Array<Record<string, any>>>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'finance' | 'logistics'>('admin');
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  useEffect(() => onSnapshot(collection(db, 'osusuApplications'), snap => setOsusuApplications(snap.docs.map(entry => ({ ...entry.data(), id: entry.id }))), error => console.error('Osusu application sync failed:', error)), []);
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
  const [productList, setProductList] = useState<Product[]>([]);
  const [jumiaSearchQuery, setJumiaSearchQuery] = useState('');
  const [jumiaCategory, setJumiaCategory] = useState('Auto-detect');
  const [jumiaImportLimit, setJumiaImportLimit] = useState(25);
  const [isImportingJumia, setIsImportingJumia] = useState(false);
  const [isCleaningDemoProducts, setIsCleaningDemoProducts] = useState(false);
  useEffect(() => onSnapshot(collection(db, 'products'), (snapshot) => {
    const saved = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id } as Product));
    setProductList(saved);
  }, (error) => console.error('VISBUY product catalog sync failed:', error)), []);
  const importJumiaProduct = async () => {
    const user = auth.currentUser;
    if (!user) { window.alert('Please sign in as the verified super administrator.'); return; }
    const searchTerm = jumiaSearchQuery.trim();
    if (!searchTerm) { window.alert('Enter a product name or category to search directly on Jumia.'); return; }
    setIsImportingJumia(true);
    try {
      const token = await user.getIdToken(); const failures: string[] = []; let importedCount = 0;
      const discovery = await fetch('/api/admin/discover-jumia', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ query: searchTerm, limit: jumiaImportLimit }) });
      const found = await discovery.json();
      if (!discovery.ok || !Array.isArray(found.urls) || !found.urls.length) throw new Error(found.error || 'No public Jumia product listings were found for that search.');
      const urls: string[] = found.urls;
      for (const url of urls) {
        try {
          const response = await fetch('/api/admin/import-jumia', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ url, category: jumiaCategory }) });
          const result = await response.json(); if (!response.ok || !result.product) throw new Error(result.error || 'Import failed.');
          const imported = result.product as Product;
          await setDoc(doc(db, 'products', imported.id), { ...imported, sourceUrl: result.sourceUrl, sourcePriceNgn: result.sourcePriceNgn, importedAt: new Date().toISOString(), published: true });
          setProductList(previous => [imported, ...previous.filter(product => product.id !== imported.id)]); importedCount++;
        } catch (error) { failures.push(`${url}: ${error instanceof Error ? error.message : 'Import failed'}`); }
      }
      setJumiaSearchQuery(''); window.alert(`${importedCount} of ${urls.length} products imported from Jumia. ${failures.length ? `Some products could not be imported: ${failures.slice(0, 3).join(' | ')}` : 'All discovered products were imported successfully.'}`);
    } finally { setIsImportingJumia(false); }
  };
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

  const totalGMV_USD = orders.reduce((sum, order) => sum + (order.paymentStatus === 'PAID' ? order.totalUSD : 0), 0);
  const paymentModeCount = (mode: string) => orders.filter((order) => order.items.some((item) => item.selectedPaymentMode === mode)).length;
  const activeOsusuVolumeUSD = osusuGroups.reduce((sum, g) => sum + g.totalPriceUSD, 0);
  const lockedRentSavingsUSD = rentSavingsTargets.reduce((sum, t) => sum + t.savedAmountUSD, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10 space-y-8">
      {/* Top Admin Header */}
      <div className="bg-[#0A1931] text-white p-6 sm:p-8 rounded-3xl shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#0047FF]" />
            <span className="text-xs font-bold text-blue-300 tracking-wider uppercase font-mono">
              VISBUY Core Administration Portal
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display">
            Pan-African Operations & Governance
          </h1>
          <p className="text-xs text-slate-300">
            Multi-vendor architecture, 54-country financial ledgers, Osusu escrows, and carrier dispatching.
          </p>
        </div>

        <div className="text-xs text-blue-100 text-right"><div>Authenticated administrator</div><div className="font-semibold">{adminEmail}</div></div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-3 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold leading-tight">Gross Merchandise Value</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
            {formatPrice(totalGMV_USD)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-semibold">From recorded paid orders</div>
        </div>

        <div className="bg-white p-3 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold">Active Osusu Group Pools</span>
            <Users2 className="w-4 h-4 text-[#0047FF]" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
            {formatPrice(activeOsusuVolumeUSD)}
          </div>
          <div className="text-[11px] text-blue-700 mt-1 font-semibold">{osusuGroups.length} active circles</div>
        </div>

        <div className="bg-white p-3 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold">Locked Rent Savings Vaults</span>
            <DollarSign className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
            {formatPrice(lockedRentSavingsUSD)}
          </div>
          <div className="text-[11px] text-indigo-700 mt-1 font-semibold">{rentSavingsTargets.length} active vaults</div>
        </div>

        <div className="bg-white p-3 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold">Pan-African Coverage</span>
            <Globe className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">54</div>
          <div className="text-[11px] text-slate-500 mt-1">Configured country and currency options</div>
        </div>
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
                  <span>Pay Now (Card / Transfers):</span>
                  <strong className="text-slate-900 font-mono">{paymentModeCount('payNow')} orders</strong>
                </div>
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Buy with Osusu (Group Purchasing):</span>
                  <strong className="text-blue-700 font-mono">{paymentModeCount('osusu')} orders</strong>
                </div>
                <div className="flex justify-between p-2.5 bg-slate-50 rounded-xl">
                  <span>Save to Buy (30% Deposit Layaway):</span>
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
              <div key={order.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 font-mono">{order.orderNumber}</span>
                    <span className="text-slate-400">· {order.customer.name} ({order.customer.countryCode})</span>
                    <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-semibold font-mono">
                      {formatPrice(order.totalUSD)}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    Address: {order.customer.streetAddress}, {order.customer.city} · Tracking: {order.trackingNumber}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Method: {order.paymentMethod} · Items: {order.items.length} product(s)
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold bg-blue-100 text-[#0047FF] px-2.5 py-1 rounded-lg uppercase">
                    {order.deliveryStatus}
                  </span>

                  {order.deliveryStatus !== 'DELIVERED' && (
                    <button
                      onClick={() => handleAdvanceStatus(order.id, order.deliveryStatus)}
                      className="py-1.5 px-3 bg-[#0047FF] hover:bg-[#0036cc] text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Advance Milestone</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCT INVENTORY */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div><h2 className="text-lg font-bold text-slate-900 font-display">Product Catalog & Stock Management</h2><span className="text-xs text-slate-500">{productList.length} products in catalog</span></div>
            {isSuperAdmin && productList.some((product) => product.id.startsWith('prod-')) && <button onClick={() => void removeSeededDemoProducts()} disabled={isCleaningDemoProducts} className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-60">{isCleaningDemoProducts ? 'Removing demo products…' : 'Remove bundled demo products'}</button>}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-bold text-sm text-slate-900">Import directly from Jumia Nigeria</h3>
            <p className="text-xs text-slate-500">Search by product name or category. VISBUY finds public Jumia listings, imports the product details, assigns a category and copies each product image into Cloudflare R2. No product links to copy and paste.</p>
            <input value={jumiaSearchQuery} onChange={(event) => setJumiaSearchQuery(event.target.value)} placeholder="What do you want to import? e.g. iPhone 15, Hisense TV, laptops" className="w-full min-w-0 px-3 py-3 rounded-xl border border-slate-200 text-sm"/>
            <div className="grid grid-cols-2 gap-2">
              <label className="min-w-0 text-xs text-slate-600">Save products under
                <select value={jumiaCategory} onChange={(event) => setJumiaCategory(event.target.value)} className="mt-1 w-full min-w-0 px-2 py-2.5 rounded-xl border border-slate-200 bg-white text-sm">
                  <option>Auto-detect</option>
                  <option>Phones & Tablets</option><option>Computers & Laptops</option><option>Electronics & Audio</option><option>Home Appliances</option><option>Furniture</option><option>Fashion & Shoes</option><option>Beauty & Care</option><option>Groceries</option><option>Baby Products</option><option>Sports & Fitness</option>
                </select>
              </label>
              <label className="min-w-0 text-xs text-slate-600">Products per batch
                <select value={jumiaImportLimit} onChange={(event) => setJumiaImportLimit(Number(event.target.value))} className="mt-1 w-full min-w-0 px-2 py-2.5 rounded-xl border border-slate-200 bg-white text-sm">
                  <option value={10}>10 products</option><option value={25}>25 products</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end"><button onClick={importJumiaProduct} disabled={isImportingJumia || !jumiaSearchQuery.trim()} className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#0047FF] text-white text-sm font-semibold disabled:opacity-60">{isImportingJumia ? 'Finding and importing…' : 'Find & import from Jumia'}</button></div>
            <p className="text-[11px] text-slate-400">Imports up to the selected number of results per search. Repeat with another product name or category to build the catalogue. Jumia availability and anti-bot restrictions may affect individual results.</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
            {productList.map((prod) => (
              <div key={prod.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <img src={prod.images[0]} alt="" className="w-12 h-12 rounded-lg object-cover bg-slate-100" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{prod.name}</div>
                    <div className="text-slate-500">{prod.category} · Brand: {prod.brand}</div>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div className="font-bold font-mono text-slate-900">{formatPrice(prod.basePriceUSD)}</div>
                    <span className="text-[11px] text-slate-500">Stock: {prod.stockCount} units</span>
                  </div>

                  <label className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold cursor-pointer">
                    {uploadingProductId === prod.id ? 'Uploading…' : 'Change photo'}
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" disabled={uploadingProductId === prod.id} onChange={(event) => { void handleProductImageUpload(prod, event.target.files?.[0]); event.currentTarget.value = ''; }} />
                  </label>
                  <button
                    onClick={() => {
                      const newStock = prod.stockCount + 10;
                      const updatedProduct = { ...prod, stockCount: newStock };
                      setProductList((prev) => prev.map((p) => (p.id === prod.id ? updatedProduct : p)));
                      void setDoc(doc(db, 'products', prod.id), updatedProduct, { merge: true }).catch((error) => window.alert(error instanceof Error ? error.message : 'Could not save stock update.'));
                      addNotification('Stock Restocked', `Added 10 units to ${prod.name}`, 'order');
                    }}
                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
                    title="Restock +10"
                  >
                    +10 Stock
                  </button>
                </div>
              </div>
            ))}
          </div>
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
          {osusuApplications.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No Osusu identity applications have been submitted.</p> : osusuApplications.map(app => <div key={app.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"><div><div className="font-bold text-slate-900">{app.applicantName || app.email}</div><div className="text-xs text-slate-500">{app.email} · {app.groupTitle} · Slot #{app.position}</div><div className="text-xs text-slate-500 mt-1">Submitted: {app.submittedAt ? new Date(app.submittedAt).toLocaleString() : '—'}</div><span className="text-xs font-semibold">{app.status}</span></div><div className="flex flex-wrap gap-2"><button onClick={() => void viewOsusuIdCard(app)} className="px-3 py-2 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold">View ID card</button>{app.status === 'PENDING' && <><button onClick={() => void updateOsusuApplicationStatus(app,'APPROVED')} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Approve</button><button onClick={() => void updateOsusuApplicationStatus(app,'REJECTED')} className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">Reject</button></>}</div></div>)}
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
