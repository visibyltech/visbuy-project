importScripts('https://www.gstatic.com/firebasejs/12.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.6.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyAq87TdQ3oZL-6OdxLPEzQmlzoBSqlO0iY',
  authDomain: 'visbuy-3d76d.firebaseapp.com',
  projectId: 'visbuy-3d76d',
  storageBucket: 'visbuy-3d76d.firebasestorage.app',
  messagingSenderId: '933939078800',
  appId: '1:933939078800:web:4b6ad97a5c0be9a82f1a15'
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || 'VISBUY';
  const options = {
    body: payload.notification?.body || 'You have a new update.',
    icon: '/assets/aistudio/file_000000003fcc81f48a1417e03ba4b722_39cea0f0.png',
    data: payload.data || { link: '/' },
    tag: payload.data?.reference || 'visbuy-update'
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const link = event.notification.data?.link || '/';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    for (const client of windows) {
      if ('focus' in client) { client.navigate(link.startsWith('/') ? link : '/'); return client.focus(); }
    }
    return clients.openWindow(link.startsWith('/') ? link : '/');
  }));
});
