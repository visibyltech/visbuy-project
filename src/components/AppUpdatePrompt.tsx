import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Browser } from '@capacitor/browser';
import { Download, Smartphone } from 'lucide-react';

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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 px-3 py-4">
      <section role="dialog" aria-modal="true" aria-labelledby="visbuy-update-title" className="w-full max-w-[280px] rounded-2xl bg-white p-3 shadow-xl">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Smartphone className="h-4 w-4"/></div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Update available</p>
            <h2 id="visbuy-update-title" className="text-sm font-extrabold leading-tight text-slate-900">VISBUY {update.version}</h2>
          </div>
        </div>
        <p className="mt-2 line-clamp-2 text-[11px] leading-4 text-slate-600">{update.notes?.trim() || 'A newer version of VISBUY is ready.'}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={downloadThisVersion} className="flex items-center justify-center gap-1 rounded-lg bg-blue-700 px-2 py-2 text-[11px] font-bold text-white">
            <Download className="h-3.5 w-3.5"/>Update now
          </button>
          <button onClick={dismissThisVersion} className="rounded-lg border border-slate-200 px-2 py-2 text-[11px] font-semibold text-slate-600">Remind me later</button>
        </div>
      </section>
    </div>
  );
};
