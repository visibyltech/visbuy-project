import React, { useEffect, useState } from 'react';
import { useVisbuy } from '../context/VisbuyContext';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import { ensureOsusuCircles } from '../lib/osusuProvision';
import {
  ArrowLeft,
  Star,
  ShieldCheck,
  Truck,
  RotateCcw,
  Clock,
  PiggyBank,
  Users2,
  Zap,
  CheckCircle2,
  Lock,
  ChevronRight,
  Info,
  Share2,
} from 'lucide-react';

export const ProductDetailView: React.FC = () => {
  const {
    selectedProduct,
    setActiveView,
    formatPrice,
    toLocalAmount,
    currentCountry,
    addToCart,
    osusuGroups,
    openPaymentModal,
  } = useVisbuy();

  if (!selectedProduct) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <p className="text-slate-600">Product not found.</p>
        <button
          onClick={() => setActiveView('marketplace')}
          className="mt-4 px-4 py-2 bg-[#0047FF] text-white rounded-xl text-sm font-semibold"
        >
          Return to Marketplace
        </button>
      </div>
    );
  }

  const [activeImage, setActiveImage] = useState(0);
  const [selectedPaymentTab, setSelectedPaymentTab] = useState<'payNow' | 'bnpl' | 'saveToBuy' | 'osusu'>('payNow');
  const [saveFrequency, setSaveFrequency] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [saveAmountNgn, setSaveAmountNgn] = useState('1000');
  const shareProduct = async () => {
    const productCode = selectedProduct.id.replace(/^jumia-/i, '');
    const shareUrl = new URL('/?product=' + encodeURIComponent(productCode), 'https://visbuy-project.vercel.app');
    const affiliateCode = localStorage.getItem('visbuy-affiliate-code');
    if (affiliateCode) shareUrl.searchParams.set('ref', affiliateCode);
    const url = shareUrl.toString();
    const shareData = { title: selectedProduct.name + ' | VISBUY', text: 'View this product on VISBUY', url };
    try {
      if (typeof navigator.share === 'function') await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        window.alert('VISBUY product link copied.');
      } else window.prompt('Copy this VISBUY product link:', url);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      try { await navigator.clipboard.writeText(url); window.alert('VISBUY product link copied.'); }
      catch { window.prompt('Copy this VISBUY product link:', url); }
    }
  };


  // Osusu states
  const nigeriaExchangeRate = ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500;
  const isOsusuEligible = selectedProduct.basePriceUSD * nigeriaExchangeRate >= 50000;
  const productOsusuGroups = osusuGroups.filter((g) => g.productId === selectedProduct.id && [8, 10].includes(Number(g.maxMembers)) && g.status === 'RECRUITING' && g.members.length < g.maxMembers - 3);
  useEffect(() => {
    if (isOsusuEligible) {
      void ensureOsusuCircles([selectedProduct.id]).catch((error) => console.error('VISBUY product Osusu circles could not be provisioned:', error));
    }
  }, [selectedProduct.id, isOsusuEligible]);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [selectedSlotGroupId, setSelectedSlotGroupId] = useState<string | null>(null);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-8 space-y-8">
      {/* Breadcrumb & Back Button */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <button
          onClick={() => setActiveView('marketplace')}
          className="flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#0047FF] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Marketplace</span>
        </button>
        <div className="hidden sm:flex items-center gap-2">
          <span>Home</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
          <span>{selectedProduct.category}</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
          <span className="text-slate-900 font-medium truncate max-w-xs">{selectedProduct.name}</span>
        </div>
      </div>

      {/* Main PDP Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        {/* Left Column: Image Gallery */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative aspect-4/3 bg-slate-100 rounded-2xl overflow-hidden border border-slate-200">
            <img
              src={selectedProduct.images[activeImage] || selectedProduct.images[0]}
              alt={selectedProduct.name}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
            {selectedProduct.discountPercent && (
              <div className="absolute top-4 left-4 bg-[#0047FF] text-white text-xs font-bold px-3 py-1 rounded-lg">
                Save {selectedProduct.discountPercent}% Today
              </div>
            )}
          </div>

          {/* Thumbnails */}
          {selectedProduct.images.length > 1 && (
            <div className="flex items-center gap-3">
              {selectedProduct.images.map((img, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveImage(idx)}
                  className={`w-20 h-20 rounded-xl overflow-hidden border-2 transition-all ${
                    activeImage === idx ? 'border-[#0047FF] ring-2 ring-[#0047FF]/20' : 'border-slate-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={img} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {/* Trust Guarantees */}
          <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center">
            <div className="space-y-1">
              <ShieldCheck className="w-5 h-5 text-[#0047FF] mx-auto" />
              <div className="text-xs font-bold text-slate-800">100% Genuine</div>
              <p className="text-[10px] text-slate-500">Official Brand Warranty</p>
            </div>
            <div className="space-y-1">
              <Truck className="w-5 h-5 text-[#0047FF] mx-auto" />
              <div className="text-xs font-bold text-slate-800">{currentCountry.standardDeliveryDays}</div>
              <p className="text-[10px] text-slate-500">Fast Express in {currentCountry.name}</p>
            </div>
            <div className="space-y-1">
              <RotateCcw className="w-5 h-5 text-[#0047FF] mx-auto" />
              <div className="text-xs font-bold text-slate-800">7-Day Return</div>
              <p className="text-[10px] text-slate-500">Easy return policy</p>
            </div>
          </div>
        </div>

        {/* Right Column: Contiguous Purchase Module */}
        <div className="lg:col-span-6 space-y-6">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span className="font-bold text-[#0047FF] uppercase tracking-wider">{selectedProduct.brand.toLowerCase() === 'jumia' ? 'VISBUY' : selectedProduct.brand}</span>
              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                In Stock ({selectedProduct.stockCount} units available)
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-display leading-tight">
              {selectedProduct.name}
            </h1>

            {/* Ratings row */}
            <div className="mt-2.5 flex items-center gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-1">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                <span className="font-bold text-slate-900 font-mono text-sm">{selectedProduct.rating}</span>
              </div>
              <span className="text-slate-300">·</span>
              <span>{selectedProduct.ratingCount} verified ratings</span>
              <span className="text-slate-300">·</span>
              <span className="text-blue-600">Free delivery eligible</span>
            </div>

            {/* Price display */}
            <div className="mt-4 flex items-baseline gap-3">
              <span className="text-3xl font-extrabold text-[#0047FF] font-mono tabular-nums">
                {formatPrice(selectedProduct.basePriceUSD)}
              </span>
              {selectedProduct.originalPriceUSD && (
                <span className="text-base text-slate-400 line-through font-mono tabular-nums">
                  {formatPrice(selectedProduct.originalPriceUSD)}
                </span>
              )}
              <span className="text-xs text-slate-500 font-mono">
                (${selectedProduct.basePriceUSD.toFixed(2)} USD)
              </span>
            </div>
            <button type="button" onClick={shareProduct} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-[#0757ee] hover:bg-blue-50"><Share2 className="w-4 h-4"/> Share Product</button>
          </div>

          {/* 4 PAYMENT TABS MODULE */}
          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Select Your Payment Option
              </h2>
              <span className="text-[11px] text-[#0047FF] font-semibold flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Escrow Protected
              </span>
            </div>

            {/* Tabs Selector Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => setSelectedPaymentTab('payNow')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                  selectedPaymentTab === 'payNow'
                    ? 'bg-white text-[#0047FF] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                <span>Pay Now</span>
              </button>

              <button
                type="button"
                disabled={currentCountry.code !== 'NG' || selectedProduct.stockCount <= 0}
                onClick={() => setSelectedPaymentTab('bnpl')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                  selectedPaymentTab === 'bnpl'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : currentCountry.code === 'NG' && selectedProduct.stockCount > 0
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                <span>BNPL</span>
              </button>

              <button
                type="button"
                disabled={!selectedProduct.paymentOptions.saveToBuy}
                onClick={() => setSelectedPaymentTab('saveToBuy')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                  selectedPaymentTab === 'saveToBuy'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : selectedProduct.paymentOptions.saveToBuy
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                <PiggyBank className="w-3.5 h-3.5 text-emerald-600" />
                <span>Pay Small Small</span>
              </button>

              <button
                type="button"
                disabled={!isOsusuEligible}
                onClick={() => setSelectedPaymentTab('osusu')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                  selectedPaymentTab === 'osusu'
                    ? 'bg-white text-blue-900 shadow-xs'
                    : isOsusuEligible
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                <Users2 className="w-3.5 h-3.5 text-[#0047FF]" />
                <span>Osusu</span>
              </button>
            </div>

            {/* TAB CONTENT 1: PAY NOW */}
            {selectedPaymentTab === 'payNow' && (
              <div className="space-y-4 pt-1">
                <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs text-slate-600 space-y-1">
                  <div className="flex justify-between font-medium">
                    <span>Immediate Settlement:</span>
                    <strong className="text-slate-900 font-mono">{formatPrice(selectedProduct.basePriceUSD)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>Delivery:</span>
                    <span>VISBUY will confirm arrangements with you</span>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      addToCart(selectedProduct, 'payNow');
                      setActiveView('cart');
                    }}
                    className="flex-1 py-3 px-4 bg-[#0047FF] hover:bg-[#0036cc] active:scale-[0.99] text-white font-semibold rounded-xl text-sm transition-all shadow-md cursor-pointer"
                  >
                    Pay Now ({formatPrice(selectedProduct.basePriceUSD)})
                  </button>
                  <button
                    onClick={() => addToCart(selectedProduct, 'payNow')}
                    className="py-3 px-4 bg-slate-200 hover:bg-slate-300 active:scale-[0.99] text-slate-800 font-semibold rounded-xl text-sm transition-all cursor-pointer"
                  >
                    Add to Cart
                  </button>
                </div>
              </div>
            )}

            {/* TAB CONTENT 2: BNPL */}
            {selectedPaymentTab === 'bnpl' && (
              <div className="space-y-4 pt-1">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-xs text-indigo-950">
                  <div className="font-bold">Buy Now, Pay Later with Credably</div>
                  <p className="mt-1">Continue to checkout to submit your application. Credably checks eligibility and presents any available repayment terms. VISBUY does not collect a down payment for this application.</p>
                </div>
                <button onClick={() => { addToCart(selectedProduct, 'bnpl'); setActiveView('cart'); }} className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-md hover:bg-indigo-700">Continue with Credably</button>
              </div>
            )}

            {/* TAB CONTENT 3: PAY SMALL SMALL */}
            {selectedPaymentTab === 'saveToBuy' && (
              <div className="space-y-4 pt-1">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-3">
                  <div className="font-bold">Choose your Pay Small Small plan</div>
                  <label className="block font-semibold">Contribution frequency
                    <select value={saveFrequency} onChange={(event) => setSaveFrequency(event.target.value as 'daily' | 'weekly' | 'monthly')} className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-800">
                      <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
                    </select>
                  </label>
                  <label className="block font-semibold">Contribution amount (NGN)
                    <input type="number" inputMode="numeric" min="1000" step="100" value={saveAmountNgn} onChange={(event) => setSaveAmountNgn(event.target.value)} className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-800" />
                  </label>
                  <p className="text-[11px]">Minimum: ₦1,000 per {saveFrequency === 'daily' ? 'day' : saveFrequency === 'weekly' ? 'week' : 'month'}.</p>
                  <p>Delivery arrangements are confirmed after the product is fully paid.</p>
                </div>
                <button onClick={() => {
                  const amount = Number(saveAmountNgn);
                  const maxAmount = Math.round(selectedProduct.basePriceUSD * currentCountry.exchangeRateToUSD);
                  if (!Number.isFinite(amount) || amount < 1000) { window.alert('Your contribution must be at least ₦1,000.'); return; }
                  if (amount > maxAmount) { window.alert('Your contribution cannot exceed the product balance.'); return; }
                  addToCart(selectedProduct, 'saveToBuy', { saveContributionNgn: amount, saveFrequency });
                  setActiveView('cart');
                }} className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md hover:bg-emerald-700">Continue with Pay Small Small</button>
              </div>
            )}

            {/* TAB CONTENT 4: BUY WITH OSUSU */}
            {selectedPaymentTab === 'osusu' && (
              <div className="space-y-4 pt-1">
                <div className="text-xs text-slate-600 leading-relaxed">
                  Join a verified circle of buyers. Members take turns receiving the product brand-new each cycle!
                </div>

                {!isOsusuEligible ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">Osusu is available only on eligible products priced at ₦50,000 or above.</div>
                ) : productOsusuGroups.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-slate-800">Available Circles:</div>
                    {productOsusuGroups.map((group) => {
                      const spacesLeft = Math.max(0, group.maxMembers - 3 - group.members.length);
                      return (
                        <div key={group.id} className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-900">{group.maxMembers} Members · {group.frequency === 'biweekly' ? 'Every 2 Weeks' : group.frequency === 'weekly' ? 'Weekly' : 'Monthly'}</span>
                            <span className="text-blue-700 font-bold font-mono">
                              {formatPrice(group.contributionPerCycleUSD)}/cycle
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Status: {group.status}</span>
                            <span className="font-semibold text-emerald-700">{spacesLeft} space(s) available</span>
                          </div>

                          {/* Member Positions Selection */}
                          <div className="pt-2 border-t border-slate-100">
                            <div className="text-[11px] text-slate-600 mb-1.5 font-medium">Select Allocation Slot:</div>
                            <div className="flex items-center gap-2">
                              {Array.from({ length: group.maxMembers }).map((_, idx) => {
                                const pos = idx + 1;
                                const isReserved = pos <= 3;
                                const isTaken = isReserved || group.members.some((m) => m.allocationPosition === pos);
                                const isSelected = selectedSlotGroupId === group.id && selectedSlot === pos;
                                return (
                                  <button
                                    key={pos}
                                    disabled={isTaken}
                                    onClick={() => { setSelectedSlot(pos); setSelectedSlotGroupId(group.id); }}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold font-mono transition-all ${
                                      isReserved
                                        ? 'bg-amber-50 text-amber-700 border border-amber-200 cursor-not-allowed'
                                        : isTaken
                                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed line-through'
                                        : isSelected
                                        ? 'bg-[#0047FF] text-white shadow-xs'
                                        : 'bg-blue-50 text-[#0047FF] hover:bg-blue-100'
                                    }`}
                                  >
                                    {isReserved ? `#${pos} Reserved` : `#${pos}`}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <button
                            disabled={!selectedSlot || selectedSlotGroupId !== group.id}
                            onClick={() => {
                              if (selectedSlot && selectedSlotGroupId === group.id) {
                                openPaymentModal(
                                  `Osusu Initial Contribution: ${group.title}`,
                                  group.contributionPerCycleUSD,
                                  `Osusu Round 1 Contribution (Slot #${selectedSlot})`,
                                  () => {
                                    // The verified payment endpoint has already added this member in Firestore.
                                    setActiveView('osusu-hub');
                                  },
                                  { paymentMode: 'osusu', countryCode: currentCountry.code, osusuGroupId: group.id, osusuPosition: selectedSlot, gateway: 'paystack' }
                                );
                              }
                            }}
                            className="w-full mt-2 py-2.5 px-3 bg-[#0047FF] hover:bg-[#0036cc] active:scale-[0.99] text-white rounded-xl text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
                          >
                            {selectedSlot
                              ? `Confirm Slot #${selectedSlot} & Pay ${formatPrice(group.contributionPerCycleUSD)}`
                              : 'Select an Available Slot Above'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 bg-white rounded-xl border border-dashed border-slate-300 text-center space-y-2">
                    <p className="text-xs text-slate-600">The eligible 8- and 10-position circles for this product are being prepared. Please check again shortly.</p>
                    <button
                      onClick={() => setActiveView('osusu-hub')}
                      className="px-4 py-2 bg-[#0047FF] text-white text-xs font-semibold rounded-xl hover:bg-[#0036cc] transition-colors"
                    >
                      Browse & Join Available Groups
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Description */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-display mb-1.5">Product Overview</h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{selectedProduct.description}</p>
          </div>
        </div>
      </div>

      {/* Public product specifications: supplier, import and internal pricing metadata are never rendered. */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-8 border-t border-slate-200">
        {Object.entries(selectedProduct.specifications || {}).filter(([key, value]) => {
          const internalField = /^(source|sourceurl|importedat|originalprice|markup|sellingprice|sourceavailability|stockcountisplaceholder|repricedat|pricingversion)/i.test(key);
          const internalValue = typeof value === 'string' && (/^https?:\/\//i.test(value) || /jumia/i.test(value));
          return !internalField && !internalValue;
        }).length > 0 && (
          <div className="lg:col-span-7 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 font-display">Product Specifications</h3>
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
              {Object.entries(selectedProduct.specifications || {}).filter(([key, value]) => {
                const internalField = /^(source|sourceurl|importedat|originalprice|markup|sellingprice|sourceavailability|stockcountisplaceholder|repricedat|pricingversion)/i.test(key);
                const internalValue = typeof value === 'string' && (/^https?:\/\//i.test(value) || /jumia/i.test(value));
                return !internalField && !internalValue;
              }).map(([key, val]) => (
                <div key={key} className="px-5 py-3 flex flex-col sm:flex-row sm:justify-between text-xs">
                  <span className="font-semibold text-slate-500 w-1/3">{key}</span>
                  <span className="text-slate-900 font-medium sm:w-2/3 mt-0.5 sm:mt-0">{val}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Customer Reviews */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-slate-900 font-display">Customer Feedback</h3>
            <span className="text-xs text-slate-500">Verified feedback only</span>
          </div>

          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-5 text-sm text-slate-500">
            No verified customer feedback has been submitted for this product yet.
          </div>
        </div>
      </div>
    </div>
  );
};
