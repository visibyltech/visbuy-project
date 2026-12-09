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
  const [slideIndex, setSlideIndex] = useState(0);
  useEffect(() => {
    if (featured.length < 2) { setSlideIndex(0); return; }
    const timer = window.setInterval(() => setSlideIndex(index => (index + 1) % featured.length), 4500);
    return () => window.clearInterval(timer);
  }, [featured.length]);
  const product = featured[slideIndex] || featured[0];
  const image = product?.images.find(src => typeof src === 'string' && src.startsWith('http')) || product?.images[0];
  const benefits = [
    { label: 'Secure payments', icon: ShieldCheck },
    { label: 'Delivery across Africa', icon: Truck },
    { label: 'Flexible ways to pay', icon: Sparkles },
  ];

  return (
    <section className="bg-[#f4f6fa]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-2 sm:pt-3 pb-2">
        <div className="flex items-center justify-between gap-2 text-[10px] sm:text-xs text-slate-600 mb-2">
          <span className="font-semibold">{currentCountry.flag} Shopping in {currentCountry.name}</span>
          <span className="font-bold text-[#0757ee]">{currentCountry.currencyCode} · Flexible payments available</span>
        </div>

        {product ? (
          <div className="relative h-[132px] sm:h-[184px] overflow-hidden rounded-2xl sm:rounded-3xl bg-[#071a36] shadow-[0_10px_24px_rgba(8,32,78,0.14)] isolate">
            {featured.map((item, index) => {
              const src = item.images.find(value => typeof value === 'string' && value.startsWith('http')) || item.images[0];
              return <img key={item.id} src={src} alt="" aria-hidden="true" className={'absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ' + (index === slideIndex ? 'opacity-45' : 'opacity-0')}/>;
            })}
            <div className="absolute inset-0 bg-gradient-to-r from-[#06152f]/95 via-[#082b64]/75 to-[#0757ee]/35"/>
            <div className="relative z-10 h-full flex flex-col justify-center items-start px-4 py-3 sm:px-7 text-white max-w-[82%] sm:max-w-[68%]">
              <span className="w-fit rounded-full border border-white/30 bg-white/10 px-2 py-1 text-[8px] sm:text-[10px] font-extrabold tracking-wider">FEATURED PRODUCT</span>
              <p className="mt-1.5 text-[8px] sm:text-[10px] font-bold tracking-widest text-blue-100 uppercase line-clamp-1">{product.brand || product.category}</p>
              <h1 className="mt-0.5 text-[15px] leading-tight sm:text-2xl font-black tracking-tight line-clamp-2">{product.name}</h1>
              <div className="mt-1.5 flex items-center gap-3">
                <p className="text-sm sm:text-xl font-extrabold">{formatPrice(product.basePriceUSD)}</p>
                <button onClick={() => openProductDetail(product)} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 sm:px-4 sm:py-2 text-[9px] sm:text-xs font-extrabold text-slate-900 shadow-lg">
                  View product <ArrowRight className="w-3 h-3"/>
                </button>
              </div>
            </div>
            {featured.length > 1 && <div className="absolute bottom-2 right-3 z-20 flex gap-1.5">{featured.map((item,index)=><span key={item.id} className={'h-1.5 rounded-full transition-all ' + (index===slideIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/55')}/>)}</div>}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#071a36] text-white px-5 py-5 min-h-[132px] flex items-center">
            <div><p className="text-xs font-bold tracking-widest text-blue-200">VISBUY MARKETPLACE</p><h1 className="mt-2 text-2xl font-black">Shop smart. Pay your way.</h1><p className="mt-2 text-sm text-blue-100">Explore products from our store.</p></div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-2 sm:mt-3">
          {benefits.map(({label, icon: Icon}) => <div key={label} className="flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-1.5 py-2 sm:py-3 text-center text-[9px] sm:text-xs font-bold text-slate-700"><Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0757ee] shrink-0"/>{label}</div>)}
        </div>
      </div>
    </section>
  );
};
