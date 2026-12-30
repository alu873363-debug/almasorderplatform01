import {
  AppSettings,
  CartItem,
  DistributionDatabase,
  OrderSubmitResult,
  Product,
  Salesperson,
  SessionUser,
  Shop,
} from '../types';
import { createInitialDatabase } from '../data/seedData';
import { ParsedProductRow } from '../utils/excel';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  sbAdjustStock,
  sbAuthenticate,
  sbCancelOrder,
  sbDeleteProduct,
  sbDeleteShop,
  sbDisableSalesperson,
  sbEditOrder,
  sbFetchDatabase,
  sbGetActiveSession,
  sbImportProducts,
  sbOnAuthStateChange,
  sbSaveProduct,
  sbSaveSalesperson,
  sbSaveShop,
  sbSignOut,
  sbSubmitOrder,
  sbSubscribeSync,
  sbUpdateSettings,
} from './supabaseService';

export const isSupabaseMode = isSupabaseConfigured;

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    throw new Error(`Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

function buildDbUrl(scope?: SessionUser | null): string {
  if (!scope) return '/api/db?role=login';
  if (scope.role === 'salesperson') {
    return `/api/db?role=salesperson&userId=${encodeURIComponent(scope.id)}`;
  }
  return '/api/db?role=admin';
}

export async function getActiveSession(): Promise<SessionUser | null> {
  if (isSupabaseConfigured) {
    return sbGetActiveSession();
  }
  return null;
}

export async function signOutSession(): Promise<void> {
  if (isSupabaseConfigured) {
    await sbSignOut();
  }
}

export function subscribeAuthSignedOut(onSignedOut: () => void): () => void {
  if (isSupabaseConfigured) {
    return sbOnAuthStateChange(onSignedOut);
  }
  return () => {};
}

export async function fetchDatabase(scope?: SessionUser | null): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbFetchDatabase(scope);
  }
  try {
    return await apiJson<DistributionDatabase>(buildDbUrl(scope));
  } catch {
    return createInitialDatabase();
  }
}

export function subscribeDatabaseSync(
  onSync: (db: DistributionDatabase) => void,
  scope?: SessionUser | null
): () => void {
  if (isSupabaseConfigured) {
    return sbSubscribeSync(onSync, scope);
  }
  if (typeof window === 'undefined') return () => {};

  let active = true;
  let lastRevision = -1;
  let pulling = false;
  let sseConnected = false;

  const pullLatest = async () => {
    if (!active || pulling) return;
    pulling = true;
    try {
      const db = await apiJson<DistributionDatabase>(buildDbUrl(scope));
      if (!active) return;
      if (db.revision !== lastRevision) {
        lastRevision = db.revision;
        onSync(db);
      }
    } catch {
      // Transient network hiccup; next SSE or poll retries automatically
    } finally {
      pulling = false;
    }
  };

  const checkVersionAndPull = async () => {
    if (!active || pulling || (typeof document !== 'undefined' && document.hidden)) return;
    try {
      const ver = await apiJson<{ revision: number }>('/api/version');
      if (!active) return;
      if (ver.revision !== lastRevision) {
        await pullLatest();
      }
    } catch {
      // Transient network hiccup
    }
  };

  let es: EventSource | null = null;
  if (typeof EventSource !== 'undefined') {
    es = new EventSource('/api/stream');
    es.onopen = () => {
      sseConnected = true;
    };
    es.onerror = () => {
      sseConnected = false;
    };
    es.onmessage = (evt) => {
      try {
        const meta = JSON.parse(evt.data) as {
          revision?: number;
          db?: DistributionDatabase;
        };
        if (meta.db && typeof meta.db.revision === 'number') {
          if (meta.db.revision !== lastRevision) {
            lastRevision = meta.db.revision;
            onSync(meta.db);
          }
          return;
        }
        if (typeof meta.revision === 'number' && meta.revision !== lastRevision) {
          void pullLatest();
        }
      } catch {
        void pullLatest();
      }
    };
  }

  const pollTimer = window.setInterval(() => {
    if (!sseConnected) {
      void checkVersionAndPull();
    }
  }, 5000);

  const handleFocus = () => void checkVersionAndPull();
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') void checkVersionAndPull();
  };

  window.addEventListener('focus', handleFocus);
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    active = false;
    es?.close();
    window.clearInterval(pollTimer);
    window.removeEventListener('focus', handleFocus);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}

export async function authenticateUser(
  role: 'admin' | 'salesperson',
  identifier: string,
  pin: string,
  signal?: AbortSignal,
  emailOverride?: string
): Promise<{ success: boolean; user?: SessionUser; message?: string }> {
  if (isSupabaseConfigured) {
    return sbAuthenticate(role, identifier, pin, emailOverride);
  }
  return apiJson<{ success: boolean; user?: SessionUser; message?: string }>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ role, identifier, pin }),
    signal,
  });
}

export async function submitAtomicOrder(
  user: SessionUser,
  shopName: string,
  cartItems: CartItem[],
  notes: string
): Promise<{ result: OrderSubmitResult; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbSubmitOrder(user, shopName, cartItems, notes);
  }
  return apiJson<{ result: OrderSubmitResult; db: DistributionDatabase }>('/api/orders', {
    method: 'POST',
    body: JSON.stringify({ user, shopName, cartItems, notes }),
  });
}

export async function adminSaveProduct(
  payload: Omit<Product, 'id'> & { id?: string }
): Promise<{ success: boolean; message?: string; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbSaveProduct(payload);
  }
  return apiJson('/api/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminAdjustStock(
  productId: string,
  deltaQty: number,
  note: string
): Promise<{ success: boolean; message?: string; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbAdjustStock(productId, deltaQty, note);
  }
  return apiJson(`/api/products/${encodeURIComponent(productId)}/adjust`, {
    method: 'POST',
    body: JSON.stringify({ deltaQty, note }),
  });
}

export async function adminDeleteProduct(productId: string): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbDeleteProduct(productId);
  }
  const res = await apiJson<{ success: boolean; db: DistributionDatabase }>(
    `/api/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' }
  );
  return res.db;
}

