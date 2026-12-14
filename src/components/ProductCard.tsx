import React from 'react';
import { Product } from '../data/products';
import { useVisbuy } from '../context/VisbuyContext';
import { Heart, ShoppingCart } from 'lucide-react';

export const ProductCard: React.FC<{ product: Product }> = ({ product }) => {
  const { formatPrice, openProductDetail, addToCart, wishlist, toggleWishlist } = useVisbuy();
  const isWishlisted = wishlist.includes(product.id);
  const image = product.images.find(src => src.startsWith('http')) || product.images[0];
  const shortDetail = product.specifications && Object.entries(product.specifications).find(([key, value]) => !/^(source|sourceurl|importedat|originalprice|markup|sellingprice|sourceavailability|stockcountisplaceholder|repricedat|pricingversion)/i.test(key) && typeof value === 'string' && value.trim() && !/^https?:\/\//i.test(value) && !/jumia/i.test(value))?.[1] as string | undefined;

  return (
    <article className="group min-w-0 h-full bg-white rounded-xl border border-slate-200 overflow-hidden hover:shadow-md hover:border-blue-200 transition-all flex flex-col">
      <div className="relative h-32 sm:h-40 bg-white overflow-hidden cursor-pointer border-b border-slate-100" onClick={() => openProductDetail(product)}>
        <img src={image} alt={product.name} loading="lazy" onError={(e) => { e.currentTarget.style.opacity = '0'; }} className="w-full h-full object-contain p-2 group-hover:scale-[1.02] transition-transform duration-300" />
        {product.discountPercent ? <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-1.5 py-1 text-[9px] font-extrabold text-white">-{product.discountPercent}%</span> : null}
        <button onClick={(e) => { e.stopPropagation(); toggleWishlist(product.id); }} className={'absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center shadow-sm ' + (isWishlisted ? 'bg-rose-50 text-rose-600' : 'bg-white/95 text-slate-600')} aria-label="Save to wishlist"><Heart className={'w-4 h-4 ' + (isWishlisted ? 'fill-rose-600' : '')}/></button>
      </div>
      <div className="p-2.5 flex flex-1 flex-col">
        <div className="text-[9px] text-slate-500 font-bold uppercase tracking-wide truncate mb-0.5">{product.brand.toLowerCase() === 'jumia' ? 'VISBUY' : product.brand}</div>
        <h3 onClick={() => openProductDetail(product)} className="text-xs font-semibold text-slate-800 leading-snug line-clamp-2 min-h-[2rem] cursor-pointer hover:text-[#0757ee]">{product.name}</h3>
        {shortDetail ? <p className="mt-0.5 text-[10px] text-slate-500 line-clamp-1">{shortDetail}</p> : null}
        <div className="mt-1.5 text-sm font-extrabold text-slate-900 tabular-nums">{formatPrice(product.basePriceUSD)}</div>
        <div className="mt-auto pt-2 flex justify-end">
          <button onClick={() => addToCart(product, 'payNow')} aria-label="Add to cart" title="Add to cart" className="w-9 h-9 rounded-lg border border-slate-200 text-slate-700 flex items-center justify-center hover:bg-blue-50"><ShoppingCart className="w-4 h-4"/></button>
        </div>
      </div>
    </article>
  );
};
