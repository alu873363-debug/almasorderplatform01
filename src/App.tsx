import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import {
  AppSettings,
  CartItem,
  DistributionDatabase,
  Product,
  Salesperson,
  SessionUser,
} from './types';
import { createInitialDatabase } from './data/seedData';
import {
  adminAdjustStock,
  adminCancelOrder,
  adminDeleteProduct,
  adminDeleteSalesperson,
  adminEditOrder,
  adminImportProducts,
  adminSaveProduct,
  adminSaveSalesperson,
  adminUpdateSettings,
  deleteShopRecord,
  fetchDatabase,
  getActiveSession,
  isSupabaseMode,
  resetDemoDatabase,
  saveShopRecord,
  signOutSession,
  submitAtomicOrder,
  subscribeAuthSignedOut,
  subscribeDatabaseSync,
} from './store/inventoryEngine';
import { ParsedProductRow } from './utils/excel';
import { LoginView } from './components/LoginView';
import { SalespersonWorkspace } from './components/SalespersonWorkspace';
import { AdminWorkspace } from './components/AdminWorkspace';
import { PWAInstallButton } from './components/PWAInstallButton';

const SESSION_KEY = 'almas_order_portal_session_v1';

function readSavedSession(): SessionUser | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionUser;
    if (!parsed || (parsed.role !== 'admin' && parsed.role !== 'salesperson') || !parsed.id) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedSession(session: SessionUser | null) {
  try {
    if (session) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage restriction cleanly
  }
}

const DB_CACHE_KEY = 'almas_order_portal_cache_v2';