export async function adminImportProducts(
  rows: ParsedProductRow[],
  mode: 'merge' | 'replace'
): Promise<{ importedCount: number; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbImportProducts(rows, mode);
  }
  return apiJson('/api/products/import', {
    method: 'POST',
    body: JSON.stringify({ rows, mode }),
  });
}

export async function adminSaveSalesperson(
  payload: Omit<Salesperson, 'id'> & { id?: string }
): Promise<{ success: boolean; message?: string; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbSaveSalesperson(payload);
  }
  return apiJson('/api/salespersons', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminDeleteSalesperson(id: string): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbDisableSalesperson(id);
  }
  const res = await apiJson<{ success: boolean; db: DistributionDatabase }>(
    `/api/salespersons/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
  return res.db;
}

export async function adminEditOrder(
  orderId: string,
  shopName: string,
  notes: string,
  editedItems: { productId: string; qty: number; price?: number }[]
): Promise<{ success: boolean; message?: string; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbEditOrder(orderId, shopName, notes, editedItems);
  }
  return apiJson(`/api/orders/${encodeURIComponent(orderId)}/edit`, {
    method: 'POST',
    body: JSON.stringify({ shopName, notes, editedItems }),
  });
}

export async function adminCancelOrder(
  orderId: string,
  reason: string
): Promise<{ success: boolean; message?: string; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbCancelOrder(orderId, reason);
  }
  return apiJson(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function adminUpdateSettings(
  patch: Partial<AppSettings>
): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbUpdateSettings(patch);
  }
  const res = await apiJson<{ success: boolean; db: DistributionDatabase }>('/api/settings', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
  return res.db;
}

export async function resetDemoDatabase(): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbFetchDatabase({ role: 'admin', id: 'ADMIN', name: 'Administrator' });
  }
  const res = await apiJson<{ success: boolean; db: DistributionDatabase }>('/api/reset', {
    method: 'POST',
  });
  return res.db;
}

export async function saveShopRecord(
  actorName: string,
  payload: { id?: string; name: string; area?: string; phone?: string },
  user?: SessionUser | null
): Promise<{ success: boolean; message?: string; shop?: Shop; db: DistributionDatabase }> {
  if (isSupabaseConfigured) {
    return sbSaveShop(user || null, payload);
  }
  return apiJson('/api/shops', {
    method: 'POST',
    body: JSON.stringify({ actorName, ...payload }),
  });
}

export async function deleteShopRecord(shopId: string): Promise<DistributionDatabase> {
  if (isSupabaseConfigured) {
    return sbDeleteShop(shopId);
  }
  const res = await apiJson<{ success: boolean; db: DistributionDatabase }>(
    `/api/shops/${encodeURIComponent(shopId)}`,
    { method: 'DELETE' }
  );
  return res.db;
}
