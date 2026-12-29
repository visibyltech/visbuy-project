import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { collection, collectionGroup, doc, getDoc, getDocs, onSnapshot, query, runTransaction, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { ALL_54_AFRICAN_COUNTRIES, AfricanCountry, AFRICAN_COUNTRIES_BY_CODE, formatCurrency, convertAmount } from '../data/africanCountries';
import { Product } from '../data/products';
import {
  CartItem,
  PaymentMode,
  OsusuMember,
  OsusuGroup,
  SaveToBuyPlan,
  BNPLPlan,
  RentSavingsTarget,
  RewardsWallet,
  Order,
  VisbuyNotification,
} from '../types/visbuy';

interface VisbuyContextType {
  // Country & Localization
  currentCountry: AfricanCountry;
  setCountryByCode: (code: string) => void;
  formatPrice: (amountUSD: number) => string;
  toLocalAmount: (amountUSD: number) => number;

  // Active View Navigation
  activeView:
    | 'marketplace'
    | 'categories'
    | 'product-detail'
    | 'osusu-hub'
    | 'save-to-buy'
    | 'rent-savings'
    | 'cart'
    | 'checkout'
    | 'order-success'
    | 'customer-dashboard'
    | 'admin-dashboard'
    | 'support'
    | 'notifications' | 'affiliate-dashboard';
  setActiveView: (view: any) => void;
  selectedProduct: Product | null;
  openProductDetail: (product: Product) => void;

  // Search & Catalog Filters
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  sortBy: 'featured' | 'price-asc' | 'price-desc' | 'rating';
  setSortBy: (sort: 'featured' | 'price-asc' | 'price-desc' | 'rating') => void;

  // Cart & Wishlist
  cart: CartItem[];
  addToCart: (product: Product, mode: PaymentMode, details?: { bnplMonths?: number; saveDeposit?: number; osusuGroupId?: string; saveContributionNgn?: number; saveFrequency?: 'daily' | 'weekly' | 'monthly' }) => void;
  removeFromCart: (productId: string) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  cartTotalUSD: number;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;

  // Osusu Groups
  osusuGroups: OsusuGroup[];
  joinOsusuGroup: (groupId: string, position: number) => Promise<boolean>;
  createOsusuGroup: (data: Partial<OsusuGroup>) => OsusuGroup;
  makeOsusuContribution: (groupId: string, memberUserId: string) => void;
  selectedOsusuGroup: OsusuGroup | null;
  setSelectedOsusuGroup: (group: OsusuGroup | null) => void;

  // Save to Buy
  saveToBuyPlans: SaveToBuyPlan[];
  createSaveToBuyPlan: (product: Product, initialDepositUSD: number, frequency: 'daily' | 'weekly' | 'monthly') => void;
  makeSaveDeposit: (planId: string, amountUSD: number) => void;

  // BNPL
  bnplPlans: BNPLPlan[];
  payBnplInstallment: (planId: string, installmentId: string) => void;
  createBnplPlan: (product: Product, totalAmountUSD: number, downPaymentUSD: number, installmentsCount: number) => void;

  // Rent Savings
  rentSavingsTargets: RentSavingsTarget[];
  createRentSavingsTarget: (target: Partial<RentSavingsTarget>) => void;
  depositRentSavings: (targetId: string, amountUSD: number) => void;

  // Rewards Wallet
  rewardsWallet: RewardsWallet;
  redeemRewardsDiscount: (amountUSD: number) => boolean;
  requestRewardsWithdrawal: (amountUSD: number, bankOrMoMoDetails: string) => { success: boolean; message: string };

  // Orders
  orders: Order[];
  placeOrder: (orderData: Partial<Order>) => Order;
  lastPlacedOrder: Order | null;
  updateOrderStatus: (orderId: string, status: Order['deliveryStatus']) => void;
  cancelOrder: (orderId: string) => Promise<void>;

  // Notifications
  notifications: VisbuyNotification[];
  markNotificationAsRead: (id: string) => void;
  addNotification: (title: string, message: string, type: VisbuyNotification['type']) => void;

  // Payment Simulator Modal
  paymentModal: {
    isOpen: boolean;
    title: string;
    amountUSD: number;
    paymentModeLabel: string;
    paymentContext?: { cartItems?: Array<{ productId: string; quantity: number }>; countryCode: string; deliveryMethod?: string; paymentMode: string; stateOrRegion?: string; osusuGroupId?: string; osusuPosition?: number; saveContributionNgn?: number; saveFrequency?: 'daily' | 'weekly' | 'monthly'; saveToBuyPlanId?: string; gateway?: 'paystack' | 'flutterwave' };
    onSuccess: (payment: { reference: string; amountNgn: number }) => void;
  };
  openPaymentModal: (title: string, amountUSD: number, label: string, onSuccess: (payment: { reference: string; amountNgn: number }) => void, paymentContext?: { cartItems?: Array<{ productId: string; quantity: number }>; countryCode: string; deliveryMethod?: string; paymentMode: string; stateOrRegion?: string; osusuGroupId?: string; osusuPosition?: number; saveContributionNgn?: number; saveFrequency?: 'daily' | 'weekly' | 'monthly'; saveToBuyPlanId?: string; gateway?: 'paystack' | 'flutterwave' }) => void;
  closePaymentModal: () => void;

  // Mobile navigation drawer & country picker
  isCountryModalOpen: boolean;
  setIsCountryModalOpen: (open: boolean) => void;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
}

const VisbuyContext = createContext<VisbuyContextType | undefined>(undefined);

export const VisbuyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Current user's country
  const [currentCountry, setCurrentCountry] = useState<AfricanCountry>(() => {
    return AFRICAN_COUNTRIES_BY_CODE.get('NG') || ALL_54_AFRICAN_COUNTRIES[0];
  });

  const initialView = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('returnTo') === 'checkout' ? 'checkout' : 'marketplace';
  const [activeView, setActiveViewState] = useState<VisbuyContextType['activeView']>(initialView);
  const activeViewRef = useRef<VisbuyContextType['activeView']>(initialView);
  const navigationStackRef = useRef<VisbuyContextType['activeView'][]>([]);

  // Keep a real in-app route stack and mirror it into browser history for Android Back.
  const setActiveView = (view: VisbuyContextType['activeView']) => {
    const currentView = activeViewRef.current;
    if (view === currentView) return;
    activeViewRef.current = view;
    const nextUrl = new URL(window.location.href);
    if (view === 'marketplace') {
      // Returning home is an immediate in-app route change, not another history entry.
      navigationStackRef.current = [];
      nextUrl.searchParams.delete('product');
      window.history.replaceState({ ...(window.history.state || {}), visbuyView: 'marketplace' }, '', nextUrl.toString());
    } else {
      navigationStackRef.current.push(currentView);
      window.history.pushState({ ...(window.history.state || {}), visbuyView: view }, '', nextUrl.toString());
    }
    setActiveViewState(view);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  useEffect(() => {
    window.history.replaceState(
      { ...(window.history.state || {}), visbuyView: initialView },
      '',
      window.location.href
    );
    const handleBrowserBack = (event: PopStateEvent) => {
      const stackedView = navigationStackRef.current.pop();
      const previousView = (event.state?.visbuyView || stackedView || 'marketplace') as VisbuyContextType['activeView'];
      if (previousView === 'product-detail' && !new URLSearchParams(window.location.search).has('product')) {
        activeViewRef.current = 'marketplace';
        setActiveViewState('marketplace');
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      activeViewRef.current = previousView;
      setActiveViewState(previousView);
      setIsMobileMenuOpen(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', handleBrowserBack);

    let cancelled = false;
    let backButtonListener: { remove: () => Promise<void> } | undefined;
    void CapacitorApp.addListener('backButton', () => {
      // Product pages always have a deterministic route back to the marketplace.
      if (activeViewRef.current === 'product-detail') {
        setActiveView('marketplace');
        return;
      }
      if (navigationStackRef.current.length > 0) {
        window.history.back();
        return;
      }
      if (activeViewRef.current !== 'marketplace') {
        activeViewRef.current = 'marketplace';
        const homeUrl = new URL(window.location.href);
        homeUrl.searchParams.delete('product');
        window.history.replaceState({ ...(window.history.state || {}), visbuyView: 'marketplace' }, '', homeUrl.toString());
        setActiveViewState('marketplace');
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      void CapacitorApp.exitApp();
    }).then((listener) => {
      if (cancelled) void listener.remove();
      else backButtonListener = listener;
    }).catch((error) => console.error('VISBUY native back navigation setup failed:', error));

    return () => {
      cancelled = true;
      window.removeEventListener('popstate', handleBrowserBack);
      if (backButtonListener) void backButtonListener.remove();
    };
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = String(params.get('ref') || '').trim().toUpperCase();
    if (!code) return;
    localStorage.setItem('visbuy-affiliate-code', code);
    let visitorId = localStorage.getItem('visbuy-affiliate-visitor');
    if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem('visbuy-affiliate-visitor', visitorId); }
    const productId = String(params.get('product') || '');
    void fetch('/api/affiliate/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, productId, visitorId }) }).catch((error) => console.warn('Affiliate visit tracking unavailable:', error));
  }, []);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All Categories');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'rating'>('featured');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);

  // Keep the signed-in customer's cart across reloads and provider redirects.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCartHydrated(false);
      if (!user) {
        try {
          const guestSaved = sessionStorage.getItem('visbuy-guest-cart-v1');
          const guestCart = guestSaved ? JSON.parse(guestSaved) : [];
          // Preserve products added while Firebase authentication is still resolving.
          setCart((currentCart) => {
            const merged = new Map<string, CartItem>();
            for (const item of [...(Array.isArray(guestCart) ? guestCart : []), ...currentCart]) {
              if (!item?.product?.id) continue;
              const key = item.product.id + ':' + item.selectedPaymentMode;
              const previous = merged.get(key);
              merged.set(key, { ...item, quantity: Number(previous?.quantity || 0) + Number(item.quantity || 0) });
            }
            return Array.from(merged.values());
          });
        } catch (error) {
          console.error('VISBUY guest cart could not be restored:', error);
        }
        setCartHydrated(true);
        return;
      }
      try {
        const saved = localStorage.getItem('visbuy-cart-v1:' + user.uid);
        const parsed = saved ? JSON.parse(saved) : [];
        const guestSaved = sessionStorage.getItem('visbuy-guest-cart-v1');
        const guestCart = guestSaved ? JSON.parse(guestSaved) : [];
        const merged = new Map<string, CartItem>();
        for (const item of [...(Array.isArray(parsed) ? parsed : []), ...(Array.isArray(guestCart) ? guestCart : [])]) {
          if (!item?.product?.id) continue;
          const key = item.product.id + ':' + item.selectedPaymentMode;
          const previous = merged.get(key);
          merged.set(key, { ...item, quantity: Number(previous?.quantity || 0) + Number(item.quantity || 0) });
        }
        const restoredCart = Array.from(merged.values());
        // Merge against the latest in-memory cart so an item added just before
        // the auth callback cannot be replaced by an older saved-cart snapshot.
        setCart((currentCart) => {
          const combined = new Map<string, CartItem>();
          for (const item of [...restoredCart, ...currentCart]) {
            if (!item?.product?.id) continue;
            const key = item.product.id + ':' + item.selectedPaymentMode;
            const previous = combined.get(key);
            combined.set(key, { ...item, quantity: Number(previous?.quantity || 0) + Number(item.quantity || 0) });
          }
          const safeCart = Array.from(combined.values());
          localStorage.setItem('visbuy-cart-v1:' + user.uid, JSON.stringify(safeCart));
          return safeCart;
        });
        sessionStorage.removeItem('visbuy-guest-cart-v1');
      } catch (error) {
        console.error('VISBUY saved cart could not be restored:', error);
        setCart([]);
      } finally {
        setCartHydrated(true);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!cartHydrated) return;
    try {
      if (user) localStorage.setItem('visbuy-cart-v1:' + user.uid, JSON.stringify(cart));
      else sessionStorage.setItem('visbuy-guest-cart-v1', JSON.stringify(cart));
    } catch (error) {
      console.error('VISBUY cart could not be saved locally:', error);
    }
  }, [cart, cartHydrated]);
  const [wishlist, setWishlist] = useState<string[]>([]);

  const [isCountryModalOpen, setIsCountryModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Read the public Osusu collection without a server-side status filter.
  // Capacitor Android WebViews have previously failed to deliver the filtered
  // listener even though the same public collection works in desktop/mobile web.
  // Filter and sort locally so both clients use exactly the same published records.
  const [osusuGroups, setOsusuGroups] = useState<OsusuGroup[]>([]);
  const [selectedOsusuGroup, setSelectedOsusuGroup] = useState<OsusuGroup | null>(null);
  useEffect(() => {
    let active = true;
    const applySnapshot = (snapshot: any) => {
      const groups = snapshot.docs
        .map((entry: any) => {
          const data = entry.data();
          const maxMembers = Number(data.maxMembers || 0);
          const reservedSlots = maxMembers === 8 ? [1] : (Array.isArray(data.reservedSlots) && [2, 3].includes(data.reservedSlots.length) ? data.reservedSlots.map(Number) : [1, 2, 3]);
          const participantCapacity = Math.max(1, maxMembers - reservedSlots.length);
          return { ...data, id: entry.id, status: String(data.status || '').trim().toUpperCase(), members: Array.isArray(data.members) ? data.members : [], maxMembers, reservedSlots, contributionPerCycleUSD: Number((Number(data.totalPriceUSD || 0) / participantCapacity).toFixed(2)) } as OsusuGroup;
        })
        .filter((group: OsusuGroup) => String(group.status || '').trim().toUpperCase() === 'RECRUITING');
      groups.sort((left: OsusuGroup, right: OsusuGroup) => String(left.commencementDate || '').localeCompare(String(right.commencementDate || '')));
      if (active) setOsusuGroups(groups);
      console.info('VISBUY Osusu recruiting circles loaded:', groups.length, 'Firebase project:', db.app.options.projectId);
    };
    // Native Android loads published circles from the same production API as
    // the storefront, avoiding WebView-specific Firestore transport differences.
    if (Capacitor.isNativePlatform()) {
      const controller = new AbortController();
      const loadNativeCircles = async () => {
        try {
          const response = await fetch('https://shop.visibyltechnologies.biz/api/osusu/groups', {
            method: 'GET', cache: 'no-store', signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || 'The Osusu circles could not be loaded.');
          const groups = Array.isArray(result.groups) ? result.groups : [];
          const snapshotLike = { docs: groups.map((group: any) => ({ id: String(group.id), data: () => group })) };
          if (active) applySnapshot(snapshotLike);
        } catch (error) {
          if (!controller.signal.aborted) console.error('VISBUY Android Osusu API read failed:', error);
        }
      };
      void loadNativeCircles();
      return () => { active = false; controller.abort(); };
    }

    // Website keeps the Firestore realtime listener.
    const unsubscribe = onSnapshot(collection(db, 'osusuGroups'), applySnapshot, async (error) => {
      console.error('VISBUY Osusu live listener failed:', error.code, error.message, 'Firebase project:', db.app.options.projectId);
      try {
        const snapshot = await getDocs(collection(db, 'osusuGroups'));
        if (active) applySnapshot(snapshot);
      } catch (fallbackError) {
        console.error('VISBUY Osusu fallback read failed:', fallbackError);
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  // Save to Buy Plans
  const [saveToBuyPlans, setSaveToBuyPlans] = useState<SaveToBuyPlan[]>([]);

  const [bnplPlans, setBnplPlans] = useState<BNPLPlan[]>([]);

  const [rentSavingsTargets, setRentSavingsTargets] = useState<RentSavingsTarget[]>([]);

  const [rewardsWallet, setRewardsWallet] = useState<RewardsWallet>({ userId: '', pointsBalance: 0, equivalentUSD: 0, lifetimeEarnedUSD: 0, transactions: [] });

  // Orders
  const [orders, setOrders] = useState<Order[]>([]);

  const [lastPlacedOrder, setLastPlacedOrder] = useState<Order | null>(null);

  // Orders are account-scoped in Firestore; no seeded/demo orders are shown.
  useEffect(() => {
    let unsubscribeOrders: (() => void) | undefined;
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (unsubscribeOrders) unsubscribeOrders();
      if (!user) { setOrders([]); setLastPlacedOrder(null); return; }
      void (async () => {
        const adminRecord = await getDoc(doc(db, 'adminUsers', user.uid)).catch(() => null);
        const isSuperAdmin = ['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com'].includes(user.email?.toLowerCase() || '');
        const orderCollection = isSuperAdmin || adminRecord?.exists()
          ? collectionGroup(db, 'orders')
          : collection(db, 'users', user.uid, 'orders');
        unsubscribeOrders = onSnapshot(orderCollection, (snapshot) => {
          const rows = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id, ownerUid: entry.ref.parent.parent?.id } as Order));
          rows.sort((left, right) => String(right.id).localeCompare(String(left.id)));
          setOrders(rows);
          setLastPlacedOrder((current) => current ? rows.find((order) => order.id === current.id) || current : null);
        }, (error) => console.error('VISBUY order sync failed:', error));
      })();
    });
    return () => { unsubscribeAuth(); if (unsubscribeOrders) unsubscribeOrders(); };
  }, []);

  // In-App Notifications
  const [notifications, setNotifications] = useState<VisbuyNotification[]>([]);

  // Synchronize payment notifications written by the verified server into the in-app inbox.
  useEffect(() => {
    let stop: (() => void) | undefined;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (stop) stop();
      if (!user) { setNotifications([]); return; }
      stop = onSnapshot(collection(db, 'users', user.uid, 'notifications'), (snapshot) => {
        const serverNotifications = snapshot.docs.map((entry) => {
          const data = entry.data();
          return {
            id: entry.id, title: String(data.title || 'VISBUY update'),
            message: String(data.message || ''),
            type: (['order', 'savings', 'osusu', 'rewards'].includes(data.type) ? data.type : 'order') as VisbuyNotification['type'],
            timestamp: data.timestamp || 'Just now', read: Boolean(data.read), link: typeof data.link === 'string' ? data.link : undefined,
          } as VisbuyNotification;
        });
        persistedSnapshots.current.notifications = JSON.stringify(serverNotifications);
        setNotifications((current) => {
          const localOnly = current.filter((item) => item.id.startsWith('notif-'));
          return [...serverNotifications, ...localOnly.filter((item) => !serverNotifications.some((remote) => remote.id === item.id))];
        });
      }, (error) => console.error('VISBUY notification sync failed:', error));
    });
    return () => { unsubscribe(); if (stop) stop(); };
  }, []);


  // User-owned financial plans, wallet and notifications are synchronized with Firestore.
  const persistedSnapshots = useRef<Record<string, string>>({});
  useEffect(() => {
    let subscriptions: Array<() => void> = [];
    const stopAuth = onAuthStateChanged(auth, (user) => {
      subscriptions.forEach((unsubscribe) => unsubscribe());
      subscriptions = [];
      if (!user) {
        setSaveToBuyPlans([]); setBnplPlans([]); setRentSavingsTargets([]);
        setRewardsWallet({ userId: '', pointsBalance: 0, equivalentUSD: 0, lifetimeEarnedUSD: 0, transactions: [] });
        setNotifications([]);
        return;
      }
      const base = (name: string) => collection(db, 'users', user.uid, name);
      subscriptions.push(onSnapshot(base('saveToBuyPlans'), (snap) => {
        const rows = snap.docs.map((entry) => entry.data() as SaveToBuyPlan);
        persistedSnapshots.current.saveToBuyPlans = JSON.stringify(rows);
        setSaveToBuyPlans(rows);
      }));
      subscriptions.push(onSnapshot(base('bnplPlans'), (snap) => {
        const rows = snap.docs.map((entry) => entry.data() as BNPLPlan);
        persistedSnapshots.current.bnplPlans = JSON.stringify(rows);
        setBnplPlans(rows);
      }));
      subscriptions.push(onSnapshot(base('rentSavingsTargets'), (snap) => {
        const rows = snap.docs.map((entry) => entry.data() as RentSavingsTarget);
        persistedSnapshots.current.rentSavingsTargets = JSON.stringify(rows);
        setRentSavingsTargets(rows);
      }));
      subscriptions.push(onSnapshot(doc(db, 'users', user.uid, 'wallets', 'rewards'), (snap) => {
        if (snap.exists()) setRewardsWallet(snap.data() as RewardsWallet);
        else setRewardsWallet({ userId: user.uid, pointsBalance: 0, equivalentUSD: 0, lifetimeEarnedUSD: 0, transactions: [] });
      }));
    });
    return () => { stopAuth(); subscriptions.forEach((unsubscribe) => unsubscribe()); };
  }, []);

  // Persist state changes under the authenticated account; no demo records are seeded.
  useEffect(() => {
    const uid = auth.currentUser?.uid; if (!uid) return;
    const serialized = JSON.stringify(saveToBuyPlans);
    if (persistedSnapshots.current.saveToBuyPlans === serialized) return;
    persistedSnapshots.current.saveToBuyPlans = serialized;
    saveToBuyPlans.forEach((plan) => void setDoc(doc(db, 'users', uid, 'saveToBuyPlans', plan.id), plan, { merge: true }).catch((error) => console.error(error)));
  }, [saveToBuyPlans]);;
  useEffect(() => {
    const uid = auth.currentUser?.uid; if (!uid) return;
    const serialized = JSON.stringify(bnplPlans);
    if (persistedSnapshots.current.bnplPlans === serialized) return;
    persistedSnapshots.current.bnplPlans = serialized;
    bnplPlans.forEach((plan) => void setDoc(doc(db, 'users', uid, 'bnplPlans', plan.id), plan, { merge: true }).catch((error) => console.error(error)));
  }, [bnplPlans]);;
  useEffect(() => {
    const uid = auth.currentUser?.uid; if (!uid) return;
    const serialized = JSON.stringify(rentSavingsTargets);
    if (persistedSnapshots.current.rentSavingsTargets === serialized) return;
    persistedSnapshots.current.rentSavingsTargets = serialized;
    rentSavingsTargets.forEach((target) => void setDoc(doc(db, 'users', uid, 'rentSavingsTargets', target.id), target, { merge: true }).catch((error) => console.error(error)));
  }, [rentSavingsTargets]);;
  // Rewards wallet is read-only in the client; only trusted payment/rewards processing may change balances.
  useEffect(() => {
    const uid = auth.currentUser?.uid; if (!uid) return;
    const serialized = JSON.stringify(notifications);
    if (persistedSnapshots.current.notifications === serialized) return;
    persistedSnapshots.current.notifications = serialized;
    notifications.forEach((notification) => {
      // Firestore rejects undefined values (notably optional notification.link); omit absent fields before writing.
      const safeNotification = Object.fromEntries(Object.entries(notification).filter(([, value]) => value !== undefined));
      void setDoc(doc(db, 'users', uid, 'notifications', notification.id), safeNotification, { merge: true }).catch((error) => console.error('VISBUY notification save failed:', error));
    });
  }, [notifications]);;



  // Payment Modal State
  const [paymentModal, setPaymentModal] = useState<{
    isOpen: boolean;
    title: string;
    amountUSD: number;
    paymentModeLabel: string;
    paymentContext?: { cartItems?: Array<{ productId: string; quantity: number }>; countryCode: string; deliveryMethod?: string; paymentMode: string; osusuGroupId?: string; osusuPosition?: number; saveContributionNgn?: number; saveFrequency?: 'daily' | 'weekly' | 'monthly'; gateway?: 'paystack' | 'flutterwave' };
    onSuccess: (payment: { reference: string; amountNgn: number }) => void;
  }>({
    isOpen: false,
    title: '',
    amountUSD: 0,
    paymentModeLabel: '',
    paymentContext: undefined,
    onSuccess: () => {},
  });

  const setCountryByCode = (code: string) => {
    const found = AFRICAN_COUNTRIES_BY_CODE.get(code.toUpperCase());
    if (found) {
      setCurrentCountry(found);
      addNotification(
        'Country & Currency Updated',
        `Marketplace localized to ${found.name} (${found.currencyCode} - ${found.currencySymbol}). Prices auto-converted at live interbank rates.`,
        'security'
      );
    }
  };

  const formatPrice = (amountUSD: number) => {
    return formatCurrency(amountUSD, currentCountry);
  };

  const toLocalAmount = (amountUSD: number) => {
    return convertAmount(amountUSD, currentCountry);
  };

  const openProductDetail = (product: Product) => {
    setSelectedProduct(product);
    const currentView = activeViewRef.current;
    const url = new URL(window.location.href);
    url.searchParams.set('product', product.id.replace(/^jumia-/i, ''));
    navigationStackRef.current.push(currentView);
    activeViewRef.current = 'product-detail';
    window.history.pushState({ ...(window.history.state || {}), visbuyView: 'product-detail' }, '', url.toString());
    setActiveViewState('product-detail');
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const addToCart = (
    product: Product,
    mode: PaymentMode,
    details?: { bnplMonths?: number; saveDeposit?: number; osusuGroupId?: string; saveContributionNgn?: number; saveFrequency?: 'daily' | 'weekly' | 'monthly' }
  ) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id && item.selectedPaymentMode === mode);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id && item.selectedPaymentMode === mode
            ? {
                ...item,
                quantity: item.quantity + 1,
                saveToBuyContributionNgn: details?.saveContributionNgn ?? item.saveToBuyContributionNgn,
                saveToBuyFrequency: details?.saveFrequency ?? item.saveToBuyFrequency,
              }
            : item
        );
      }
      return [
        ...prev,
        {
          product,
          quantity: 1,
          selectedPaymentMode: mode,
          bnplDurationMonths: details?.bnplMonths || (mode === 'bnpl' ? 3 : undefined),
          saveToBuyDepositPercent: details?.saveDeposit || (mode === 'saveToBuy' ? 0 : undefined),
          saveToBuyContributionNgn: details?.saveContributionNgn,
          saveToBuyFrequency: details?.saveFrequency || (mode === 'saveToBuy' ? 'daily' : undefined),
          osusuGroupId: details?.osusuGroupId,
        },
      ];
    });

    addNotification(
      'Item Added to Cart',
      `${product.name} added with ${
        mode === 'payNow'
          ? 'Pay Now'
          : mode === 'bnpl'
          ? 'Buy Now, Pay Later'
          : mode === 'saveToBuy'
          ? 'Pay Small Small (from ₦1,000)'
          : 'Osusu Group Purchasing'
      }.`,
      'order'
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const updateCartQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, quantity } : item))
    );
  };

  const clearCart = () => setCart([]);

  const cartTotalUSD = cart.reduce((sum, item) => sum + item.product.basePriceUSD * item.quantity, 0);

  const toggleWishlist = (productId: string) => {
    setWishlist((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  // Osusu Actions
  const joinOsusuGroup = async (groupId: string, position: number): Promise<boolean> => {
    const user = auth.currentUser;
    if (!user) { window.alert('Please sign in or create an account before joining an Osusu group.'); return false; }
    try {
      await runTransaction(db, async (transaction) => {
        const groupRef = doc(db, 'osusuGroups', groupId);
        const snapshot = await transaction.get(groupRef);
        if (!snapshot.exists()) throw new Error('This Osusu group is no longer available.');
        const group = snapshot.data() as OsusuGroup;
        const reservedSlots = Number(group.maxMembers) === 8 ? [1] : (Array.isArray(group.reservedSlots) && [2, 3].includes(group.reservedSlots.length) ? group.reservedSlots : [1, 2, 3]);
        const participantCapacity = Math.max(0, Number(group.maxMembers) - reservedSlots.length);
        if (![8, 10].includes(Number(group.maxMembers))) throw new Error('This Osusu circle has an unsupported group size.');
        if (group.status !== 'RECRUITING' || group.members.length >= participantCapacity) throw new Error('This group is already full or has stopped accepting members.');
        if (!Number.isInteger(position) || position < 1 || position > group.maxMembers || reservedSlots.includes(position)) throw new Error('That Osusu position is reserved or invalid. Choose an available position.');
        if (group.members.some((member) => member.userId === user.uid)) throw new Error('You have already joined this group.');
        if (group.members.some((member) => member.allocationPosition === position)) throw new Error('That allocation position was just taken. Please select another open position.');
        const member: OsusuMember = {
          userId: user.uid,
          name: user.displayName || user.email || 'VISBUY member',
          avatar: '',
          countryCode: currentCountry.code,
          allocationPosition: position,
          paymentStatus: 'PENDING',
          deliveryStatus: 'AWAITING_CYCLE',
          joinedAt: new Date().toISOString(),
        };
        const members = [...group.members, member];
        transaction.update(groupRef, { members, status: members.length >= participantCapacity ? 'ACTIVE' : 'RECRUITING', updatedAt: new Date().toISOString() });
      });
      addNotification('Joined Osusu Group', 'Your membership and allocation position have been saved to VISBUY.', 'osusu');
      return true;
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not join this Osusu group.');
      return false;
    }
  };

  const createOsusuGroup = (data: Partial<OsusuGroup>): OsusuGroup => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in before creating an Osusu group.');
    const isRent = data.purposeType === 'rent';
    const productName = String(data.productName || '').trim();
    const productId = String(data.productId || '').trim();
    const productImage = String(data.productImage || '');
    const maxMembers = Number(data.maxMembers || 8);
    const totalPriceUSD = Number(data.totalPriceUSD || 0);
    if (![8, 10].includes(maxMembers)) throw new Error('Osusu circles must have either 8 or 10 positions.');
    if (!isRent && totalPriceUSD * (ALL_54_AFRICAN_COUNTRIES.find((country) => country.code === 'NG')?.exchangeRateToUSD || 1500) < 50000) throw new Error('Osusu is available only for products priced at ₦50,000 or above.');
    if (!isRent && (!productId || !productName)) throw new Error('Select a currently published product for this Osusu circle.');
    if (!Number.isFinite(totalPriceUSD) || totalPriceUSD <= 0) throw new Error('Enter a valid group target amount.');
    const reservedCount = maxMembers === 8 ? 1 : (crypto.getRandomValues(new Uint32Array(1))[0] % 2) + 2;
    const shuffledPositions = Array.from({ length: maxMembers }, (_, index) => index + 1);
    for (let i = shuffledPositions.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [shuffledPositions[i], shuffledPositions[j]] = [shuffledPositions[j], shuffledPositions[i]]; }
    const reservedSlots = shuffledPositions.slice(0, reservedCount).sort((a, b) => a - b);
    const participantCapacity = maxMembers - reservedSlots.length;
    const contribution = Number((totalPriceUSD / participantCapacity).toFixed(2));
    const newGroup: OsusuGroup = {
      id: `osusu-${crypto.randomUUID()}`,
      purposeType: isRent ? 'rent' : 'product',
      targetDescription: data.targetDescription || (isRent ? data.title : productName),
      title: data.title || `${productName.slice(0, 25)} Circle`,
      productId: isRent ? 'rent-savings' : productId,
      productName: data.productName || (isRent ? data.title || 'Shared rent savings' : productName),
      productImage: data.productImage || (isRent ? '/src/assets/images/rent_savings_home_1793992278571.jpg' : productImage),
      totalPriceUSD,
      maxMembers,
      reservedSlots,
      contributionPerCycleUSD: contribution,
      frequency: data.frequency || 'monthly',
      commencementDate: new Date(Date.now() + 7 * 86400000).toLocaleDateString(),
      status: 'RECRUITING',
      currentCycle: Array.from({ length: maxMembers }, (_, index) => index + 1).find((position) => !reservedSlots.includes(position)) || 1,
      totalCycles: participantCapacity,
      countryCode: currentCountry.code,
      disputeOpen: false,
      members: [],
    };
    void setDoc(doc(db, 'osusuGroups', newGroup.id), { ...newGroup, creatorUid: user.uid, createdAt: new Date().toISOString() })
      .catch((error) => window.alert(error instanceof Error ? error.message : 'Could not publish this Osusu group.'));
    addNotification('Osusu Group Created', 'Your group has been published to the shared Osusu listings.', 'osusu');
    return newGroup;
  };

  const makeOsusuContribution = (groupId: string, memberUserId: string) => {
    setOsusuGroups((prev) =>
      prev.map((g) => {
        if (g.id === groupId) {
          const updatedMembers = g.members.map((m) =>
            m.userId === memberUserId ? { ...m, paymentStatus: 'PAID' as const } : m
          );
          return {
            ...g,
            members: updatedMembers,
          };
        }
        return g;
      })
    );
    addNotification('Osusu Contribution Paid', 'Your cycle contribution was verified and recorded in the group ledger.', 'osusu');
  };

  const nextSaveToBuyDueAt = (frequency: 'daily' | 'weekly' | 'monthly', from = new Date()) => {
    const due = new Date(from);
    if (frequency === 'daily') due.setUTCDate(due.getUTCDate() + 1);
    else if (frequency === 'weekly') due.setUTCDate(due.getUTCDate() + 7);
    else {
      const originalDay = due.getUTCDate();
      due.setUTCDate(1);
      due.setUTCMonth(due.getUTCMonth() + 1);
      const lastDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate();
      due.setUTCDate(Math.min(originalDay, lastDay));
    }
    // Match the daily server check: 08:00 Africa/Lagos (07:00 UTC).
    due.setUTCHours(7, 0, 0, 0);
    return due;
  };

  // Save to Buy Actions
  const createSaveToBuyPlan = (product: Product, initialDepositUSD: number, frequency: 'daily' | 'weekly' | 'monthly') => {
    const newPlan: SaveToBuyPlan = {
      id: `save-${Date.now()}`,
      userId: auth.currentUser?.uid || '',
      productId: product.id,
      productName: product.name,
      productImage: product.images[0],
      totalAmountUSD: product.basePriceUSD,
      minDepositPercent: 0,
      initialDepositUSD,
      totalDepositedUSD: initialDepositUSD,
      frequency,
      nextDepositDue: initialDepositUSD >= product.basePriceUSD ? 'Completed' : frequency === 'daily' ? 'Tomorrow' : frequency === 'weekly' ? 'In 7 days' : 'In 30 days',
      nextDepositDueAt: initialDepositUSD >= product.basePriceUSD ? null : nextSaveToBuyDueAt(frequency).toISOString(),
      status: initialDepositUSD >= product.basePriceUSD ? 'COMPLETED' : 'SAVING',
      deposits: [
        {
          id: `dep-${Date.now()}`,
          date: 'Today',
          amountUSD: initialDepositUSD,
          paymentRef: `DEP-${Math.floor(100000 + Math.random() * 900000)}`,
        },
      ],
    };

    setSaveToBuyPlans((prev) => [newPlan, ...prev]);
    addNotification(
      'Pay Small Small Started',
      `First contribution of ${formatPrice(initialDepositUSD)} received. Your Pay Small Small plan is now active.`,
      'savings'
    );
  };

  const makeSaveDeposit = (planId: string, amountUSD: number) => {
    setSaveToBuyPlans((prev) =>
      prev.map((plan) => {
        if (plan.id === planId) {
          const newTotal = plan.totalDepositedUSD + amountUSD;
          const isComplete = newTotal >= plan.totalAmountUSD;
          const newStatus = isComplete ? 'COMPLETED' : 'SAVING';
          return {
            ...plan,
            totalDepositedUSD: newTotal,
            nextDepositDue: isComplete ? 'Completed' : plan.frequency === 'daily' ? 'Tomorrow' : plan.frequency === 'weekly' ? 'In 7 days' : 'In 30 days',
            nextDepositDueAt: isComplete ? null : nextSaveToBuyDueAt(plan.frequency).toISOString(),
            status: newStatus,
            deposits: [
              ...plan.deposits,
              {
                id: `dep-${Date.now()}`,
                date: 'Today',
                amountUSD,
                paymentRef: `DEP-${Math.floor(100000 + Math.random() * 900000)}`,
              },
            ],
          };
        }
        return plan;
      })
    );

    addNotification(
      'Deposit Verified',
      `Deposit of ${formatPrice(amountUSD)} recorded. View your Pay Small Small plan to monitor remaining progress.`,
      'savings'
    );
  };

  // BNPL Actions
  const createBnplPlan = (product: Product, totalAmountUSD: number, downPaymentUSD: number, installmentsCount: number) => {
    const remainingAmountUSD = Math.max(0, totalAmountUSD - downPaymentUSD);
    const monthlyInstallmentUSD = remainingAmountUSD / installmentsCount;
    const installments = Array.from({ length: installmentsCount }, (_, index) => {
      const due = new Date();
      due.setMonth(due.getMonth() + index + 1);
      return {
        id: `inst-${Date.now()}-${index}`,
        number: index + 1,
        dueDate: due.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        amountUSD: monthlyInstallmentUSD,
        status: 'UPCOMING' as const,
      };
    });
    const plan: BNPLPlan = {
      id: `bnpl-${Date.now()}-${product.id}`,
      orderId: `VB-BNPL-${Date.now()}`,
      productName: product.name,
      totalAmountUSD,
      downPaymentUSD,
      remainingAmountUSD,
      installmentsCount,
      monthlyInstallmentUSD,
      status: 'ACTIVE',
      installments,
    };
    setBnplPlans((prev) => [plan, ...prev]);
    addNotification('BNPL plan activated', `${product.name}: ${installmentsCount} monthly instalments have been scheduled.`, 'order');
  };

  const payBnplInstallment = (planId: string, installmentId: string) => {
    setBnplPlans((prev) =>
      prev.map((plan) => {
        if (plan.id === planId) {
          const updatedInst = plan.installments.map((i) =>
            i.id === installmentId ? { ...i, status: 'PAID' as const, paidAt: 'Today' } : i
          );
          const allPaid = updatedInst.every((i) => i.status === 'PAID');
          return {
            ...plan,
            status: allPaid ? 'SETTLED' : 'ACTIVE',
            installments: updatedInst,
          };
        }
        return plan;
      })
    );
    addNotification('BNPL Installment Paid', 'Your installment has cleared successfully. Credit standing maintained.', 'order');
  };

  // Rent Savings Actions
  const createRentSavingsTarget = (target: Partial<RentSavingsTarget>) => {
    const newTarget: RentSavingsTarget = {
      id: `rent-${Date.now()}`,
      userId: auth.currentUser?.uid || '',
      title: target.title || 'Apartment Rent Target',
      city: target.city || currentCountry.majorCities[0] || 'Capital City',
      countryCode: target.countryCode || currentCountry.code,
      targetAmountUSD: target.targetAmountUSD || 2000,
      savedAmountUSD: target.savedAmountUSD || 100,
      frequency: target.frequency || 'monthly',
      targetDate: target.targetDate || 'Nov 30, 2027',
      createdAt: 'Today',
      status: 'ACTIVE',
      autoSaveEnabled: target.autoSaveEnabled ?? true,
      history: [
        {
          id: `rst-${Date.now()}`,
          date: 'Today',
          amountUSD: target.savedAmountUSD || 100,
          method: 'Initial Target Setup',
          txRef: `RNT-${Math.floor(100000 + Math.random() * 900000)}`,
        },
      ],
    };
    setRentSavingsTargets((prev) => [newTarget, ...prev]);
    addNotification(
      'Rent Savings Target Activated',
      `Target "${newTarget.title}" created. Automatic reminders set for your scheduled contributions.`,
      'savings'
    );
  };

  const depositRentSavings = (targetId: string, amountUSD: number) => {
    setRentSavingsTargets((prev) =>
      prev.map((t) => {
        if (t.id === targetId) {
          const newSaved = t.savedAmountUSD + amountUSD;
          return {
            ...t,
            savedAmountUSD: newSaved,
            status: newSaved >= t.targetAmountUSD ? 'GOAL_MET' : 'ACTIVE',
            history: [
              {
                id: `rst-${Date.now()}`,
                date: 'Today',
                amountUSD,
                method: `${currentCountry.supportedGateways[0]} Deposit`,
                txRef: `RNT-${Math.floor(100000 + Math.random() * 900000)}`,
              },
              ...t.history,
            ],
          };
        }
        return t;
      })
    );
    addNotification('Rent Savings Deposited', `${formatPrice(amountUSD)} added to your rent vault.`, 'savings');
  };

  // Rewards Actions
  const redeemRewardsDiscount = (amountUSD: number): boolean => {
    if (rewardsWallet.equivalentUSD < amountUSD) return false;
    setRewardsWallet((prev) => ({
      ...prev,
      pointsBalance: Math.max(0, prev.pointsBalance - amountUSD * 50),
      equivalentUSD: Math.max(0, prev.equivalentUSD - amountUSD),
      transactions: [
        {
          id: `rwd-${Date.now()}`,
          type: 'REDEEMED',
          amountUSD,
          date: 'Today',
          description: 'Applied discount at checkout',
          status: 'COMPLETED',
        },
        ...prev.transactions,
      ],
    }));
    return true;
  };

  const requestRewardsWithdrawal = (amountUSD: number, details: string) => {
    // Min withdrawal ~ $1.00 (₦1,500 / ₦1,000 threshold)
    if (amountUSD < 1) {
      return { success: false, message: 'Minimum withdrawal amount is ₦1,000 (or equivalent in your currency).' };
    }
    if (rewardsWallet.equivalentUSD < amountUSD) {
      return { success: false, message: 'Insufficient rewards balance.' };
    }
    setRewardsWallet((prev) => ({
      ...prev,
      pointsBalance: Math.max(0, prev.pointsBalance - amountUSD * 50),
      equivalentUSD: Math.max(0, prev.equivalentUSD - amountUSD),
      transactions: [
        {
          id: `rwd-${Date.now()}`,
          type: 'WITHDRAWAL',
          amountUSD,
          date: 'Today',
          description: `Withdrawal payout to ${details}`,
          status: 'PENDING',
        },
        ...prev.transactions,
      ],
    }));
    addNotification(
      'Reward Payout Initiated',
      `Withdrawal of ${formatPrice(amountUSD)} submitted for regulatory clearance and local disbursement.`,
      'rewards'
    );
    return { success: true, message: 'Withdrawal request submitted! Payout will arrive in 1-2 business days.' };
  };

  // Orders Actions
  const placeOrder = (orderData: Partial<Order>): Order => {
    const orderNumber = `VB-${Math.floor(100000 + Math.random() * 900000)}-${currentCountry.code}`;
    const newOrder: Order = {
      id: orderData.id || `ord-${Date.now()}`,
      orderNumber,
      date: 'Today',
      customer: orderData.customer || {
        name: auth.currentUser?.displayName || '',
        email: auth.currentUser?.email || '',
        phone: auth.currentUser?.phoneNumber || '',
        countryCode: currentCountry.code,
        stateOrRegion: currentCountry.majorCities[0],
        city: currentCountry.majorCities[0],
        streetAddress: '',
      },
      items: orderData.items || [...cart],
      subtotalUSD: orderData.subtotalUSD || cartTotalUSD,
      shippingCostUSD: orderData.shippingCostUSD || currentCountry.baseShippingUSD,
      taxUSD: orderData.taxUSD || 0,
      rewardsDiscountUSD: orderData.rewardsDiscountUSD || 0,
      totalUSD: orderData.totalUSD || cartTotalUSD + currentCountry.baseShippingUSD,
      paymentMethod: orderData.paymentMethod || 'Paystack Direct Card',
      paymentReference: orderData.paymentReference,
      paymentAmountKobo: orderData.paymentAmountKobo,
      receiptKey: orderData.receiptKey,
      receiptStatus: orderData.receiptStatus,
      paymentStatus: orderData.paymentStatus || 'PENDING',
      deliveryMethod: orderData.deliveryMethod || 'DOORSTEP_EXPRESS',
      deliveryStatus: 'ORDER_CONFIRMED',
      trackingNumber: `VBLOG-${currentCountry.code}-${Math.floor(10000000 + Math.random() * 90000000)}`,
      estimatedDeliveryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      timeline: [
        { title: 'Order Verified & Secured', location: `VISBUY Hub ${currentCountry.majorCities[0]}`, time: 'Just now', isDone: true },
        { title: 'Warehouse Processing', location: 'Fulfillment Center', time: 'In progress', isDone: false },
        { title: 'Dispatched to Carrier', location: 'Transit Node', time: 'Pending', isDone: false },
        { title: 'Delivered', location: 'Customer Address', time: 'Pending', isDone: false },
      ],
    };

    setOrders((prev) => [newOrder, ...prev]);
    const activeUser = auth.currentUser;
    if (activeUser && (newOrder.paymentStatus !== 'PAID' || Boolean(newOrder.paymentReference))) void setDoc(doc(db, 'users', activeUser.uid, 'orders', newOrder.id), { ...newOrder, ownerUid: activeUser.uid, createdAt: new Date().toISOString() }).catch((error) => console.error('VISBUY order save failed:', error));
    setLastPlacedOrder(newOrder);
    clearCart();

    addNotification(
      newOrder.paymentStatus === 'PENDING' ? 'Order received · payment pending' : 'Order Confirmed! 📦',
      newOrder.paymentStatus === 'PENDING'
        ? `Order #${orderNumber} was received. Your bank transfer receipt is awaiting manual verification.`
        : `Order #${orderNumber} placed successfully. Tracking number ${newOrder.trackingNumber} issued.`,
      'order'
    );

    return newOrder;
  };

  const updateOrderStatus = (orderId: string, status: Order['deliveryStatus']) => {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === orderId) {
          const now = new Date().toISOString();
          const updatedTimeline = [
            ...o.timeline.map((stage) => ({ ...stage, isDone: stage.isDone || (status === 'PROCESSING' && stage.title.toLowerCase().includes('processing')) || (status === 'DISPATCHED' && stage.title.toLowerCase().includes('dispatched')) || (status === 'IN_TRANSIT' && stage.title.toLowerCase().includes('transit')) || (status === 'OUT_FOR_DELIVERY' && stage.title.toLowerCase().includes('delivery')) || (status === 'DELIVERED' && stage.title.toLowerCase().includes('delivered')) })),
            { title: status.replaceAll('_', ' '), location: 'VISBUY fulfilment', time: now, isDone: true },
          ];
          const updatedOrder = { ...o, deliveryStatus: status, timeline: updatedTimeline };
          if (o.ownerUid) void updateDoc(doc(db, 'users', o.ownerUid, 'orders', o.id), { deliveryStatus: status, timeline: updatedTimeline, updatedAt: new Date().toISOString() }).catch((error) => console.error('VISBUY order status save failed:', error));
          return updatedOrder;
        }
        return o;
      })
    );
  };

  const cancelOrder = async (orderId: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user) throw new Error('Sign in to cancel an order.');
    const token = await user.getIdToken();
    const response = await fetch('/api/orders/cancel', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ orderId })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Order cancellation failed.');
    setOrders((prev) => prev.map((order) => order.id === orderId ? { ...order, deliveryStatus: 'CANCELLED', timeline: result.timeline || [...order.timeline, { title: 'Order Cancelled', location: 'VISBUY', time: new Date().toISOString(), isDone: true }] } : order));
  };

  // Notification Actions
  const markNotificationAsRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    const user = auth.currentUser;
    if (user) void updateDoc(doc(db, 'users', user.uid, 'notifications', id), { read: true })
      .catch((error) => console.error('VISBUY notification read state could not be saved:', error));
  };

  const addNotification = (title: string, message: string, type: VisbuyNotification['type']) => {
    const newNotif: VisbuyNotification = {
      id: `notif-${Date.now()}`,
      title,
      message,
      type,
      timestamp: 'Just now',
      read: false,
    };
    setNotifications((prev) => [newNotif, ...prev]);
    const user = auth.currentUser;
    if (user) void user.getIdToken().then((token) => fetch('/api/notifications/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...newNotif, link: 'notifications' }),
    })).then(async (response) => {
      if (!response.ok) throw new Error('Notification API returned HTTP ' + response.status);
      return response.json();
    }).catch((error) => console.error('VISBUY notification push request failed:', error));
  };

  // Payment Modal Helper
  const openPaymentModal = (title: string, amountUSD: number, label: string, onSuccess: (payment: { reference: string; amountNgn: number }) => void, paymentContext?: VisbuyContextType['paymentModal']['paymentContext']) => {
    setPaymentModal({
      isOpen: true,
      title,
      amountUSD,
      paymentModeLabel: label,
      paymentContext,
      onSuccess,
    });
  };

  const closePaymentModal = () => {
    setPaymentModal((prev) => ({ ...prev, isOpen: false }));
  };

  return (
    <VisbuyContext.Provider
      value={{
        currentCountry,
        setCountryByCode,
        formatPrice,
        toLocalAmount,
        activeView,
        setActiveView,
        selectedProduct,
        openProductDetail,
        searchQuery,
        setSearchQuery,
        selectedCategory,
        setSelectedCategory,
        sortBy,
        setSortBy,
        cart,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        clearCart,
        cartTotalUSD,
        wishlist,
        toggleWishlist,
        osusuGroups,
        joinOsusuGroup,
        createOsusuGroup,
        makeOsusuContribution,
        selectedOsusuGroup,
        setSelectedOsusuGroup,
        saveToBuyPlans,
        createSaveToBuyPlan,
        makeSaveDeposit,
        bnplPlans,
        payBnplInstallment,
        createBnplPlan,
        rentSavingsTargets,
        createRentSavingsTarget,
        depositRentSavings,
        rewardsWallet,
        redeemRewardsDiscount,
        requestRewardsWithdrawal,
        orders,
        placeOrder,
        lastPlacedOrder,
        updateOrderStatus,
        cancelOrder,
        notifications,
        markNotificationAsRead,
        addNotification,
        paymentModal,
        openPaymentModal,
        closePaymentModal,
        isCountryModalOpen,
        setIsCountryModalOpen,
        isMobileMenuOpen,
        setIsMobileMenuOpen,
      }}
    >
      {children}
    </VisbuyContext.Provider>
  );
};

export const useVisbuy = () => {
  const context = useContext(VisbuyContext);
  if (!context) {
    throw new Error('useVisbuy must be used within a VisbuyProvider');
  }
  return context;
};
