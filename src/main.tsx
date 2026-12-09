import {createRoot} from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import App from './App.tsx';
import './index.css';

// Keep Android system status icons above the WebView instead of overlaying the site header.
// Native API traffic must always use the active Vercel production deployment.
if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('native-app');
  // Keep the Android status bar outside the WebView so it cannot cover the storefront header.
  void StatusBar.setOverlaysWebView({ overlay: false });
  void StatusBar.setBackgroundColor({ color: '#071a36' });
  void StatusBar.setStyle({ style: Style.Light });
}

// Capacitor's bundled WebView has a local origin; route existing API calls to production.
if (Capacitor.isNativePlatform()) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/api/')) input = 'https://visbuy-project.vercel.app' + input;
    else if (input instanceof URL && input.pathname.startsWith('/api/')) input = new URL(input.pathname + input.search, 'https://visbuy-project.vercel.app');
    else if (input instanceof Request) {
      const requestUrl = new URL(input.url);
      if (requestUrl.pathname.startsWith('/api/')) {
        input = new Request(new URL(requestUrl.pathname + requestUrl.search, 'https://visbuy-project.vercel.app'), input);
      }
    }
    return nativeFetch(input, init);
  };
}

if ('serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('VISBUY service worker registration failed:', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
