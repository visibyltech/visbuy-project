import React, { useEffect, useState } from 'react';
import { Download, X, Share, PlusSquare } from 'lucide-react';

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export const InstallAppPrompt: React.FC = () => {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [ios, setIos] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone || localStorage.getItem('visbuy-install-dismissed') === '1') return;

    const isIosDevice = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    setIos(isIosDevice);
    if (isIosDevice) {
      setVisible(true);
      return;
    }

    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
      setVisible(true);
    };
    const handleInstalled = () => {
      setVisible(false);
      setPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    localStorage.setItem('visbuy-install-dismissed', '1');
  };

  const install = async () => {
    if (ios) {
      setShowIosSteps(true);
      return;
    }
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') setVisible(false);
    setPromptEvent(null);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-[82px] md:bottom-5 right-3 left-3 sm:left-auto sm:right-5 z-[60] sm:max-w-sm rounded-2xl border border-blue-100 bg-white p-4 shadow-2xl">
      <button onClick={dismiss} aria-label="Dismiss install prompt" className="absolute right-3 top-3 rounded-full p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
      <div className="flex items-center gap-3 pr-6">
        <img src="/assets/aistudio/file_000000003fcc81f48a1417e03ba4b722_39cea0f0.png" alt="VISBUY app icon" className="h-12 w-12 rounded-xl object-cover" />
        <div><p className="font-extrabold text-slate-900">Install VISBUY</p><p className="text-xs text-slate-500">Shop smart. Pay your way. Open it like an app.</p></div>
      </div>
      {showIosSteps ? (
        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          <p className="font-bold mb-2">Add VISBUY to your iPhone</p>
          <p className="flex items-center gap-2"><Share className="h-4 w-4" /> 1. Tap the Share button in Safari.</p>
          <p className="flex items-center gap-2 mt-2"><PlusSquare className="h-4 w-4" /> 2. Choose “Add to Home Screen”, then tap Add.</p>
        </div>
      ) : (
        <button onClick={install} disabled={!ios && !promptEvent} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0757ee] px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
          <Download className="h-4 w-4" /> {ios ? 'How to install on iPhone' : 'Install app'}
        </button>
      )}
      <p className="mt-2 text-center text-[10px] text-slate-400">You can close this message anytime.</p>
    </div>
  );
};
