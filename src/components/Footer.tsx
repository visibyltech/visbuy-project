import React from 'react';
import { Capacitor } from '@capacitor/core';
import { useVisbuy } from '../context/VisbuyContext';
import { ShieldCheck, Globe, Lock, HelpCircle, Heart, Download } from 'lucide-react';

export const Footer: React.FC = () => {
  const { currentCountry, setIsCountryModalOpen, setActiveView } = useVisbuy();
  const isNativeApp = Capacitor.isNativePlatform();

  return (
    <footer className="bg-[#0A1931] text-slate-400 text-xs border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 md:py-16 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
          {/* Brand Column */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/file_000000003fcc81f48a1417e03ba4b722_39cea0f0.png"
                alt="VISBUY"
                className="w-12 h-12 rounded-full bg-white p-0.5 object-cover"
              />
              <div>
                <span className="text-2xl font-extrabold text-white tracking-tight font-display">VISBUY</span>
                <span className="block text-[11px] tracking-widest text-blue-300 font-semibold uppercase">SHOP SMART.</span>
              </div>
            </div>

            <p className="text-slate-400 text-xs leading-relaxed max-w-sm">
              Africa’s premier e-commerce and flexible-payment platform by <strong>Visibyl Technologies</strong>.
              Combining the comprehensive catalog reach of Jumia with the flexible financial power of CDcare,
              empowered with digital Osusu group purchasing and Rent Savings.
            </p>

            {/* Country Selector badge */}
            <div className="pt-2">
              <button
                onClick={() => setIsCountryModalOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white rounded-xl font-medium transition-colors border border-white/10"
              >
                <span className="text-base">{currentCountry.flag}</span>
                <span>Active: {currentCountry.name} ({currentCountry.currencyCode})</span>
                <Globe className="w-3.5 h-3.5 text-blue-300" />
              </button>
            </div>
          </div>

          {/* Quick Links: Payment Modes */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display">Payment Options</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <button
                  onClick={() => setActiveView('marketplace')}
                  className="hover:text-white transition-colors"
                >
                  Pay Now (Instant Checkout)
                </button>
              </li>
              <li>
                <button
                  onClick={() => setActiveView('marketplace')}
                  className="hover:text-white transition-colors"
                >
                  Buy Now, Pay Later (BNPL)
                </button>
              </li>
              <li>
                <button
                  onClick={() => setActiveView('save-to-buy')}
                  className="hover:text-white transition-colors"
                >
                  Pay Small Small · From ₦1,000 Daily
                </button>
              </li>
              <li>
                <button
                  onClick={() => setActiveView('osusu-hub')}
                  className="hover:text-white transition-colors"
                >
                  Buy with Osusu Groups
                </button>
              </li>
              <li>
                <button
                  onClick={() => setActiveView('rent-savings')}
                  className="hover:text-white transition-colors"
                >
                  Targeted Rent Savings
                </button>
              </li>
            </ul>
          </div>

          {/* Marketplace Categories */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display">Marketplace</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <button onClick={() => setActiveView('marketplace')} className="hover:text-white transition-colors">
                  Phones & Tablets
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('marketplace')} className="hover:text-white transition-colors">
                  Computers & Laptops
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('marketplace')} className="hover:text-white transition-colors">
                  Electronics & Audio
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('marketplace')} className="hover:text-white transition-colors">
                  Home Appliances & Kitchen
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('marketplace')} className="hover:text-white transition-colors">
                  Fashion, Shoes & Beauty
                </button>
              </li>
            </ul>
          </div>

          {/* The download promotion belongs on the website, never inside the installed app. */}
          {!isNativeApp && (
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display">Get the VISBUY App</h4>
              <p className="text-xs leading-relaxed text-slate-400">Download the official Android app and install it on your phone.</p>
              <a href="/api/app-download" className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-500 transition-colors">
                <Download className="h-4 w-4" /> Download Android App
              </a>
            </div>
          )}

          {/* Customer Contact */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display">Contact VISBUY</h4>
            <a
              href="https://wa.me/2349055977663"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-xs text-slate-300 hover:text-emerald-400 transition-colors"
            >
              <span className="inline-flex w-7 h-7 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 font-bold">W</span>
              <span><span className="block text-[10px] text-slate-500">WhatsApp</span>0905 597 7663</span>
            </a>
            <a
              href="tel:+2348082450505"
              className="flex items-center gap-2 text-xs text-slate-300 hover:text-white transition-colors"
            >
              <span className="inline-flex w-7 h-7 items-center justify-center rounded-full bg-blue-500/15 text-blue-300 font-bold">☎</span>
              <span><span className="block text-[10px] text-slate-500">Call our team</span>0808 245 0505</span>
            </a>
          </div>

          {/* Trust & Support */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display">Support & Security</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <button onClick={() => setActiveView('support')} className="hover:text-white transition-colors">
                  Help Desk & FAQs
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('support')} className="hover:text-white transition-colors">
                  WhatsApp Business Care
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('support')} className="hover:text-white transition-colors">
                  Complaint & Ticket Management
                </button>
              </li>
              <li>
                <button onClick={() => setActiveView('admin-dashboard')} className="hover:text-white transition-colors">
                  Operations & Governance
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Supported Payment Providers in Africa */}
        <div className="pt-8 border-t border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-4 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-400 font-semibold">Active Payment Provider:</span>
            <span className="bg-white/10 text-slate-200 px-2 py-1 rounded">Paystack</span>
          </div>

          <div className="flex items-center gap-2 text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>256-Bit SSL Encrypted Escrows</span>
          </div>
        </div>

        {/* Bottom Copyright */}
        <div className="pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[11px] text-slate-400">
          <div>
            © {new Date().getFullYear()} VISBUY. All rights reserved. An innovation by <strong>Visibyl Technologies</strong>.
          </div>
          <div className="flex items-center gap-4">
            <span className="hover:text-slate-300">Privacy Policy</span>
            <span aria-hidden="true">·</span>
            <span className="hover:text-slate-300">Terms of Service</span>
            <span aria-hidden="true">·</span>
            <span className="hover:text-slate-300">Escrow Disclosures</span>
          </div>
        </div>
      </div>
    
      <div className="mt-6 border-t border-white/10 pt-4 text-center text-[11px] text-slate-500">
        Proudly developed by <a href="https://visibyltechnologies.biz" target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-400 transition-colors hover:text-white">Visibyl Technologies</a>
      </div>
</footer>
  );
};
