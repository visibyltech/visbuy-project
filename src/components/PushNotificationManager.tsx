import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { BellRing, X } from 'lucide-react';
import { auth, db, firebaseApp } from '../firebase';

const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;

export const PushNotificationManager: React.FC = () => {
  const [uid, setUid] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(false);

  useEffect(() => onAuthStateChanged(auth, user => {
    setUid(user?.uid || '');
    setVisible(Boolean(user) && (typeof Notification === 'undefined' || Notification.permission !== 'granted'));
  }), []);

  useEffect(() => {
    if (!uid || !('serviceWorker' in navigator) || !vapidKey || Notification.permission !== 'granted') return;
    let stop: (() => void) | undefined;
    void (async () => {
      try {
        if (!(await isSupported())) return;
        const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        const messaging = getMessaging(firebaseApp);
        const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
        if (!token || auth.currentUser?.uid !== uid) return;
        const tokenId = token.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140);
        await setDoc(doc(db, 'users', uid, 'pushTokens', tokenId), { token, platform: 'web-pwa', updatedAt: new Date().toISOString() }, { merge: true });
        setEnabled(true);
        stop = onMessage(messaging, payload => {
          const title = payload.notification?.title || 'VISBUY';
          const body = payload.notification?.body || 'You have a new update.';
          if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/assets/aistudio/file_000000003fcc81f48a1417e03ba4b722_39cea0f0.png' });
        });
      } catch (error) {
        console.error('VISBUY push setup failed:', error);
        setMessage('Phone notifications could not be activated on this device yet.');
      }
    })();
    return () => stop?.();
  }, [uid]);

  const enable = async () => {
    if (!uid) return;
    if (!vapidKey) {
      setMessage('Phone notifications need the Firebase Web Push certificate key to be added to Vercel as VITE_FIREBASE_VAPID_KEY.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      if (!(await isSupported())) throw new Error('This browser or installed app does not support web push notifications.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Please allow notifications in your phone settings to receive VISBUY alerts.');
      const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
      const messaging = getMessaging(firebaseApp);
      const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
      if (!token) throw new Error('Your phone did not provide a push notification token.');
      const tokenId = token.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140);
      await setDoc(doc(db, 'users', uid, 'pushTokens', tokenId), { token, platform: 'web-pwa', updatedAt: new Date().toISOString() }, { merge: true });
      setEnabled(true); setVisible(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not enable phone notifications.');
    } finally { setBusy(false); }
  };

  if (!uid || (!visible && !message && !enabled)) return null;
  return (
    <div className="fixed z-[65] bottom-24 right-3 left-3 sm:left-auto sm:right-5 sm:max-w-sm rounded-2xl border border-blue-100 bg-white p-4 shadow-xl">
      <button onClick={() => { setVisible(false); setMessage(''); }} className="absolute right-3 top-3 p-1 text-slate-400" aria-label="Close notification prompt"><X className="w-4 h-4" /></button>
      <div className="flex items-center gap-2 pr-6"><BellRing className="w-5 h-5 text-[#0757ee]" /><strong className="text-sm text-slate-900">VISBUY phone notifications</strong></div>
      {enabled ? <p className="mt-2 text-xs text-emerald-700">This device is registered for VISBUY push notifications.</p> : <p className="mt-2 text-xs text-slate-600">Enable alerts for successful payments, order updates and Pay Small Small reminders.</p>}
      {message && <p role="alert" className="mt-2 text-xs text-amber-800">{message}</p>}
      {!enabled && <button onClick={() => void enable()} disabled={busy} className="mt-3 w-full rounded-xl bg-[#0757ee] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Enabling…' : 'Enable phone notifications'}</button>}
    </div>
  );
};
