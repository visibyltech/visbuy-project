import React, { useState } from 'react';
import { useVisbuy } from '../context/VisbuyContext';
import { ALL_54_AFRICAN_COUNTRIES } from '../data/africanCountries';
import {
  ArrowLeft,
  Star,
  ShieldCheck,
  Truck,
  RotateCcw,
  CheckCircle2,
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
  } = useVisbuy();

  // Always run hooks before conditional returns to prevent React hook-order crashes when a product loads.
  const [activeImage, setActiveImage] = useState(0);
  const [cartAdded, setCartAdded] = useState(false);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const productImages = (selectedProduct?.images || []).filter((image) => typeof image === 'string' && image.trim());
  const safeActiveImage = productImages.length ? Math.min(activeImage, productImages.length - 1) : 0;
  const showPreviousImage = () => setActiveImage((current) => (current - 1 + productImages.length) % productImages.length);
  const showNextImage = () => setActiveImage((current) => (current + 1) % productImages.length);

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


  const shareProduct = async () => {
    const productCode = selectedProduct.id.replace(/^jumia-/i, '');
    const shareUrl = new URL('/?product=' + encodeURIComponent(productCode), 'https://shop.visibyltechnologies.biz');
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
          <div className="relative aspect-4/3 bg-white rounded-2xl overflow-hidden border border-slate-200">
            <img
              src={productImages[safeActiveImage] || productImages[0]}
              alt={selectedProduct.name}
              className="w-full h-full object-contain cursor-zoom-in" onClick={() => setImageViewerOpen(true)}
              referrerPolicy="no-referrer"
            />
            {selectedProduct.discountPercent && (
              <div className="absolute top-4 left-4 bg-[#0047FF] text-white text-xs font-bold px-3 py-1 rounded-lg">
                Save {selectedProduct.discountPercent}% Today
              </div>
            )}
          </div>

          {/* Thumbnails */}
          {productImages.length > 1 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-2 snap-x snap-mandatory">
              {productImages.map((img, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveImage(idx)}
                  className={`w-20 h-20 shrink-0 rounded-xl overflow-hidden border-2 transition-all ${
                    activeImage === idx ? 'border-[#0047FF] ring-2 ring-[#0047FF]/20' : 'border-slate-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={img} alt={`Product image ${idx + 1}`} className="w-full h-full object-contain bg-white" />
                </button>
              ))}
            </div>
          )}

          {imageViewerOpen && productImages.length > 0 && <div role="dialog" aria-modal="true" aria-label="Product photo gallery" onClick={() => setImageViewerOpen(false)} className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-3 sm:p-8"><button type="button" onClick={() => setImageViewerOpen(false)} className="absolute top-4 right-4 z-10 rounded-full bg-white/20 text-white w-11 h-11 text-2xl">×</button>{productImages.length > 1 && <button type="button" onClick={(event) => { event.stopPropagation(); showPreviousImage(); }} className="absolute left-2 z-10 rounded-full bg-white/20 text-white w-11 h-11 text-2xl">‹</button>}<div className="w-full h-full max-w-6xl flex flex-col items-center justify-center gap-3" onClick={(event) => event.stopPropagation()} onTouchStart={(event) => { (event.currentTarget as HTMLDivElement).dataset.touchX = String(event.touches[0].clientX); }} onTouchEnd={(event) => { const start = Number((event.currentTarget as HTMLDivElement).dataset.touchX || 0); const delta = event.changedTouches[0].clientX - start; if (Math.abs(delta) > 45 && productImages.length > 1) delta < 0 ? showNextImage() : showPreviousImage(); }}><img src={productImages[safeActiveImage]} alt={selectedProduct.name} className="max-w-full max-h-[80vh] w-auto h-auto object-contain"/><div className="text-white text-xs">{safeActiveImage + 1} / {productImages.length} · Swipe to view photos</div>{productImages.length > 1 && <div className="flex gap-2 max-w-full overflow-x-auto">{productImages.map((image, index) => <button key={index} onClick={() => setActiveImage(index)} className={`w-14 h-14 shrink-0 rounded-lg overflow-hidden border-2 ${index === safeActiveImage ? 'border-blue-400' : 'border-white/30'}`}><img src={image} alt="" className="w-full h-full object-contain bg-white"/></button>)}</div>}</div>{productImages.length > 1 && <button type="button" onClick={(event) => { event.stopPropagation(); showNextImage(); }} className="absolute right-2 z-10 rounded-full bg-white/20 text-white w-11 h-11 text-2xl">›</button>}</div>}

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

          {/* Payment methods are selected during checkout, not on the product page. */}
          <div className="pt-1">
            <button
              type="button"
              disabled={selectedProduct.stockCount <= 0}
              onClick={() => {
                addToCart(selectedProduct, 'payNow');
                setCartAdded(true);
              }}
              className="w-full py-3.5 px-4 bg-[#0047FF] hover:bg-[#0036cc] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-sm transition-all shadow-md"
            >
              {cartAdded ? 'Added to Cart ✓' : 'Add to Cart'}
            </button>
            {cartAdded && <div role="status" aria-live="polite" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">This item is in your cart. You can continue shopping or open your cart from the shopping bag icon.</div>}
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