function readCachedDb(scope: SessionUser | null): DistributionDatabase | null {
  try {
    const key = scope ? `${DB_CACHE_KEY}_${scope.role}` : `${DB_CACHE_KEY}_public`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DistributionDatabase;
    if (!parsed || !Array.isArray(parsed.products)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedDb(db: DistributionDatabase, scope: SessionUser | null) {
  try {
    const key = scope ? `${DB_CACHE_KEY}_${scope.role}` : `${DB_CACHE_KEY}_public`;
    window.localStorage.setItem(key, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedDb(keepPublic = false) {
  try {
    window.localStorage.removeItem(`${DB_CACHE_KEY}_admin`);
    window.localStorage.removeItem(`${DB_CACHE_KEY}_salesperson`);
    if (!keepPublic) {
      window.localStorage.removeItem(`${DB_CACHE_KEY}_public`);
    }
  } catch {
    // Ignore storage errors
  }
}

export function App() {
  const [user, setUser] = useState<SessionUser | null>(() => readSavedSession());
  const [authChecking, setAuthChecking] = useState(isSupabaseMode);
  const [db, setDb] = useState<DistributionDatabase>(() => readCachedDb(readSavedSession()) || createInitialDatabase());
  const [loadingDb, setLoadingDb] = useState(() => readCachedDb(readSavedSession()) === null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Verify real Supabase Auth session on startup and watch sign-out events
  useEffect(() => {
    if (!isSupabaseMode) return;
    let active = true;
    void getActiveSession()
      .then((sessionUser) => {
        if (!active) return;
        writeSavedSession(sessionUser);
        setUser(sessionUser);
        if (!sessionUser) clearCachedDb(true);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    const unsubAuth = subscribeAuthSignedOut(() => {
      writeSavedSession(null);
      clearCachedDb(true);
      setUser(null);
    });

    return () => {
      active = false;
      unsubAuth();
    };
  }, []);

  // Role-scoped initial load + live sync (Supabase Realtime or local SSE)
  useEffect(() => {
    if (authChecking) return;
    let mounted = true;
    const activeScope = user;
    void fetchDatabase(activeScope)
      .then((initial) => {
        if (!mounted) return;
        setDb(initial);
        writeCachedDb(initial, activeScope);
        setLoadingDb(false);
      })
      .catch(() => {
        if (!mounted) return;
        // Keep displaying cached catalog if device is offline or temporarily disconnected
        setLoadingDb(false);
      });

    const unsubscribe = subscribeDatabaseSync((freshDb) => {
      if (!mounted) return;
      setDb(freshDb);
      writeCachedDb(freshDb, activeScope);
    }, activeScope);

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [authChecking, user?.role, user?.id]);

  // Enforce real-time salesperson name and access status changes from Admin (wait until initial DB finishes loading)
  useEffect(() => {
    if (loadingDb || !user || user.role !== 'salesperson') return;
    const sp = db.salespersons.find((s) => s.id === user.id);
    if (!sp || sp.status !== 'Active') {
      writeSavedSession(null);
      clearCachedDb(true);
      setUser(null);
      showToast('Your salesperson access was disabled by Administrator.');
      return;
    }
    if (sp.name !== user.name) {
      const updated = { ...user, name: sp.name };
      writeSavedSession(updated);
      setUser(updated);
    }
  }, [loadingDb, db.salespersons, user, showToast]);

  const handleManualSync = async () => {
    const fresh = await fetchDatabase(user);
    setDb(fresh);
    writeCachedDb(fresh, user);
    showToast('Live inventory synced');
  };

  const handleConfirmOrder = async (shopName: string, cartItems: CartItem[], notes: string) => {
    if (!user) return { success: false, message: 'Session expired. Please sign in again.' };
    const { result, db: nextDb } = await submitAtomicOrder(user, shopName, cartItems, notes);
    setDb(nextDb);
    if (result.success && result.order) {
      showToast(`Order ${result.order.orderId} confirmed`);
      return { success: true, order: result.order };
    }
    return {
      success: false,
      message: result.message || 'Insufficient stock. Quantities updated.',
    };
  };

  const handleSaveProduct = async (payload: Omit<Product, 'id'> & { id?: string }) => {
    const res = await adminSaveProduct(payload);
    setDb(res.db);
    return { success: res.success, message: res.message };
  };

  const handleAdjustStock = async (productId: string, deltaQty: number, note: string) => {
    const res = await adminAdjustStock(productId, deltaQty, note);
    setDb(res.db);
    return { success: res.success, message: res.message };
  };

  const handleDeleteProduct = async (productId: string) => {
    const nextDb = await adminDeleteProduct(productId);
    setDb(nextDb);
  };

  const handleImportProducts = async (rows: ParsedProductRow[], mode: 'merge' | 'replace') => {
    const res = await adminImportProducts(rows, mode);
    setDb(res.db);
    return res.importedCount;
  };

  const handleSaveSalesperson = async (payload: Omit<Salesperson, 'id'> & { id?: string }) => {
    const res = await adminSaveSalesperson(payload);
    setDb(res.db);
    return { success: res.success, message: res.message };
  };

  const handleDeleteSalesperson = async (id: string) => {
    const nextDb = await adminDeleteSalesperson(id);
    setDb(nextDb);
  };

  const handleEditOrder = async (
    orderId: string,
    shopName: string,
    notes: string,
    items: { productId: string; qty: number; price?: number }[]
  ) => {
    const res = await adminEditOrder(orderId, shopName, notes, items);
    setDb(res.db);
    return { success: res.success, message: res.message };
  };

  const handleCancelOrder = async (orderId: string, reason: string) => {
    const res = await adminCancelOrder(orderId, reason);
    setDb(res.db);
    return { success: res.success, message: res.message };
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const nextDb = await adminUpdateSettings(patch);
    setDb(nextDb);
  };

  const handleResetDemo = async () => {
    const nextDb = await resetDemoDatabase();
    setDb(nextDb);
  };

  const handleSaveShop = async (payload: {
    id?: string;
    name: string;
    area?: string;
    phone?: string;
  }) => {
    const res = await saveShopRecord(user?.name || 'Salesperson', payload, user);
    setDb(res.db);
    if (res.success && res.shop) {
      showToast(`Saved shop "${res.shop.name}"`);
    }
    return { success: res.success, message: res.message, shop: res.shop };
  };

  const handleDeleteShop = async (shopId: string) => {
    const nextDb = await deleteShopRecord(shopId);
    setDb(nextDb);
    showToast('Shop removed');
  };

  if (authChecking || loadingDb) {
    return (
      <div className="min-h-screen bg-[#F1F5FB] flex items-center justify-center text-sm font-semibold text-blue-700">
        Syncing centralized inventory...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView
          salespersons={db.salespersons}
          settings={db.settings}
          useSupabaseAuth={isSupabaseMode}
          onLoginSuccess={(loggedIn) => {
            writeSavedSession(loggedIn);
            setUser(loggedIn);
          }}
        />
        {toast && (
          <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0B1220] px-4 py-2.5 text-xs font-medium text-white shadow-lg">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F1F5FB] text-[#0B1220]">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 lg:px-6">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-teal-500 text-white shadow-sm shrink-0">
              <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M3 7.5L12 3l9 4.5-9 4.5-9-4.5z" />
                <path d="M3 12.5L12 17l9-4.5" />
                <path d="M3 17.5L12 22l9-4.5" />
              </svg>
            </div>
            <span className="text-base font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap">
              {db.settings.companyName}
            </span>
          </div>

          {/* Zone 2: Unboxed User & Live Sync Info */}
          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 whitespace-nowrap">
            <span className="font-semibold text-[#0F172A]">{user.name}</span>
            <span aria-hidden="true">·</span>
            <span>{user.role === 'admin' ? 'Administrator' : 'Salesperson'}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => void handleManualSync()}
              className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Live Sync</span>
            </button>
          </div>

          {/* Zone 3: Primary Session Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void handleManualSync()}
              aria-label="Sync stock"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 sm:hidden"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                void signOutSession();
                writeSavedSession(null);
                clearCachedDb(true);
                setUser(null);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {user.role === 'salesperson' ? (
          <SalespersonWorkspace
            user={user}
            products={db.products}
            shops={db.shops}
            orders={db.orders}
            settings={db.settings}
            onConfirmOrder={handleConfirmOrder}
            onSaveShop={handleSaveShop}
            onDeleteShop={handleDeleteShop}
            canManageShops={!isSupabaseMode}
          />
        ) : (
          <AdminWorkspace
            db={db}
            useSupabaseAuth={isSupabaseMode}
            onSaveProduct={handleSaveProduct}
            onAdjustStock={handleAdjustStock}
            onDeleteProduct={handleDeleteProduct}
            onImportProducts={handleImportProducts}
            onSaveSalesperson={handleSaveSalesperson}
            onDeleteSalesperson={handleDeleteSalesperson}
            onEditOrder={handleEditOrder}
            onCancelOrder={handleCancelOrder}
            onUpdateSettings={handleUpdateSettings}
            onResetDemo={handleResetDemo}
            onToast={showToast}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0B1220] px-4 py-2.5 text-xs font-semibold text-white shadow-xl lg:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
