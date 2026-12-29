/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { VisbuyProvider, useVisbuy } from './context/VisbuyContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { CountryModal } from './components/CountryModal';
import { PaymentModal } from './components/PaymentModal';
import { MarketplaceView } from './components/MarketplaceView';
import { CategoriesView } from './components/CategoriesView';
import { ProductDetailView } from './components/ProductDetailView';
import { OsusuHubView } from './components/OsusuHubView';
import { SaveToBuyView } from './components/SaveToBuyView';
import { RentSavingsView } from './components/RentSavingsView';
import { CartView } from './components/CartView';
import { CheckoutView } from './components/CheckoutView';
import { OrderSuccessView } from './components/OrderSuccessView';
import { CustomerDashboardView } from './components/CustomerDashboardView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { SupportView } from './components/SupportView';
import { NativePushNotifications } from './components/NativePushNotifications';
import { NotificationsView } from './components/NotificationsView';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';
import { AffiliateDashboardView } from './components/AffiliateDashboardView';
import { PaymentSuccessToast } from './components/PaymentSuccessToast';

class MainContentErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error: Error) { console.error('VISBUY page rendering failed:', error); }
  render() {
    if (this.state.hasError) return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">This page could not be loaded</h1>
        <p className="text-sm text-slate-600">Your cart and account have not been intentionally cleared. Please return to the store and try again.</p>
        <button type="button" onClick={() => { this.setState({ hasError: false }); window.location.assign('/'); }} className="rounded-xl bg-[#0047FF] px-6 py-3 font-semibold text-white">Return to VISBUY</button>
      </div>
    );
    return this.props.children;
  }
}

const MainContent: React.FC = () => {
  const { activeView } = useVisbuy();

  return (
    <main className="min-h-screen flex flex-col justify-between pb-20 md:pb-0">
      <div className="flex-1">
        <MainContentErrorBoundary>
        {activeView === 'marketplace' && <MarketplaceView />}
        {activeView === 'categories' && <CategoriesView />}
        {activeView === 'product-detail' && <ProductDetailView />}
        {activeView === 'osusu-hub' && <OsusuHubView />}
        {activeView === 'save-to-buy' && <SaveToBuyView />}
        {activeView === 'rent-savings' && <RentSavingsView />}
        {activeView === 'cart' && <CartView />}
        {activeView === 'checkout' && <CheckoutView />}
        {activeView === 'order-success' && <OrderSuccessView />}
        {activeView === 'customer-dashboard' && <CustomerDashboardView />}
        {activeView === 'admin-dashboard' && <AdminDashboardView />}
        {activeView === 'affiliate-dashboard' && <AffiliateDashboardView />}
        {activeView === 'support' && <SupportView />}
        {activeView === 'notifications' && <NotificationsView />}
        </MainContentErrorBoundary>
      </div>
      {activeView !== 'categories' && <Footer />}
    </main>
  );
};

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean; error?: Error }> {
  state = { failed: false, error: undefined as Error | undefined };
  static getDerivedStateFromError(error: Error) { return { failed: true, error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('VISBUY application crashed:', error, info.componentStack); }
  render() {
    if (this.state.failed) return <div className="min-h-screen bg-slate-50 px-5 py-16 text-center"><h1 className="text-xl font-bold text-slate-900">VISBUY loading error</h1><p className="mx-auto mt-3 max-w-md text-slate-600">The app caught a frontend error. Your cart and account data are not deliberately cleared.</p><details className="mx-auto mt-4 max-w-xl rounded-lg bg-white p-3 text-left text-xs text-red-700"><summary>Technical error details</summary><pre className="mt-2 whitespace-pre-wrap break-words">{this.state.error?.message || 'No error message captured'}</pre></details><button onClick={() => window.location.assign('/?recover=' + Date.now())} className="mt-6 rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white">Reload VISBUY</button></div>;
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
    <VisbuyProvider>
      <NativePushNotifications />
      <PaymentSuccessToast />
      <AppUpdatePrompt />
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans flex flex-col">
        <Navbar />
        <MainContent />
        <CountryModal />
        <PaymentModal />
      </div>
    </VisbuyProvider>
    </AppErrorBoundary>
  );
}
