import React, { useEffect, useMemo, useState } from 'react';
import { useVisbuy } from '../context/VisbuyContext';
import { Product } from '../data/products';
import { ArrowRight, ChevronLeft, ChevronRight, ShieldCheck, Truck, Sparkles } from 'lucide-react';

export const HeroBanner: React.FC<{ products: Product[] }> = ({ products }) => {
  const { setActiveView, currentCountry, formatPrice, openProductDetail } = useVisbuy();
  const featured = useMemo(() => products
    .filter(product => Number(product.stockCount ?? 1) > 0 && product.images?.some(image => typeof image === 'string' && image.trim()))
    .sort((a, b) => Number(Boolean(b.isFeatured)) - Number(Boolean(a.isFeatured)) || Number(Boolean(b.isPopular)) - Number(Boolean(a.isPopular)) || b.rating - a.rating)
    .slice(0, 8), [products]);
  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => { setActiveSlide(0); }, [featured.length]);
  useEffect(() => {
    if (featured.length < 2) return;
    const timer = window.setInterval(() => setActiveSlide(current => (current + 1) % featured.length), 4800);
    return () => window.clearInterval(timer);
  }, [featured.length]);

  const product = featured[activeSlide];
  const image = product?.images.find(src => typeof src === 'string' && src.startsWith('http')) || product?.images[0];
  const benefits = [
    { label: 'Secure payments', icon: ShieldCheck },
    { label: 'Delivery across Africa', icon: Truck },
    { label: 'Flexible ways to pay', icon: Sparkles },
  ];

  return (
    <section className="bg-[#f4f6fa]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5 pb-3">
        <div className="flex items-center justify-between gap-2 text-[10px] sm:text-xs text-slate-600 mb-2.5">
          <span className="font-semibold">{currentCountry.flag} Shopping in {currentCountry.name}</span>
          <span className="font-bold text-[#0757ee]">{currentCountry.currencyCode} · Flexible payments available</span>
        </div>

        {product ? (
          <div className="relative min-h-[205px] sm:min-h-[310px] overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-r from-[#071a36] via-[#0b347c] to-[#0757ee] shadow-[0_12px_35px_rgba(8,32,78,0.16)]">
            <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(circle at 78% 35%, white 0, transparent 38%)' }} />
            <div className="relative z-10 min-h-[205px] sm:min-h-[310px] flex items-center px-5 py-5 sm:px-10">
              <div className="w-[58%] sm:w-[55%] text-white">
                <span className="inline-flex rounded-full border border-white/30 bg-white/10 px-2.5 py-1 text-[8px] sm:text-[10px] font-extrabold tracking-wider">FEATURED PRODUCT</span>
                <p className="mt-3 text-[9px] sm:text-xs font-bold tracking-widest text-blue-100 uppercase">{product.brand || product.category}</p>
                <h1 className="mt-2 text-[19px] leading-tight sm:text-3xl font-black tracking-tight line-clamp-3">{product.name}</h1>
                <p className="mt-2 text-base sm:text-2xl font-extrabold">{formatPrice(product.basePriceUSD)}</p>
                {product.discountPercent ? <p className="mt-1 text-[9px] sm:text-xs text-blue-100">Save {product.discountPercent}% while this offer lasts</p> : null}
                <button onClick={() => openProductDetail(product)} className="mt-3 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 sm:px-5 sm:py-3 text-[10px] sm:text-xs font-extrabold text-slate-900 shadow-lg">
                  View product <ArrowRight className="w-3.5 h-3.5"/>
                </button>
              </div>
              <button onClick={() => openProductDetail(product)} aria-label={'View ' + product.name} className="absolute right-3 sm:right-8 top-3 bottom-3 w-[39%] sm:w-[40%] rounded-xl sm:rounded-2xl bg-white p-2 sm:p-4 shadow-2xl flex items-center justify-center">
                <img key={product.id} src={image} alt={product.name} className="w-full h-full object-contain" />
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#071a36] text-white p-7 min-h-[205px] flex items-center">
            <div><p className="text-xs font-bold tracking-widest text-blue-200">VISBUY MARKETPLACE</p><h1 className="mt-2 text-2xl font-black">Shop smart. Pay your way.</h1><p className="mt-2 text-sm text-blue-100">Explore products from our store.</p></div>
          </div>
        )}

        {featured.length > 1 && (
          <div className="flex justify-center items-center gap-2 mt-3" aria-label="Featured product slides">
            {featured.map((item, index) => <button key={item.id} aria-label={'Show ' + item.name} onClick={() => setActiveSlide(index)} className={'h-2 rounded-full transition-all ' + (index === activeSlide ? 'w-7 bg-[#0757ee]' : 'w-2 bg-slate-300 hover:bg-slate-500')} />)}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-3 sm:mt-5">
          {benefits.map(({label, icon: Icon}) => <div key={label} className="flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-1.5 py-2.5 sm:py-3 text-center text-[9px] sm:text-xs font-bold text-slate-700"><Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0757ee] shrink-0"/>{label}</div>)}
        </div>
      </div>
    </section>
  );
};
