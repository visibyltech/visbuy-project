import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Browser } from '@capacitor/browser';
import { Download, X, Smartphone } from 'lucide-react';

import appPackage from '../../package.json';

// Keep the native app's installed version aligned with the release version built by CI.
const CURRENT_APP_VERSION = appPackage.version;
type UpdateInfo = { version: string; downloadUrl: string; notes?: string; publishedAt?: string };

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(part => Number(part) || 0);
  const b = right.split('.').map(part => Number(part) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference) return difference;
  }
  return 0;
}

export const AppUpdatePrompt: React.FC = () => {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let disposed = false;
    let notificationListener: { remove: () => Promise<void> } | undefined;

    const checkForUpdate = async () => {
      try {
        const response = await fetch('/api/app-update', { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json() as UpdateInfo;
        if (disposed || !result.version || !result.downloadUrl || compareVersions(result.version, CURRENT_APP_VERSION) <= 0) return;
        const dismissedKey = 'visbuy-update-dismissed:' + result.version;
        if (localStorage.getItem(dismissedKey)) return;
        setUpdate(result);

        const notifiedKey = 'visbuy-update-notified:' + result.version;
        if (localStorage.getItem(notifiedKey)) return;
        let permission = await LocalNotifications.checkPermissions();
        if (permission.display === 'prompt') permission = await LocalNotifications.requestPermissions();
        if (permission.display === 'granted') {
          await LocalNotifications.schedule({
            notifications: [{
              id: 71001,
              title: 'VISBUY update available',
              body: 'Version ' + result.version + ' is ready. Tap to download the latest app.',
              schedule: { at: new Date(Date.now() + 1000) },
              extra: { downloadUrl: result.downloadUrl },
            }],
          });
          localStorage.setItem(notifiedKey, '1');
        }
      } catch (error) {
        console.warn('VISBUY app update check failed:', error);
      }
    };

    void (async () => {
      notificationListener = await LocalNotifications.addListener('localNotificationActionPerformed', action => {
        const url = String(action.notification.extra?.downloadUrl || '');
        if (url.startsWith('https://')) void Browser.open({ url });
      });
      await checkForUpdate();
    })();

    const timer = window.setInterval(() => void checkForUpdate(), 4 * 60 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void checkForUpdate(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void notificationListener?.remove();
    };
  }, []);

  const dismissThisVersion = () => {
    if (update?.version) localStorage.setItem('visbuy-update-dismissed:' + update.version, '1');
    setDismissed(true);
  };
  const downloadThisVersion = () => {
    if (update?.version) localStorage.setItem('visbuy-update-dismissed:' + update.version, '1');
    setDismissed(true);
    if (update?.downloadUrl) void Browser.open({ url: update.downloadUrl });
  };

  if (!update || dismissed) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 px-4 py-6">
      <section role="dialog" aria-modal="true" aria-labelledby="visbuy-update-title" className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Smartphone className="h-6 w-6"/></div>
          <button onClick={dismissThisVersion} aria-label="Close update notice" className="rounded-full p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5"/></button>
        </div>
        <p className="mt-4 text-xs font-bold uppercase tracking-widest text-blue-700">New version available</p>
        <h2 id="visbuy-update-title" className="mt-1 text-2xl font-extrabold text-slate-900">Update VISBUY to {update.version}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{update.notes?.trim() || 'This update includes improvements and fixes for your VISBUY app.'}</p>
        <button onClick={downloadThisVersion} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3.5 font-bold text-white">
          <Download className="h-5 w-5"/>Download update
        </button>
        <p className="mt-3 text-xs leading-5 text-slate-500">Android will ask you to confirm installation after the APK downloads. VISBUY cannot silently install an app update without your approval.</p>
        <button onClick={dismissThisVersion} className="mt-2 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-500">Remind me later</button>
      </section>
    </div>
  );
};
