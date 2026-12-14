import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Browser } from '@capacitor/browser';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { useVisbuy } from '../context/VisbuyContext';

const API_ORIGIN = 'https://visbuy-project.vercel.app';

export const NativePushNotifications: React.FC = () => {
  const { setActiveView } = useVisbuy();
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let disposed = false;
    let stopAuth: (() => void) | undefined;
    let latestToken = '';
    let registrationListener: { remove: () => Promise<void> } | undefined;
    let actionListener: { remove: () => Promise<void> } | undefined;
    let errorListener: { remove: () => Promise<void> } | undefined;
    let receivedListener: { remove: () => Promise<void> } | undefined;

    const registerToken = async (token: string) => {
      const user = auth.currentUser;
      if (!user || disposed || !token) return;
      const idToken = await user.getIdToken();
      const response = await fetch(API_ORIGIN + '/api/notifications/register-device', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken },
        body: JSON.stringify({ token, platform: 'android' }),
      });
      if (!response.ok) throw new Error('Device registration failed (' + response.status + ')');
    };

    const start = async () => {
      registrationListener = await PushNotifications.addListener('registration', ({ value }) => {
        latestToken = value;
        void registerToken(value).catch(error => console.error('VISBUY FCM token registration failed:', error));
      });
      actionListener = await PushNotifications.addListener('pushNotificationActionPerformed', action => {
        const data = action.notification.data || {};
        if (data.action === 'app_update' && String(data.downloadUrl || '').startsWith('https://')) {
          void Browser.open({ url: String(data.downloadUrl) });
          return;
        }
        const link = String(data.link || 'notifications');
        const allowed = ['marketplace', 'customer-dashboard', 'admin-dashboard', 'save-to-buy', 'osusu-hub', 'rent-savings', 'cart', 'notifications'];
        setActiveView(allowed.includes(link) ? link : 'notifications');
      });
      receivedListener = await PushNotifications.addListener('pushNotificationReceived', notification => {
        void LocalNotifications.schedule({ notifications: [{
          id: Math.floor(Date.now() % 2147483000),
          title: notification.title || 'VISBUY update',
          body: notification.body || 'You have a new VISBUY notification.',
          schedule: { at: new Date(Date.now() + 250) },
          extra: notification.data || {},
        }] }).catch(error => console.error('VISBUY foreground notification display failed:', error));
      });
      errorListener = await PushNotifications.addListener('registrationError', error => {
        console.error('VISBUY Firebase Cloud Messaging registration error:', error);
      });
      await PushNotifications.createChannel({ id: 'visbuy_updates', name: 'VISBUY Updates', description: 'Payment confirmations and order updates', importance: 5 });
      stopAuth = onAuthStateChanged(auth, async user => {
        if (!user || disposed) return;
        try {
          let permission = await PushNotifications.checkPermissions();
          if (permission.receive === 'prompt') permission = await PushNotifications.requestPermissions();
          if (permission.receive === 'granted') {
            if (latestToken) await registerToken(latestToken);
            await PushNotifications.register();
          }
        } catch (error) { console.error('VISBUY native notification setup failed:', error); }
      });
    };
    void start().catch(error => console.error('VISBUY push initialization failed:', error));
    return () => {
      disposed = true; stopAuth?.();
      void registrationListener?.remove(); void actionListener?.remove(); void errorListener?.remove(); void receivedListener?.remove();
    };
  }, [setActiveView]);
  return null;
};
