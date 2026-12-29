import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { auth } from '../firebase';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import type { PaymentMode } from '../types/visbuy';
import { useVisbuy } from '../context/VisbuyContext';
import {
  ShieldCheck,
  CheckCircle2,
  Truck,
  MapPin,
  CreditCard,
  Building2,
  Smartphone,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Lock,
} from 'lucide-react';

export const CheckoutView: React.FC = () => {
  const {
    cart,
    cartTotalUSD,
    currentCountry,
    formatPrice,
    toLocalAmount,
    placeOrder,
    openPaymentModal,
    createBnplPlan,
    setActiveView,
  } = useVisbuy();

  const [authResolved, setAuthResolved] = useState(Boolean(auth.currentUser));
  useEffect(() => onAuthStateChanged(auth, () => setAuthResolved(true)), []);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedPaymentMode, setSelectedPaymentMode] = useState<PaymentMode>(cart[0]?.selectedPaymentMode || 'payNow');
  const [checkoutMethod, setCheckoutMethod] = useState<'paystack' | 'flutterwave' | 'bankTransfer'>('paystack');
  const [bankReceipt, setBankReceipt] = useState<File | null>(null);
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [credPalLoading, setCredPalLoading] = useState(false);
  const [accountCopied, setAccountCopied] = useState(false);
  const [deliveryFeeNgn, setDeliveryFeeNgn] = useState(9000);
  const [saveContributionChoice, setSaveContributionChoice] = useState<'1000' | '2000' | '5000' | '10000' | 'custom'>('1000');
  const [customSaveContributionNgn, setCustomSaveContributionNgn] = useState('');
  const [selectedSaveFrequency, setSelectedSaveFrequency] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  useEffect(() => onSnapshot(doc(db, 'platformSettings', 'delivery'), (snapshot) => setDeliveryFeeNgn(Math.max(0, Number(snapshot.data()?.nigeriaDeliveryFeeNgn ?? 9000))), (error) => console.error('VISBUY delivery settings could not be loaded:', error)), []);

  // Address form
  const [customerName, setCustomerName] = useState(auth.currentUser?.displayName || '');
  const [customerEmail, setCustomerEmail] = useState(auth.currentUser?.email || '');
  const [customerPhone, setCustomerPhone] = useState(auth.currentUser?.phoneNumber || '');
  const [stateRegion, setStateRegion] = useState('');
  const [city, setCity] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [landmark, setLandmark] = useState('');

  // Delivery method
  const [deliveryMethod, setDeliveryMethod] = useState<'DOORSTEP_EXPRESS' | 'HUB_PICKUP'>('DOORSTEP_EXPRESS');

  // Payment gateway
  const paymentGateway = checkoutMethod === 'bankTransfer' ? 'Direct Bank Transfer' : checkoutMethod === 'flutterwave' ? 'Flutterwave' : 'Paystack';

  // Apply rewards credit checkbox

  const nigeriaExchangeRate = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;
  const shippingCostUSD = deliveryMethod === 'DOORSTEP_EXPRESS' ? (currentCountry.code === 'NG' ? deliveryFeeNgn / nigeriaExchangeRate : currentCountry.baseShippingUSD) : 0;
  const taxUSD = (cartTotalUSD * currentCountry.taxRatePercent) / 100;
  const totalPayableUSD = cartTotalUSD + shippingCostUSD + taxUSD;
  const requestedSaveContributionNgn = saveContributionChoice === 'custom' ? Number(customSaveContributionNgn) : Number(saveContributionChoice);
  const safeSaveContributionNgn = Number.isFinite(requestedSaveContributionNgn) && requestedSaveContributionNgn > 0 ? requestedSaveContributionNgn : 0;
  const firstContributionUSD = Math.min(totalPayableUSD, safeSaveContributionNgn / nigeriaExchangeRate);
  const saveFrequency = selectedSaveFrequency;
  const totalPayableNgn = Math.max(0, Math.round(totalPayableUSD * nigeriaExchangeRate));
  const plannedContributionNgn = Math.max(0, Math.round(safeSaveContributionNgn));
  const savePaymentCount = plannedContributionNgn > 0 ? Math.ceil(totalPayableNgn / plannedContributionNgn) : 0;
  const finalContributionNgn = savePaymentCount > 0
    ? totalPayableNgn - plannedContributionNgn * (savePaymentCount - 1)
    : 0;
  const estimatedDurationDays = savePaymentCount > 0
    ? (savePaymentCount - 1) * (saveFrequency === 'daily' ? 1 : saveFrequency === 'weekly' ? 7 : 30)
    : 0;
  const estimatedDurationLabel = `${savePaymentCount} payment${savePaymentCount === 1 ? '' : 's'} · about ${estimatedDurationDays} days from the first payment`;

  const handleCredPalCheckout = async () => {
    if (currentCountry.code !== 'NG' || currentCountry.currencyCode !== 'NGN' || cart.length !== 1 || cart[0].quantity !== 1) {
      window.alert('CredPal checkout currently supports one product per order in Nigeria.'); return;
    }
    const user = auth.currentUser;
    if (!user) { window.alert('Please sign in before using Buy Now, Pay Later.'); return; }
    setCredPalLoading(true);
    try {
      const item = cart[0];
      const orderId = 'ord-' + Date.now() + '-' + window.crypto.randomUUID().slice(0, 8);
      const token = await user.getIdToken();
      const response = await fetch('/api/credpal/sessions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          countryCode: 'NG', currency: 'NGN', amountNgn: totalPayableNgn, orderId,
          items: [{ productId: item.product.id, name: item.product.name, quantity: 1, unitPriceNgn: Math.round(toLocalAmount(item.product.basePriceUSD)), imageUrl: (item.product as any).imageUrl || (item.product as any).image }],
          orderData: {
            customer: { uid: user.uid, name: customerName.trim(), email: customerEmail.trim(), phone: `${currentCountry.phonePrefix} ${customerPhone}`.trim(), countryCode: 'NG', stateOrRegion: stateRegion, city, streetAddress, nearestLandmark: landmark },
            items: cart.map(cartItem => ({ ...cartItem, selectedPaymentMode: 'bnpl' })),
            subtotalUSD: cartTotalUSD, shippingCostUSD, taxUSD, totalUSD: totalPayableUSD,
            paymentMethod: 'Buy Now, Pay Later · CredPal', paymentStatus: 'PENDING', deliveryMethod
          }
        })
      });
      const responseText = await response.text(); let result: any;
      try { result = JSON.parse(responseText); } catch { throw new Error('CredPal session endpoint returned an invalid response (' + response.status + ').'); }
      if (!response.ok) throw new Error(result.error || 'Unable to start CredPal checkout.');
      if (result.checkoutUrl) { window.location.assign(result.checkoutUrl); return; }
      const loadSdk = () => new Promise<void>((resolve, reject) => {
        if ((window as any).CredPal?.checkout) { resolve(); return; }
        const existing = document.querySelector('script[data-credpal-sdk="true"]') as HTMLScriptElement | null;
        if (existing) { existing.addEventListener('load', () => resolve(), { once: true }); existing.addEventListener('error', () => reject(new Error('CredPal checkout SDK could not load.')), { once: true }); return; }
        const script = document.createElement('script'); script.src = 'https://checkout.credpal.com/checkout.js'; script.async = true; script.dataset.credpalSdk = 'true';
        script.onload = () => resolve(); script.onerror = () => reject(new Error('CredPal checkout SDK could not load.'));
        document.head.appendChild(script);
      });
      await loadSdk();
      if (!(window as any).CredPal?.checkout) throw new Error('CredPal checkout SDK did not initialize.');
      (window as any).CredPal.checkout({
        publicKey: import.meta.env.VITE_CREDPAL_TEST_PUBLIC_KEY,
        sessionId: result.sessionId, clientSecret: result.clientSecret,
        onSuccess: () => window.alert('CredPal has received your checkout. Your VISBUY order will be confirmed after secure server-side payment confirmation.'),
        onDeclined: (details: any) => window.alert(details?.reason || 'CredPal could not approve this purchase. You can choose another payment method.'),
        onClose: () => {}
      });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Unable to connect to CredPal. Please try again.');
    } finally {
      setCredPalLoading(false);
    }
  };

  const handleCompleteOrder = async () => {
    if (selectedPaymentMode === 'bnpl') {
      if (currentCountry.code !== 'NG' || cart.length !== 1 || cart[0].quantity !== 1) { window.alert('CredPal checkout currently supports one product unit per order in Nigeria.'); return; }
      void handleCredPalCheckout();
      return;
    }
    if (!customerName.trim() || !customerEmail.trim() || !customerPhone.trim() || !stateRegion.trim() || !city.trim() || !streetAddress.trim()) { window.alert('Complete your name, email, phone number, state, city and street address before checkout.'); return; }
    if (selectedPaymentMode === 'saveToBuy' && (cart.length !== 1 || cart[0].quantity !== 1)) { window.alert('Pay Small Small currently starts with one product unit per plan. Please check out one product at a time.'); return; }
    if (selectedPaymentMode === 'saveToBuy' && (!safeSaveContributionNgn || safeSaveContributionNgn < 1000)) { window.alert('Enter a valid Pay Small Small amount of at least ₦1,000.'); return; }
    if (selectedPaymentMode === 'osusu') {
      setActiveView('osusu-hub');
      return;
    }

    if (selectedPaymentMode === 'payNow' && checkoutMethod === 'bankTransfer') {
      if (currentCountry.code !== 'NG') { window.alert('Manual bank transfer is currently available for Nigerian customers only.'); return; }
      if (!bankReceipt) { window.alert('Please upload your transfer receipt after making payment.'); return; }
      if (bankReceipt.size > 5 * 1024 * 1024) { window.alert('Receipt must be 5 MB or smaller.'); return; }
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(bankReceipt.type)) { window.alert('Upload a JPG, PNG or PDF receipt.'); return; }
      const user = auth.currentUser;
      if (!user) { window.alert('Please sign in before placing your order.'); return; }
      setReceiptUploading(true);
      try {
        const orderId = `ord-${Date.now()}`;
        const token = await user.getIdToken();
        const uploadResponse = await fetch('/api/payments/bank-transfer/receipt', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': bankReceipt.type, 'X-Order-Id': orderId, 'X-File-Name': bankReceipt.name },
          body: bankReceipt,
        });
        const uploadText = await uploadResponse.text();
        let uploadResult: any;
        try { uploadResult = JSON.parse(uploadText); } catch { throw new Error(`Receipt upload returned HTTP ${uploadResponse.status}: ${uploadText.slice(0, 140).replace(/<[^>]*>/g, ' ').trim()}`); }
        if (!uploadResponse.ok || !uploadResult.key) throw new Error(uploadResult.error || 'Receipt upload failed. Please try again.');
        const receiptKey = uploadResult.key;
        placeOrder({
          id: orderId,
          customer: { name: customerName, email: customerEmail, phone: `${currentCountry.phonePrefix} ${customerPhone}`, countryCode: currentCountry.code, stateOrRegion: stateRegion, city, streetAddress, nearestLandmark: landmark },
          items: cart.map((item) => ({ ...item, selectedPaymentMode })),
          subtotalUSD: cartTotalUSD, shippingCostUSD, taxUSD,
          totalUSD: totalPayableUSD,
          paymentMethod: 'Direct Bank Transfer · Kuda Bank',
          paymentStatus: 'PENDING',
          receiptKey,
          receiptStatus: 'SUBMITTED',
          deliveryMethod,
        });
        setActiveView('order-success');
      } catch (error) {
        window.alert(error instanceof Error ? error.message : 'Receipt upload failed. Please try again.');
      } finally {
        setReceiptUploading(false);
      }
      return;
    }
    const modeDeposit = selectedPaymentMode === 'saveToBuy' ? firstContributionUSD : totalPayableUSD;

    const modeLabel = selectedPaymentMode === 'payNow' ? 'Pay Now' : 'Pay Small Small · first ' + saveFrequency + ' contribution';

    openPaymentModal(
      `${modeLabel}: ${cart.length} Item(s)`,
      modeDeposit,
      `VISBUY Checkout · ${modeLabel} via ${paymentGateway}`,
      (verifiedPayment) => {

        placeOrder({
          customer: {
            name: customerName,
            email: customerEmail,
            phone: `${currentCountry.phonePrefix} ${customerPhone}`,
            countryCode: currentCountry.code,
            stateOrRegion: stateRegion,
            city,
            streetAddress,
            nearestLandmark: landmark,
          },
          items: cart.map((item) => ({ ...item, selectedPaymentMode })),
          subtotalUSD: cartTotalUSD,
          shippingCostUSD,
          taxUSD,
          totalUSD: totalPayableUSD,
          paymentMethod: `${modeLabel} · ${paymentGateway}`,
          paymentStatus: selectedPaymentMode === 'payNow' ? 'PAID' : 'SAVINGS_ESCROW',
          paymentReference: verifiedPayment.reference,
          paymentAmountKobo: Math.round(verifiedPayment.amountNgn * 100),
          deliveryMethod,
        });
        setActiveView('order-success');
      },
      { cartItems: cart.map((item) => ({ productId: item.product.id, quantity: item.quantity })), countryCode: currentCountry.code, deliveryMethod, paymentMode: selectedPaymentMode, saveContributionNgn: selectedPaymentMode === 'saveToBuy' ? Math.round(firstContributionUSD * nigeriaExchangeRate) : undefined, saveFrequency, stateOrRegion: stateRegion, gateway: checkoutMethod === 'flutterwave' ? 'flutterwave' : 'paystack' }
    );
  };

  if (cart.length === 0) return (
    <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">Your checkout is ready</h1>
      <p className="text-sm text-slate-600">There is no product in your cart yet. Return to the store and add a product to continue.</p>
      <button type="button" onClick={() => setActiveView('marketplace')} className="rounded-xl bg-[#0047FF] px-6 py-3 font-semibold text-white">Continue shopping</button>
    </div>
  );
    if (!authResolved) return <div className="max-w-xl mx-auto p-10 text-center text-slate-500">Checking your VISBUY account…</div>;
  if (!authResolved) return <div className="max-w-xl mx-auto p-10 text-center text-slate-500">Restoring VISBUY session…</div>;

  if (!auth.currentUser) return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white border border-slate-200 rounded-3xl p-7 sm:p-9 shadow-sm text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-[#0047FF] flex items-center justify-center"><Lock className="w-7 h-7" /></div>
        <h1 className="text-2xl font-bold text-slate-900">Sign in to continue</h1>
        <p className="text-sm leading-6 text-slate-600">Create a VISBUY account or sign in before checkout. Your orders, Pay Small Small contributions and Osusu activity will then be linked to your account so you can track them anytime.</p>
        <button onClick={() => { sessionStorage.setItem('visbuy-guest-cart-v1', JSON.stringify(cart)); sessionStorage.setItem('visbuy-checkout-return', '1'); setActiveView('customer-dashboard'); }} className="w-full rounded-xl bg-[#0047FF] text-white py-3 font-semibold">Sign in / Create account</button>
        <button onClick={() => setActiveView('cart')} className="w-full rounded-xl border border-slate-200 py-3 text-sm font-semibold text-slate-700">Back to cart</button>
      </div>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10 space-y-8">
      {/* Checkout steps header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Secure Checkout</h1>
          <p className="text-xs text-slate-500">
            Adaptive Delivery & Payment for {currentCountry.name} ({currentCountry.currencyCode})
          </p>
        </div>
        <button
          onClick={() => setActiveView('cart')}
          className="text-xs font-semibold text-slate-600 hover:text-[#0047FF] flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Cart</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Multi-Step Forms */}
        <div className="lg:col-span-8 space-y-6">
          {/* STEP 1: DELIVERY ADDRESS */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-[#0047FF] text-white flex items-center justify-center font-bold text-xs">
                  1
                </div>
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Customer & Delivery Address ({currentCountry.name} {currentCountry.flag})
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Email Address (for Receipt & Updates)</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Phone Number ({currentCountry.phonePrefix})
                </label>
                <div className="flex gap-2">
                  <span className="px-3 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-600 font-mono text-xs flex items-center">
                    {currentCountry.phonePrefix}
                  </span>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">State / Region</label>
                {currentCountry.code === 'NG' ? (
                  <select required value={stateRegion} onChange={(e) => setStateRegion(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden">
                    <option value="">Select state</option>
                    {['Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River','Delta','Ebonyi','Edo','Ekiti','Enugu','Gombe','Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi','Kogi','Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto','Taraba','Yobe','Zamfara','Federal Capital Territory'].map((state) => <option key={state} value={state}>{state}</option>)}
                  </select>
                ) : <select required value={stateRegion} onChange={(e) => setStateRegion(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"><option value="">Select state / region</option>{currentCountry.majorCities.map((region) => <option key={region} value={region}>{region}</option>)}</select>}
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">City / Town</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Nearest Landmark / Popular Bus Stop</label>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="e.g. Near Total Filling Station"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Street Address</label>
                <input
                  type="text"
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-[#0047FF]/20 focus:border-[#0047FF] outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* STEP 2: DELIVERY METHOD */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-[#0047FF] text-white flex items-center justify-center font-bold text-xs">
                2
              </div>
              <h3 className="text-base font-bold text-slate-900 font-display">Delivery Option</h3>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label
                onClick={() => setDeliveryMethod('DOORSTEP_EXPRESS')}
                className={`p-4 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  deliveryMethod === 'DOORSTEP_EXPRESS'
                    ? 'border-[#0047FF] bg-blue-50/50 ring-1 ring-[#0047FF]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Truck className="w-5 h-5 text-[#0047FF] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900">VISBUY Delivery Coordination</div>
                  <div className="text-slate-500 mt-0.5">We’ll contact you to confirm the available delivery arrangement.</div>
                  <div className="text-[#0047FF] font-bold font-mono mt-1">{currentCountry.code === 'NG' ? `₦${deliveryFeeNgn.toLocaleString('en-NG')}` : formatPrice(currentCountry.baseShippingUSD)}</div>
                </div>
              </label>


            </div>
          </div>

          {/* PAYMENT PLAN: choose how to pay for this order */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-[#0047FF] text-white flex items-center justify-center font-bold text-xs">3</div>
              <div>
                <h3 className="text-base font-bold text-slate-900 font-display">Choose how you want to pay</h3>
                <p className="text-xs text-slate-500 mt-0.5">Select the payment option that works best for you.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { id: 'payNow', title: 'Pay Now', desc: 'Pay the full amount at checkout.', icon: '💳' },
                { id: 'bnpl', title: 'Buy Now, Pay Later', desc: 'Split payment into monthly instalments.', icon: '🗓️' },
                { id: 'saveToBuy', title: 'Pay Small Small', desc: 'Choose your amount and payment frequency.', icon: '🐷' },
                { id: 'osusu', title: 'Join an Osusu Group', desc: 'Purchase together and take turns.', icon: '🤝' },
              ] as {id: PaymentMode; title: string; desc: string; icon: string}[]).map(option => {
                const eligible = option.id === 'bnpl' ? currentCountry.code === 'NG' && cart.length === 1 && cart[0].quantity === 1 : cart.length > 0 && cart.every(item => item.product.paymentOptions[option.id]);
                const selected = selectedPaymentMode === option.id;
                return <button key={option.id} type="button" disabled={!eligible} onClick={() => setSelectedPaymentMode(option.id)} className={`rounded-xl border p-3 text-left transition-all ${selected ? 'border-[#0757ee] bg-blue-50 ring-1 ring-[#0757ee]' : 'border-slate-200 bg-white'} ${!eligible ? 'opacity-40 cursor-not-allowed' : 'hover:border-blue-300'}`}>
                  <div className="flex items-start gap-2">
                    <span className="text-xl sm:text-2xl">{option.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-slate-900">{option.title}</span>
                      <span className="block text-[11px] leading-snug text-slate-500 mt-1">{option.desc}</span>
                      {!eligible && <span className="block text-[10px] text-slate-400 mt-1">Not available for every item in this cart</span>}
                    </span>
                    <span className={`w-4 h-4 rounded-full border-2 shrink-0 mt-0.5 ${selected ? 'border-[#0757ee] bg-[#0757ee] shadow-[inset_0_0_0_3px_white]' : 'border-slate-300'}`}/>
                  </div>
                </button>;
              })}
            </div>
            {selectedPaymentMode === 'bnpl' && <p className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900">Pay with CredPal directly from VISBUY. CredPal will show the available repayment options during secure checkout.</p>}
            {selectedPaymentMode === 'saveToBuy' && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3"><div><h4 className="text-sm font-bold text-emerald-950">Choose your contribution amount</h4><p className="text-xs text-emerald-800 mt-1">Select a suggested amount or enter what you can afford. Minimum: ₦1,000.</p></div><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{(['1000','2000','5000','10000'] as const).map((amount) => <button key={amount} type="button" onClick={() => setSaveContributionChoice(amount)} aria-pressed={saveContributionChoice === amount} className={'rounded-lg border px-3 py-2 text-sm font-semibold ' + (saveContributionChoice === amount ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-200 bg-white text-emerald-900')}>₦{Number(amount).toLocaleString('en-NG')}</button>)}<button type="button" onClick={() => setSaveContributionChoice('custom')} aria-pressed={saveContributionChoice === 'custom'} className={'rounded-lg border px-3 py-2 text-sm font-semibold ' + (saveContributionChoice === 'custom' ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-200 bg-white text-emerald-900')}>Custom amount</button></div>{saveContributionChoice === 'custom' && <label className="block text-xs font-semibold text-emerald-950">Enter your amount (₦)<input type="number" min="1000" step="100" inputMode="numeric" value={customSaveContributionNgn} onChange={(event) => setCustomSaveContributionNgn(event.target.value)} placeholder="e.g. 3500" className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2.5 text-sm text-slate-900" /></label>}<div><h4 className="text-sm font-bold text-emerald-950 mb-2">How often would you like to pay?</h4><div className="grid grid-cols-3 gap-2">{(['daily','weekly','monthly'] as const).map((frequency) => <button key={frequency} type="button" onClick={() => setSelectedSaveFrequency(frequency)} aria-pressed={selectedSaveFrequency === frequency} className={'rounded-lg border px-2 py-2.5 text-xs font-semibold capitalize ' + (selectedSaveFrequency === frequency ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-200 bg-white text-emerald-900')}>{frequency}</button>)}</div></div><div className="rounded-lg border border-emerald-200 bg-white/80 p-3 space-y-2"><h4 className="text-sm font-bold text-emerald-950">Your Pay Small Small breakdown</h4><div className="flex justify-between gap-3 text-xs text-emerald-900"><span>Total amount to pay</span><strong>₦{totalPayableNgn.toLocaleString('en-NG')}</strong></div><div className="flex justify-between gap-3 text-xs text-emerald-900"><span>Contribution each {saveFrequency === 'daily' ? 'day' : saveFrequency === 'weekly' ? 'week' : 'month'}</span><strong>₦{plannedContributionNgn.toLocaleString('en-NG')}</strong></div><div className="flex justify-between gap-3 text-xs text-emerald-900"><span>Number of payments</span><strong>{savePaymentCount || '—'}</strong></div><div className="flex justify-between gap-3 text-xs text-emerald-900"><span>Estimated time to complete</span><strong className="text-right">{savePaymentCount ? estimatedDurationLabel : 'Enter a valid amount'}</strong></div><div className="flex justify-between gap-3 text-xs text-emerald-900"><span>Final payment</span><strong>₦{finalContributionNgn.toLocaleString('en-NG')}</strong></div><p className="text-[11px] leading-relaxed text-emerald-800">Estimate based on the total including delivery and tax. Your final contribution is adjusted so you do not overpay. Monthly estimates use 30 days per month.</p></div><p className="text-xs text-emerald-900">First contribution: ₦{Math.round(firstContributionUSD * nigeriaExchangeRate).toLocaleString('en-NG')} ({saveFrequency}).</p></div>}
            {selectedPaymentMode === 'osusu' && <p className="text-xs text-blue-800 bg-blue-50 rounded-lg p-3">Continue to Osusu to select an available group and contribution slot for your product.</p>}
          </div>

          {/* STEP 4: PAYMENT GATEWAY */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-full bg-[#0047FF] text-white flex items-center justify-center font-bold text-xs">4</div><div><h3 className="text-base font-bold text-slate-900 font-display">Payment method</h3><p className="text-xs text-slate-500">Choose Paystack or Flutterwave for secure online payment.</p></div></div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => setCheckoutMethod('paystack')} aria-pressed={checkoutMethod === 'paystack'} className={`min-w-0 rounded-xl border p-2 sm:p-3 text-xs sm:text-sm font-bold text-center transition-colors ${checkoutMethod === 'paystack' ? 'border-[#0047FF] bg-blue-50 text-[#0047FF] ring-1 ring-[#0047FF]' : 'border-slate-200 text-slate-700 hover:border-blue-300'}`}>Paystack <span className="block text-[10px] sm:text-[11px] font-normal mt-1">Online payment</span></button>
              <button type="button" onClick={() => setCheckoutMethod('flutterwave')} aria-pressed={checkoutMethod === 'flutterwave'} className={`min-w-0 rounded-xl border p-2 sm:p-3 text-xs sm:text-sm font-bold text-center transition-colors ${checkoutMethod === 'flutterwave' ? 'border-[#0047FF] bg-blue-50 text-[#0047FF] ring-1 ring-[#0047FF]' : 'border-slate-200 text-slate-700 hover:border-blue-300'}`}>Flutterwave <span className="block text-[10px] sm:text-[11px] font-normal mt-1">Online payment</span></button>
              <button type="button" disabled={currentCountry.code !== 'NG' || selectedPaymentMode !== 'payNow'} onClick={() => setCheckoutMethod('bankTransfer')} aria-pressed={checkoutMethod === 'bankTransfer'} className={`min-w-0 rounded-xl border p-2 sm:p-3 text-xs sm:text-sm font-bold text-center transition-colors ${checkoutMethod === 'bankTransfer' ? 'border-[#0047FF] bg-blue-50 text-[#0047FF] ring-1 ring-[#0047FF]' : 'border-slate-200 text-slate-700 hover:border-blue-300'} ${currentCountry.code !== 'NG' || selectedPaymentMode !== 'payNow' ? 'opacity-40 cursor-not-allowed' : ''}`}>Bank Transfer <span className="block text-[10px] sm:text-[11px] font-normal mt-1">Nigeria only</span></button>
            </div>
            {checkoutMethod === 'bankTransfer' && selectedPaymentMode === 'payNow' && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
                <div className="text-sm font-bold text-slate-900">Transfer to this account</div>
                <div className="grid grid-cols-[1fr_auto] gap-2 items-center text-sm"><span className="text-slate-500">Bank</span><strong>Kuda Bank</strong><span className="text-slate-500">Account name</span><strong>Visibyl Technologies</strong></div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-blue-100 p-3">
                  <div><div className="text-[11px] text-slate-500">Account number</div><div className="font-mono text-lg font-extrabold tracking-wider">3003411811</div></div>
                  <button type="button" onClick={() => { void navigator.clipboard?.writeText('3003411811').then(() => setAccountCopied(true)).catch(() => window.alert('Please copy account number: 3003411811')); }} className="rounded-lg bg-[#0047FF] px-3 py-2 text-xs font-bold text-white">{accountCopied ? 'Copied' : 'Copy'}</button>
                </div>
                <div><label className="block text-xs font-semibold text-slate-700 mb-1">Upload transfer receipt (JPG, PNG or PDF · max 5 MB)</label><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(event) => setBankReceipt(event.target.files?.[0] || null)} className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:font-semibold file:text-[#0047FF]" />{bankReceipt && <p className="mt-1 text-xs text-emerald-700">Selected: {bankReceipt.name}</p>}</div>
                <p className="text-xs text-slate-600">After transferring, attach your receipt and submit the order. Your payment will remain pending until VISBUY verifies the transfer.</p>
              </div>
            )}
            {checkoutMethod === 'bankTransfer' && selectedPaymentMode !== 'payNow' && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Manual bank transfer is available for Pay Now orders only. Choose Paystack for Pay Small Small or Osusu contributions.</p>}
          </div>
        </div>

        {/* Right Column: Checkout Breakdown Sidebar */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4 shadow-xs sticky top-24">
            <h3 className="text-base font-bold text-slate-900 font-display">Order Summary</h3>

            {/* Itemized Mini List */}
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {cart.map((item) => (
                <div key={item.product.id} className="flex items-center justify-between text-xs py-1">
                  <div className="truncate max-w-[180px]">
                    <span className="font-semibold text-slate-800">{item.quantity}x </span>
                    <span className="text-slate-600">{item.product.name}</span>
                  </div>
                  <span className="font-mono font-bold text-slate-900">
                    {formatPrice(item.product.basePriceUSD * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span className="font-mono text-slate-900">{formatPrice(cartTotalUSD)}</span>
              </div>
              <div className="flex justify-between">
                <span>Shipping (VISBUY Delivery):</span>
                <span className="font-mono text-slate-900">{formatPrice(shippingCostUSD)}</span>
              </div>
              <div className="flex justify-between">
                <span>VAT ({currentCountry.taxRatePercent}%):</span>
                <span className="font-mono text-slate-900">{formatPrice(taxUSD)}</span>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-between text-base">
                <span className="font-bold text-slate-900">Total Payable:</span>
                <strong className="font-extrabold text-[#0047FF] font-mono text-lg">
                  {formatPrice(totalPayableUSD)}
                </strong>
              </div>
            </div>

            <button
              onClick={() => { void handleCompleteOrder(); }} disabled={receiptUploading || credPalLoading}
              className="w-full py-3.5 px-4 bg-[#0047FF] hover:bg-[#0036cc] active:scale-[0.99] text-white font-semibold rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              {credPalLoading ? <span className="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-label="Loading" /> : <Lock className="w-4 h-4" />}
              <span>{selectedPaymentMode === 'osusu' ? 'Continue to Osusu Groups' : selectedPaymentMode === 'saveToBuy' ? `Start Pay Small Small · ₦${Math.round(firstContributionUSD * nigeriaExchangeRate).toLocaleString('en-NG')} (${saveFrequency})` : selectedPaymentMode === 'bnpl' ? (credPalLoading ? 'Connecting to CredPal…' : 'Continue to CredPal checkout') : checkoutMethod === 'bankTransfer' && selectedPaymentMode === 'payNow' ? (receiptUploading ? 'Uploading receipt…' : 'Submit receipt & place order') : `Pay ${formatPrice(totalPayableUSD)}`}</span>
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>{selectedPaymentMode === 'payNow' && checkoutMethod === 'bankTransfer' ? 'Bank transfer orders require manual receipt verification' : `Payment verification handled securely by ${paymentGateway}`}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
