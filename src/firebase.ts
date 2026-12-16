import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { Capacitor } from '@capacitor/core';

// Firebase web configuration for the VISBUY project.
// These client configuration values identify the Firebase project; access is
// controlled by Firebase Authentication and the Firestore/Storage security rules.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAq87TdQ3oZL-6OdxLPEzQmlzoBSqlO0iY',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'visbuy-3d76d.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'visbuy-3d76d',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'visbuy-3d76d.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '933939078800',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:933939078800:web:4b6ad97a5c0be9a82f1a15',
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
// Android WebView can drop Firestore's streaming Listen transport. Force HTTP long-polling
// only in the native shell; keep the normal streaming transport on the website.
export const db = Capacitor.isNativePlatform()
  ? initializeFirestore(firebaseApp, { experimentalForceLongPolling: true })
  : getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);

export default firebaseApp;
