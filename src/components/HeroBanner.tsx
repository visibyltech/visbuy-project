import React, { useEffect, useMemo, useState } from 'react';
import { useVisbuy } from '../context/VisbuyContext';
import { Product } from '../data/products';
import { ArrowRight, ShieldCheck, Truck, Sparkles } from 'lucide-react';

export const HeroBanner: React.FC<{ products: Product[] }> = ({ products }) => {
  const { currentCountry, formatPrice, openProductDetail } = useVisbuy();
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
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-2 sm:pt-4 pb-2">
        <div className="flex items-center justify-between gap-2 text-[10px] sm:text-xs text-slate-600 mb-2">
          <span className="font-semibold">{currentCountry.flag} Shopping in {currentCountry.name}</span>
          <span className="font-bold text-[#0757ee]">{currentCountry.currencyCode} · Flexible payments available</span>
        </div>

        {product ? (
          <div className="relative h-[174px] sm:h-[250px] overflow-hidden rounded-2xl sm:rounded-3xl bg-[#071a36] shadow-[0_10px_28px_rgba(8,32,78,0.15)] isolate">
            <img key={product.id} src={image} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover opacity-35"/>
            <div className="absolute inset-0 bg-gradient-to-r from-[#06152f] via-[#082b64]/90 to-[#0757ee]/55"/>
            <div className="absolute inset-y-0 right-0 w-[62%] sm:w-[58%] flex items-center justify-center pointer-events-none">
              <img src={image} alt="" className="w-full h-full object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,0.25)]"/>
            </div>
            <div className="relative z-10 h-full w-[66%] sm:w-[58%] flex flex-col justify-center px-4 py-3 sm:px-8 text-white">
              <span className="w-fit rounded-full border border-white/30 bg-white/10 px-2 py-1 text-[8px] sm:text-[10px] font-extrabold tracking-wider">FEATURED PRODUCT</span>
              <p className="mt-2 text-[8px] sm:text-xs font-bold tracking-widest text-blue-100 uppercase line-clamp-1">{product.brand || product.category}</p>
              <h1 className="mt-1 text-[16px] leading-tight sm:text-2xl font-black tracking-tight line-clamp-2">{product.name}</h1>
              <p className="mt-1.5 text-sm sm:text-xl font-extrabold">{formatPrice(product.basePriceUSD)}</p>
              <button onClick={() => openProductDetail(product)} className="mt-2 w-fit inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 sm:px-5 sm:py-2.5 text-[9px] sm:text-xs font-extrabold text-slate-900 shadow-lg">
                View product <ArrowRight className="w-3.5 h-3.5"/>
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#071a36] text-white px-5 py-5 min-h-[174px] flex items-center">
            <div><p className="text-xs font-bold tracking-widest text-blue-200">VISBUY MARKETPLACE</p><h1 className="mt-2 text-2xl font-black">Shop smart. Pay your way.</h1><p className="mt-2 text-sm text-blue-100">Explore products from our store.</p></div>
          </div>
        )}

        {featured.length > 1 && (
          <div className="flex justify-center items-center gap-1.5 mt-2" aria-label="Featured product slides">
            {featured.map((item, index) => <button key={item.id} aria-label={'Show ' + item.name} onClick={() => setActiveSlide(index)} className={'h-1.5 rounded-full transition-all ' + (index === activeSlide ? 'w-6 bg-[#0757ee]' : 'w-1.5 bg-slate-300 hover:bg-slate-500')} />)}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-2 sm:mt-4">
          {benefits.map(({label, icon: Icon}) => <div key={label} className="flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-1.5 py-2 sm:py-3 text-center text-[9px] sm:text-xs font-bold text-slate-700"><Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0757ee] shrink-0"/>{label}</div>)}
        </div>
      </div>
    </section>
  );
};
