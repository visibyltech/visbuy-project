import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, signOut } from 'firebase/auth';
import { auth, db } from '../firebase';
import { doc, setDoc } from 'firebase/firestore';
import { useVisbuy } from '../context/VisbuyContext';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import {
  User,
  Package,
  Clock,
  PiggyBank,
  Users2,
  Home,
  MapPin,
  Bell,
  ShieldCheck,
  CreditCard,
  ChevronRight,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Truck,
  ExternalLink,
  Eye,
  EyeOff,
} from 'lucide-react';

export const CustomerDashboardView: React.FC = () => {
  const {
    currentCountry,
    formatPrice,
    orders,
    osusuGroups,
    saveToBuyPlans,
    bnplPlans,
    rentSavingsTargets,
    payBnplInstallment,
    notifications,
    setIsCountryModalOpen,
    setActiveView,
    openPaymentModal,
    cancelOrder,
  } = useVisbuy();
  const nigeriaExchangeRate = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;

  const [verifiedPayments, setVerifiedPayments] = useState<Array<Record<string, any>>>([]);
  const [customerSaveToBuyPlans, setCustomerSaveToBuyPlans] = useState<Array<Record<string, any>> | null>(null);
  const [savingsHistoryError, setSavingsHistoryError] = useState('');
  const dashboardSaveToBuyPlans = customerSaveToBuyPlans ?? saveToBuyPlans;
  useEffect(() => {
    let requestVersion = 0;
    const stopAuth = onAuthStateChanged(auth, (user) => {
      const version = ++requestVersion;
      if (!user) {
        setVerifiedPayments([]);
        setCustomerSaveToBuyPlans(null);
        setSavingsHistoryError('');
        return;
      }
      setSavingsHistoryError('');
      void user.getIdToken().then((token) => fetch('/api/customer/save-to-buy', {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }
      })).then(async (response) => {
        const contentType = response.headers.get('content-type') || '';
        const payload = contentType.includes('application/json') ? await response.json() : {};
        if (!response.ok) throw new Error(payload.error || 'Could not load your verified Pay Small Small history.');
        return payload;
      }).then((payload) => {
        if (version !== requestVersion) return;
        setCustomerSaveToBuyPlans(Array.isArray(payload.plans) ? payload.plans : []);
        setVerifiedPayments(Array.isArray(payload.payments) ? payload.payments : []);
      }).catch((error) => {
        if (version !== requestVersion) return;
        console.error('VISBUY customer savings history failed to load:', error);
        setSavingsHistoryError(error instanceof Error ? error.message : 'Could not load your savings history.');
      });
    });
    return () => { requestVersion++; stopAuth(); };
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState(auth.currentUser);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  useEffect(() => onAuthStateChanged(auth, (user) => {
    // Reserved example.com identities are test accounts, not real VISBUY customers.
    if (user?.email?.toLowerCase().endsWith('@example.com')) {
      void signOut(auth);
      setCurrentUser(null);
      setAuthReady(true);
      return;
    }
    setCurrentUser(user);
    setAuthReady(true);
  }), []);
  const submitAuth = async (event: React.FormEvent) => {
    event.preventDefault(); setAuthError(''); setAuthBusy(true);
    try {
      if (authMode === 'signup') {
        if (!authName.trim()) throw new Error('Enter your full name.');
        const credential = await createUserWithEmailAndPassword(auth, authEmail.trim(), authPassword);
        await updateProfile(credential.user, { displayName: authName.trim() });
        await setDoc(doc(db, 'users', credential.user.uid), { uid: credential.user.uid, email: credential.user.email || authEmail.trim(), displayName: authName.trim(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, { merge: true });
      } else {
        const credential = await signInWithEmailAndPassword(auth, authEmail.trim(), authPassword);
        await setDoc(doc(db, 'users', credential.user.uid), { uid: credential.user.uid, email: credential.user.email || authEmail.trim(), displayName: credential.user.displayName || '', createdAt: credential.user.metadata.creationTime || new Date().toISOString(), updatedAt: new Date().toISOString() }, { merge: true });
      }
      if (sessionStorage.getItem('visbuy-checkout-return') === '1') {
        sessionStorage.removeItem('visbuy-checkout-return');
        window.history.replaceState({ ...(window.history.state || {}), visbuyView: 'checkout' }, '', window.location.href);
        setActiveView('checkout');
      }
    } catch (error) { setAuthError(error instanceof Error ? error.message : 'Authentication failed.'); }
    finally { setAuthBusy(false); }
  };

  const [cancellingOrderId, setCancellingOrderId] = useState('');
  const [orderActionError, setOrderActionError] = useState('');
  const [activeTab, setActiveTab] = useState<
    'orders' | 'osusu' | 'save' | 'bnpl' | 'rent' | 'addresses'
  >('orders');

  if (!authReady) return <div className="max-w-xl mx-auto p-10 text-center text-slate-500">Loading your VISBUY account…</div>;
  if (!currentUser) return (
    <div className="max-w-md mx-auto px-4 py-12">
      <form onSubmit={submitAuth} className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
        <div className="text-center space-y-2"><div className="text-2xl font-extrabold text-slate-900">Your VISBUY Account</div><p className="text-sm text-slate-500">Sign in to view orders, Osusu applications and your savings.</p></div>
        {authMode === 'signup' && <input required value={authName} onChange={e => setAuthName(e.target.value)} placeholder="Full name" className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm" />}
        <input required type="email" value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="Email address" className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm" />
        <div className="relative">
          <input required minLength={6} type={showAuthPassword ? 'text' : 'password'} value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder="Password (at least 6 characters)" autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'} className="w-full px-4 py-3 pr-12 rounded-xl border border-slate-200 text-sm" />
          <button type="button" onClick={() => setShowAuthPassword(value => !value)} aria-label={showAuthPassword ? 'Hide password' : 'Show password'} aria-pressed={showAuthPassword} className="absolute inset-y-0 right-0 px-4 flex items-center justify-center text-slate-500 hover:text-[#0047FF]">
            {showAuthPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        </div>
        {authError && <p role="alert" className="text-sm text-red-600">{authError}</p>}
        <button disabled={authBusy} className="w-full rounded-xl bg-[#0047FF] text-white py-3 font-semibold disabled:opacity-60">{authBusy ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'}</button>
        <button type="button" onClick={() => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); setAuthError(''); }} className="w-full py-2 text-sm font-semibold text-[#0047FF]">{authMode === 'signin' ? 'New to VISBUY? Create an account' : 'Already registered? Sign in'}</button>
      </form>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10 space-y-8">
      {/* Account Profile Header */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-blue-100 text-[#0047FF] flex items-center justify-center font-bold text-2xl font-display shrink-0">
            {(currentUser.displayName || currentUser.email || 'V').slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 font-display">
                {currentUser.displayName || 'VISBUY Member'}
              </h1>
              {currentUser.emailVerified && <span className="text-xs bg-emerald-100 text-emerald-800 font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" />Email verified</span>}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentUser.email || ''} · Country: {currentCountry.name} {currentCountry.flag}
            </p>
          </div>
        </div>

        {/* Quick Balance Cards */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full md:w-auto md:min-w-[280px]">
          <div className="min-w-0 p-2.5 sm:p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <PiggyBank className="w-3.5 h-3.5 text-emerald-600" />
              <span>Save & Rent Vaults</span>
            </div>
            <div className="text-sm sm:text-lg font-extrabold text-emerald-800 font-mono mt-0.5 break-words">
              {formatPrice(
                rentSavingsTargets.reduce((s, t) => s + t.savedAmountUSD, 0) +
                  dashboardSaveToBuyPlans.reduce((s, p) => s + p.totalDepositedUSD, 0)
              )}
            </div>
          </div>

          <button
            onClick={() => setIsCountryModalOpen(true)}
            className="min-w-0 p-2.5 sm:p-3.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-2xl text-left transition-colors cursor-pointer"
          >
            <div className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-tight">Country Preference</div>
            <div className="text-xs font-bold text-slate-900 mt-0.5 flex items-center gap-1">
              <span>{currentCountry.flag}</span>
              <span>{currentCountry.currencyCode}</span>
            </div>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 text-xs font-semibold">
        <button
          onClick={() => setActiveTab('orders')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'orders'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Orders & Tracking ({orders.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('osusu')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'osusu'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Users2 className="w-4 h-4" />
          <span>My Osusu Circles</span>
        </button>

        <button
          onClick={() => setActiveTab('save')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'save'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <PiggyBank className="w-4 h-4" />
          <span>Pay Small Small ({dashboardSaveToBuyPlans.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('bnpl')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'bnpl'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>BNPL Installments ({bnplPlans.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('rent')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'rent'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Rent Savings ({rentSavingsTargets.length})</span>
        </button>



        <button
          onClick={() => setActiveTab('addresses')}
          className={`py-2 px-3.5 rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
            activeTab === 'addresses'
              ? 'bg-[#0047FF] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <MapPin className="w-4 h-4" />
          <span>Addresses & Settings</span>
        </button>
      </div>

      {/* TAB 1: ORDERS & TRACKING */}
      {activeTab === 'orders' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Orders & Live Logistics</h2>
            <button
              onClick={() => setActiveView('marketplace')}
              className="text-xs font-semibold text-[#0047FF] hover:underline"
            >
              Shop More Items
            </button>
          </div>

          <div className="space-y-4">
            {orders.map((order) => (
              <div key={order.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 font-mono text-sm">{order.orderNumber}</span>
                      <span className="text-xs text-slate-400">· Placed on {order.date}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Tracking: <strong className="font-mono text-[#0047FF]">{order.trackingNumber}</strong> · Expected: {order.estimatedDeliveryDate}
                    </div>
                    {(() => {
                      const placedAt = Date.parse(String((order as any).createdAt || ''));
                      const canCancel = Number.isFinite(placedAt) && Date.now() - placedAt <= 24 * 60 * 60 * 1000
                        && !['CANCELLED', 'DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.deliveryStatus);
                      return canCancel ? <button type="button" disabled={cancellingOrderId === order.id} onClick={async () => {
                        if (!window.confirm('Cancel this order? This is available only within 24 hours of placing the order.')) return;
                        setCancellingOrderId(order.id); setOrderActionError('');
                        try { await cancelOrder(order.id); } catch (error) { setOrderActionError(error instanceof Error ? error.message : 'Could not cancel order.'); }
                        finally { setCancellingOrderId(''); }
                      }} className="mt-2 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50">{cancellingOrderId === order.id ? 'Cancelling…' : 'Cancel order (24-hour window)'}</button> : null;
                    })()}
                    {orderActionError && <p role="alert" className="mt-1 text-xs text-red-600">{orderActionError}</p>}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider bg-blue-100 text-[#0047FF] px-2.5 py-1 rounded-lg">
                      {order.deliveryStatus.replace('_', ' ')}
                    </span>
                    <span className="font-extrabold text-slate-900 font-mono text-base">
                      {formatPrice(order.totalUSD)}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {/* Items */}
                  <div className="space-y-3">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-3">
                          <img
                            src={item.product.images[0]}
                            alt={item.product.name}
                            className="w-12 h-12 rounded-lg object-cover bg-slate-100"
                          />
                          <div>
                            <div className="font-bold text-slate-900">{item.product.name}</div>
                            <div className="text-slate-500">
                              Qty: {item.quantity} · Payment Mode: {item.selectedPaymentMode}
                            </div>
                          </div>
                        </div>
                        <span className="font-bold font-mono text-slate-900">
                          {formatPrice(item.product.basePriceUSD * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Delivery Timeline Tracker */}
                  <div className="pt-4 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-bold text-slate-800">Carrier Milestone Status:</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      {order.timeline.map((t, i) => (
                        <div
                          key={i}
                          className={`p-2.5 rounded-xl border ${
                            t.isDone
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          <div className="font-bold flex items-center gap-1">
                            {t.isDone ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <span>{i + 1}.</span>}
                            <span>{t.title}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{t.time}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: MY OSUSU CIRCLES */}
      {activeTab === 'osusu' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">My Osusu Memberships</h2>
            <button
              onClick={() => setActiveView('osusu-hub')}
              className="px-4 py-2 bg-[#0047FF] text-white rounded-xl text-xs font-semibold hover:bg-[#0036cc] transition-colors"
            >
              Browse All Circles
            </button>
          </div>

          <div className="space-y-4">
            {osusuGroups
              .filter((g) => g.members.some((m) => m.userId === 'current-user'))
              .map((group) => {
                const myMember = group.members.find((m) => m.userId === 'current-user');
                return (
                  <div key={group.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={group.productImage}
                          alt={group.productName}
                          className="w-14 h-14 rounded-xl object-cover bg-slate-100"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-bold text-slate-900 font-display">{group.title}</h3>
                            <span className="text-xs bg-blue-100 text-[#0047FF] font-semibold px-2 py-0.5 rounded font-mono">
                              My Slot: #{myMember?.allocationPosition}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">{group.productName}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                          Status: {group.status}
                        </span>
                        <button
                          onClick={() => setActiveView('osusu-hub')}
                          className="px-3 py-1.5 bg-[#0047FF] text-white rounded-lg text-xs font-semibold hover:bg-[#0036cc] transition-colors"
                        >
                          View Group
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* TAB 3: SAVE TO BUY VAULTS */}
      {activeTab === 'save' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Pay Small Small Target Vaults</h2>
            <button
              onClick={() => setActiveView('save-to-buy')}
              className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700 transition-colors"
            >
              Open Pay Small Small Hub
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {dashboardSaveToBuyPlans.map((plan) => {
              const pct = Math.round((plan.totalDepositedUSD / plan.totalAmountUSD) * 100);
              return (
                <div key={plan.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={plan.productImage}
                      alt={plan.productName}
                      className="w-14 h-14 rounded-xl object-cover bg-slate-100"
                    />
                    <div>
                      <h4 className="font-bold text-slate-900 text-xs font-display">{plan.productName}</h4>
                      <p className="text-xs text-slate-500">
                        Saved: {formatPrice(plan.totalDepositedUSD)} / {formatPrice(plan.totalAmountUSD)}
                      </p>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-xs text-slate-500 pt-1">
                    <span>{pct}% Completed</span>
                    <button
                      onClick={() => {
                        const remainingUSD = Math.max(0, plan.totalAmountUSD - plan.totalDepositedUSD);
                        const depositAmountUSD = Math.min(remainingUSD, 1000 / nigeriaExchangeRate);
                        if (depositAmountUSD <= 0) return;
                        const frequency = plan.frequency || 'daily';
                        const depositNgn = Math.round(depositAmountUSD * nigeriaExchangeRate);
                        openPaymentModal(
                          `Pay Small Small contribution: ${plan.productName}`,
                          depositAmountUSD,
                          `Pay Small Small ${frequency} contribution`,
                          () => {},
                          {
                            cartItems: [{ productId: plan.productId, quantity: 1 }],
                            countryCode: currentCountry.code,
                            deliveryMethod: 'DOORSTEP_EXPRESS',
                            paymentMode: 'saveToBuy',
                            saveContributionNgn: depositNgn,
                            saveFrequency: frequency,
                            saveToBuyPlanId: plan.id,
                          }
                        );
                      }}
                      className="text-[#0047FF] font-semibold hover:underline"
                    >
                      Make Deposit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-slate-900">Verified payment history</h3>
              <span className="text-xs text-slate-500">{verifiedPayments.length} contributions</span>
            </div>
            {savingsHistoryError
              ? <p role="alert" className="text-sm text-red-600">{savingsHistoryError}</p>
              : verifiedPayments.length === 0
                ? <p className="text-sm text-slate-500">Your confirmed Pay Small Small payments will appear here.</p>
                : verifiedPayments.map(payment => (
                <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">Pay Small Small contribution</p>
                    <p className="text-xs text-slate-500">{payment.provider?.toUpperCase() || 'PAYMENT'} · {payment.paidAt || payment.verifiedAt || 'Confirmed'}</p>
                    <p className="text-[10px] text-slate-400 break-all">Ref: {payment.reference || payment.id}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-emerald-700">₦{Number(payment.amountNgn ?? Number(payment.amountKobo || 0) / 100).toLocaleString('en-NG')}</p>
                    <p className="text-xs font-semibold text-emerald-700">Successful</p>
                  </div>
                </div>
              ))}
          </section>
        </div>
      )}

      {/* TAB 4: BNPL INSTALLMENTS */}
      {activeTab === 'bnpl' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Active Buy Now, Pay Later Plans</h2>
          </div>

          <div className="space-y-4">
            {bnplPlans.map((plan) => (
              <div key={plan.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                      Order: {plan.orderId}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 font-display mt-1">{plan.productName}</h3>
                    <p className="text-xs text-slate-500">
                      Total: {formatPrice(plan.totalAmountUSD)} · Remaining: {formatPrice(plan.remainingAmountUSD)}
                    </p>
                  </div>
                  <span className="text-xs font-bold bg-indigo-100 text-indigo-800 px-2.5 py-1 rounded-lg">
                    {plan.status}
                  </span>
                </div>

                {/* Installments table */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800">Repayment Schedule:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {plan.installments.map((inst) => (
                      <div
                        key={inst.id}
                        className={`p-3 rounded-xl border text-xs flex flex-col justify-between space-y-2 ${
                          inst.status === 'PAID'
                            ? 'bg-emerald-50 border-emerald-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800">Installment #{inst.number}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
                              inst.status === 'PAID' ? 'bg-emerald-200 text-emerald-800' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {inst.status}
                          </span>
                        </div>
                        <div className="font-extrabold text-slate-900 font-mono">{formatPrice(inst.amountUSD)}</div>
                        <div className="text-[10px] text-slate-400">Due: {inst.dueDate}</div>

                        {inst.status !== 'PAID' && (
                          <button
                            onClick={() => {
                              openPaymentModal(
                                `BNPL Installment #${inst.number}`,
                                inst.amountUSD,
                                `Installment #${inst.number} Repayment`,
                                () => payBnplInstallment(plan.id, inst.id)
                              );
                            }}
                            className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors mt-1"
                          >
                            Pay Now
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: RENT SAVINGS */}
      {activeTab === 'rent' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 font-display">Urban Rent Savings Vaults</h2>
            <button
              onClick={() => setActiveView('rent-savings')}
              className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold hover:bg-indigo-700 transition-colors"
            >
              Open Rent Planner
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rentSavingsTargets.map((target) => (
              <div key={target.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm font-display">{target.title}</h4>
                    <p className="text-xs text-slate-500">
                      City: {target.city} · Frequency: {target.frequency}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold text-indigo-700">
                    {formatPrice(target.savedAmountUSD)}
                  </span>
                </div>
                <div className="text-xs text-slate-600">Target Goal: {formatPrice(target.targetAmountUSD)}</div>
                <button
                  onClick={() => setActiveView('rent-savings')}
                  className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-colors"
                >
                  Manage Vault & Top Up
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'addresses' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900 font-display">Saved Delivery Addresses</h3>
            <p className="text-sm text-slate-500">No saved delivery addresses yet. Your address details will be collected securely when you place an order.</p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900 font-display">Pan-African Localization Settings</h3>
            <p className="text-xs text-slate-500">
              Change your active country, currency symbol, and payment gateway profiles.
            </p>
            <button
              onClick={() => setIsCountryModalOpen(true)}
              className="px-4 py-2.5 bg-[#0047FF] text-white rounded-xl text-xs font-semibold hover:bg-[#0036cc] transition-colors"
            >
              Switch Active African Country & Currency ({currentCountry.name} - {currentCountry.currencyCode})
            </button>
          </div>
        </div>
      )}

      <div className="flex justify-end"><button onClick={() => signOut(auth)} className="text-sm font-semibold text-red-600 hover:underline">Sign out of VISBUY</button></div>

    </div>
  );
};
