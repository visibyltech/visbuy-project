import {createRoot} from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import App from './App.tsx';
import './index.css';

// Apply Android system-bar layout before mounting the storefront to avoid the status bar covering the header.
// Native API traffic must always use the active Vercel production deployment.
const configureNativeStatusBar = async () => {
  if (!Capacitor.isNativePlatform()) return;
  document.documentElement.classList.add('native-app');
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#071a36' });
    await StatusBar.setStyle({ style: Style.Light });
  } catch (error) {
    console.error('VISBUY Android status bar configuration failed:', error);
  }
};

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

void configureNativeStatusBar().finally(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});
