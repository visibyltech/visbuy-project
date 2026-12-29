import React, { useEffect, useRef, useState } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { useVisbuy } from '../context/VisbuyContext';
import { auth } from '../firebase';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import { X, ShieldCheck, CreditCard, Loader2, ArrowRight, ExternalLink } from 'lucide-react';

export const PaymentModal: React.FC = () => {
  const { paymentModal, closePaymentModal, currentCountry, formatPrice, activeView } = useVisbuy();
  const checkoutPopup = useRef<Window | null>(null);
  const gateway = paymentModal.paymentContext?.gateway === 'flutterwave' ? 'Flutterwave' : 'Paystack';
  const gatewayPath = gateway.toLowerCase();
  const [isProcessing, setIsProcessing] = useState(false);
  const [authorizationUrl, setAuthorizationUrl] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'success' | 'cancelled'>('idle');
  const postApi = async (path: string, body: Record<string, unknown>, token: string) => {
    // All customer-facing payment requests must use VISBUY's official live domain.
    const url = (Capacitor.isNativePlatform() ? 'https://shop.visibyltechnologies.biz' : '') + path;
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    if (Capacitor.isNativePlatform()) {
      const response = await CapacitorHttp.post({ url, headers, data: body, responseType: 'json' });
      return { ok: response.status >= 200 && response.status < 300, status: response.status, text: async () => typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? {}) };
    }
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  };

  const nigeriaExchangeRate = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;
  const formattedAmount = `₦${Math.round(paymentModal.amountUSD * nigeriaExchangeRate).toLocaleString('en-NG')}`;
  const initializePayment = async () => {
    setError('');
    setCancelled(false);
    setPaymentStatus('pending');
    const user = auth.currentUser;
    if (!user) { setError('Please sign in before making payment.'); return; }
    const email = user.email;
    if (!email) { setError(`Your account needs an email address for ${gateway} checkout.`); return; }
    // Open a blank tab synchronously from the user's tap so mobile popup blockers allow the later payment-provider redirect.
    const popup = Capacitor.isNativePlatform() ? null : window.open('about:blank', `visbuy-${gatewayPath}-checkout`, 'popup,width=520,height=760');
    checkoutPopup.current = popup;
    setIsProcessing(true);
    try {
      const token = await user.getIdToken();
      const response = await postApi(`/api/payments/${gatewayPath}/initialize`, { amountNgn: Math.round(paymentModal.amountUSD * nigeriaExchangeRate), email, paymentContext: { ...paymentModal.paymentContext, affiliateCode: localStorage.getItem('visbuy-affiliate-code') || undefined, returnTo: activeView } }, token);
      const responseText = await response.text();
      let result: any;
      try { result = JSON.parse(responseText); } catch {
        throw new Error(`${gateway} endpoint returned HTTP ${response.status} without JSON: ${responseText.slice(0, 180).replace(/<[^>]*>/g, ' ').trim() || 'The payment route is unavailable.'}`);
      }
      if (!response.ok || !result.authorizationUrl || !result.reference) throw new Error(result.error || `${gateway} could not start this payment.`);
      let hostedCheckout: URL;
      try { hostedCheckout = new URL(String(result.authorizationUrl)); } catch { throw new Error(`${gateway} returned an invalid checkout address. No payment was started.`); }
      const allowedCheckoutHost = gatewayPath === 'paystack'
        ? hostedCheckout.hostname === 'checkout.paystack.com'
        : hostedCheckout.hostname === 'checkout.flutterwave.com';
      if (hostedCheckout.protocol !== 'https:' || !allowedCheckoutHost) {
        throw new Error(`${gateway} did not return its official secure checkout page. Please try again or contact VISBUY support.`);
      }
      setAuthorizationUrl(hostedCheckout.toString());
      setReference(result.reference);
      setPaymentStatus('pending');
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: result.authorizationUrl });
      } else if (popup) popup.location.href = result.authorizationUrl;
      else setError('Your browser blocked the payment tab. Tap Open checkout below to continue.');
    } catch (e) {
      setPaymentStatus('idle');
      if (popup && !popup.closed) popup.close();
      setError(e instanceof Error ? e.message : 'Payment initialization failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const verifyPayment = async (browserClosed = false, transactionId?: string) => {
    const user = auth.currentUser;
    if (!user || !reference) return;
    setIsProcessing(true); setError('');
    try {
      const token = await user.getIdToken();
      const response = await postApi(`/api/payments/${gatewayPath}/verify`, { reference }, token);
      const responseText = await response.text();
      let result: any;
      try { result = JSON.parse(responseText); } catch {
        throw new Error(`${gateway} verification returned HTTP ${response.status} without JSON: ${responseText.slice(0, 180).replace(/<[^>]*>/g, ' ').trim() || 'The verification route is unavailable.'}`);
      }
      if (!response.ok || !result.success) throw new Error(result.error || `${gateway} has not confirmed this payment yet.`);
      setPaymentStatus('success');
      paymentModal.onSuccess({ reference, amountNgn: Number(result.amountNgn) });
      closePaymentModal();
    } catch (e) {
      if (browserClosed) {
        setCancelled(true);
        setPaymentStatus('cancelled');
        setError(gateway + ' checkout was closed before a successful payment was confirmed. Your payment was not marked as paid. You can start a new payment when ready.');
      } else {
        setError(e instanceof Error ? e.message : 'Could not verify payment.');
      }
    } finally { setIsProcessing(false); }
  };

  useEffect(() => {
    if (paymentModal.isOpen) { setAuthorizationUrl(''); setReference(''); setError(''); setCancelled(false); setPaymentStatus('idle'); }
  }, [paymentModal.isOpen]);

  useEffect(() => {
    if (!reference || !authorizationUrl || Capacitor.isNativePlatform()) return;
    let active = true;
    let timer: number | undefined;
    const pollPaymentStatus = async () => {
      if (!active || paymentStatus === 'success' || paymentStatus === 'cancelled') return;
      try {
        const user = auth.currentUser;
        if (!user) return;
        const token = await user.getIdToken();
        const response = await postApi('/api/payments/' + gatewayPath + '/verify', { reference }, token);
        const result: any = await response.json();
        if (response.ok && result.success) {
          setPaymentStatus('success');
          paymentModal.onSuccess({ reference, amountNgn: Number(result.amountNgn) });
          closePaymentModal();
          if (checkoutPopup.current && !checkoutPopup.current.closed) checkoutPopup.current.close();
          return;
        }
      } catch { /* Retry while hosted payment is open. */ }
      if (active) timer = window.setTimeout(pollPaymentStatus, 2500);
    };
    timer = window.setTimeout(pollPaymentStatus, 1800);
    return () => { active = false; if (timer) window.clearTimeout(timer); };
  }, [reference, authorizationUrl, gatewayPath, paymentStatus]);

  useEffect(() => {
    const onPaymentReturn = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'visbuy-payment-return') return;
      if (event.data?.provider !== gatewayPath) return;
      const returnedReference = String(event.data?.reference || '');
      if (!reference || (returnedReference && returnedReference !== reference)) return;
      void verifyPayment(false, String(event.data?.transactionId || '') || undefined);
    };
    window.addEventListener('message', onPaymentReturn);
    return () => window.removeEventListener('message', onPaymentReturn);
  }, [reference, gatewayPath]);

  useEffect(() => {
    if (!reference || !Capacitor.isNativePlatform()) return;
    let active = true;
    let listener: { remove: () => Promise<void> } | undefined;
    void Browser.addListener('browserFinished', () => {
      if (active) void verifyPayment(true);
    }).then((handle) => { listener = handle; if (!active) void handle.remove(); });
    return () => { active = false; void listener?.remove(); };
  }, [reference]);

  if (!paymentModal.isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#0047FF] text-white px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-3"><CreditCard className="w-8 h-8"/><div><div className="font-bold">VISBUY Secure Checkout</div><p className="text-xs text-blue-100">{paymentModal.paymentModeLabel}</p></div></div>
          <button onClick={closePaymentModal} className="p-2 rounded-lg hover:bg-white/10"><X className="w-5 h-5"/></button>
        </div>
        <div className="bg-blue-50 px-6 py-4 border-b border-blue-100 flex justify-between items-center">
          <div><div className="text-xs text-slate-500">Total payable (NGN charge)</div><div className="text-2xl font-extrabold text-[#0047FF]">{formattedAmount}</div></div>
          <span className="text-xs font-semibold text-slate-500">{gateway}</span>
        </div>
        <div className="p-6 space-y-5">
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="font-semibold text-slate-900">Secure payment through {gateway}</div>
            <p className="text-sm text-slate-600">VISBUY opens {gateway}'s secure hosted checkout. Enter payment details only on {gateway}, never on this website.</p>
          </div>
          {error && <div className="rounded-lg bg-red-50 text-red-700 text-sm p-3">{error}</div>}
          {!reference ? (
            <button onClick={initializePayment} disabled={isProcessing} className="w-full py-3.5 px-4 bg-[#0047FF] text-white font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50">
              {isProcessing ? <Loader2 className="w-5 h-5 animate-spin"/> : <><span>Continue to {gateway}</span><ArrowRight className="w-4 h-4"/></>}
            </button>
          ) : paymentStatus === 'success' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center"><div className="font-bold text-emerald-900">Payment successful</div><p className="mt-1 text-sm text-emerald-800">Your payment has been verified automatically.</p></div>
          ) : cancelled ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center">
                <div className="font-bold text-amber-900">Payment cancelled</div>
                <p className="mt-1 text-sm text-amber-800">No payment has been confirmed. Your order will not be marked as paid.</p>
              </div>
              <button onClick={() => { setCancelled(false); setError(''); setReference(''); setAuthorizationUrl(''); }} className="w-full py-3.5 bg-[#0047FF] text-white rounded-xl font-semibold">Try payment again</button>
            </div>
          ) : (
            <div className="space-y-3">
              <button onClick={() => { if (Capacitor.isNativePlatform()) void Browser.open({ url: authorizationUrl }); else checkoutPopup.current = window.open(authorizationUrl, `visbuy-${gatewayPath}-checkout`, 'popup,width=520,height=760'); }} className="w-full py-3 bg-slate-100 text-slate-800 rounded-xl font-semibold flex justify-center items-center gap-2"><ExternalLink className="w-4 h-4"/>Open {gateway} Checkout</button>
              <div className="w-full py-3.5 bg-blue-50 text-blue-800 rounded-xl font-semibold text-center">{isProcessing ? 'Checking payment securely…' : 'Waiting for payment confirmation automatically'}</div>
              <p className="text-xs text-slate-500 text-center">Payment status is checked automatically with {gateway}. Do not pay twice. If you cancel, close the checkout window and VISBUY will show the cancelled state.</p>
            </div>
          )}
          {currentCountry.code !== 'NG' && <p className="text-xs text-amber-700">Your card will be charged in Nigerian Naira. International card acceptance depends on the selected provider's account approval and supported payment methods.</p>}
          <div className="flex justify-center items-center gap-2 text-xs text-slate-400"><ShieldCheck className="w-4 h-4 text-emerald-600"/>Payment confirmation is checked directly with {gateway}.</div>
        </div>
      </div>
    </div>
  );
};
