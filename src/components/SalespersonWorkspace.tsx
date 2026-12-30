import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Edit3,
  Lock,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { AppSettings, CartItem, Order, Product, SessionUser, Shop } from '../types';
import { formatMoney, formatQty } from '../utils/format';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getCategoryVisual } from '../utils/categoryVisuals';

type MobileTab = 'catalog' | 'cart' | 'shops' | 'history';

interface SalespersonWorkspaceProps {
  user: SessionUser;
  products: Product[];
  shops: Shop[];
  orders: Order[];
  settings: AppSettings;
  onConfirmOrder: (
    shopName: string,
    cartItems: CartItem[],
    notes: string
  ) => Promise<{ success: boolean; message?: string; order?: Order }>;
  onSaveShop: (payload: {
    id?: string;
    name: string;
    area?: string;
    phone?: string;
  }) => Promise<{ success: boolean; message?: string; shop?: Shop }>;
  onDeleteShop: (shopId: string) => Promise<void> | void;
  canManageShops?: boolean;
}

interface ProductCatalogCardProps {
  product: Product;
  qty: number;
  customPrice?: number;
  currency: string;
  lowStockThreshold: number;
  onQtyChange: (product: Product, rawQty: number) => void;
  onPriceChange: (productId: string, rawPrice: number) => void;
}

const ProductCatalogCard = memo(function ProductCatalogCard({
  product,
  qty,
  customPrice,
  currency,
  lowStockThreshold,
  onQtyChange,
  onPriceChange,
}: ProductCatalogCardProps) {
  const outOfStock = product.stock <= 0;
  const lowStock = product.stock > 0 && product.stock <= lowStockThreshold;
  const exceeds = qty > product.stock;
  const unitPrice = customPrice !== undefined ? customPrice : product.price;
  const visual = getCategoryVisual(product.category);
  const CategoryIcon = visual.Icon;
  const stockBarPct = outOfStock
    ? 100
    : Math.min(100, Math.max(12, Math.round((product.stock / Math.max(lowStockThreshold * 4, 60)) * 100)));

  return (
    <div
      className={`cv-card card-lift flex flex-col justify-between rounded-2xl border bg-white p-4 ${
        qty > 0
          ? 'border-blue-500 ring-2 ring-blue-500/15 bg-blue-50/15'
          : outOfStock
            ? 'border-slate-200/80 bg-slate-50/70'
            : 'border-slate-200/90'
      }`}
    >
      {/* Top Row: Category Icon Square, Title & Price */}
      <div className="flex items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${visual.borderTint} ${visual.iconBg} ${visual.iconColor}`}
        >
          <CategoryIcon className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className={`text-[11px] font-semibold ${visual.textColor} truncate`}>
              {product.category}
              <span className="mx-1 text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono text-slate-500">{product.id}</span>
            </p>
            <span className="font-mono text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
              {product.unit}
            </span>
          </div>

          <h3 className="mt-0.5 text-sm font-bold text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem]">
            {product.name}
          </h3>
        </div>
      </div>

      {/* Price, Live Stock & Quantity Controls */}
      <div className="mt-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-base font-extrabold text-[#0F172A] tabular-nums">
            {formatMoney(unitPrice, currency)}
          </span>
          {outOfStock ? (
            <span className="text-[11px] font-bold text-rose-700">Out of stock</span>
          ) : lowStock ? (
            <span className="text-[11px] font-semibold text-amber-700 font-mono">
              Only {formatQty(product.stock)} left
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-emerald-700 font-mono">
              {formatQty(product.stock)} in stock
            </span>
          )}
        </div>

        {/* Hairline Stock Health Indicator */}
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              outOfStock ? 'bg-rose-500' : lowStock ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${stockBarPct}%` }}
          />
        </div>

        {exceeds && (
          <p className="mt-1.5 text-[11px] font-semibold text-rose-700">
            Insufficient Stock – Only {product.stock} Available
          </p>
        )}

        {/* Tactile Quantity Stepper */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {qty > 0 ? (
            <span className="font-mono text-[11px] font-bold text-blue-700">
              {formatQty(qty)} in cart
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-500">Order Qty</span>
          )}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={outOfStock || qty <= 0}
              onClick={() => onQtyChange(product, qty - 1)}
              aria-label={`Decrease ${product.name}`}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-[#0F172A] transition-colors hover:bg-slate-100 active:bg-slate-200 disabled:opacity-35"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={product.stock}
              step="any"
              disabled={outOfStock}
              value={qty === 0 ? '' : qty}
              placeholder="0"
              onChange={(e) => onQtyChange(product, Number(e.target.value))}
              aria-label={`Quantity for ${product.name}`}
              className={`h-10 w-14 rounded-xl border text-center font-mono text-sm font-bold text-[#0F172A] disabled:bg-slate-100 ${
                qty > 0 ? 'border-blue-400 bg-blue-50/40' : 'border-slate-300 bg-white'
              }`}
            />
            <button
              type="button"
              disabled={outOfStock || qty >= product.stock}
              onClick={() => onQtyChange(product, qty + 1)}
              aria-label={`Increase ${product.name}`}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs transition-transform hover:from-blue-700 hover:to-indigo-700 active:scale-95 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {qty > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-blue-50/80 border border-blue-200 px-3 py-2">
            <label
              htmlFor={`cat-price-${product.id}`}
              className="text-xs font-semibold text-blue-900 whitespace-nowrap"
            >
              Price ({currency})
            </label>
            <div className="flex items-center gap-2">
              <input
                id={`cat-price-${product.id}`}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={unitPrice}
                onChange={(e) => onPriceChange(product.id, Number(e.target.value))}
                className="h-8 w-20 rounded-lg border border-blue-300 bg-white px-2 text-right font-mono text-xs font-bold text-[#0F172A] focus:border-blue-600"
              />
              <span className="font-mono text-xs font-bold text-blue-700 whitespace-nowrap">
                {formatMoney(qty * unitPrice, currency)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export function SalespersonWorkspace({
  user,
  products,
  shops,
  orders,
  settings,
  onConfirmOrder,
  onSaveShop,
  onDeleteShop,
  canManageShops = true,
}: SalespersonWorkspaceProps) {
  const isOnline = useOnlineStatus();
  const [tab, setTab] = useState<MobileTab>('catalog');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [catalogLimit, setCatalogLimit] = useState(30);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartPrices, setCartPrices] = useState<Record<string, number>>({});
  const [selectedShopName, setSelectedShopName] = useState('');
  const [notes, setNotes] = useState('');
  const [orderError, setOrderError] = useState<string | null>(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [confirmedReceipt, setConfirmedReceipt] = useState<Order | null>(null);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);

  // Quick add shop inline from Cart
  const [quickShopOpen, setQuickShopOpen] = useState(false);
  const [quickShopName, setQuickShopName] = useState('');
  const [quickShopArea, setQuickShopArea] = useState('');
  const [quickShopErr, setQuickShopErr] = useState<string | null>(null);

  // Dedicated Shops tab state
  const [shopSearch, setShopSearch] = useState('');
  const [newShopName, setNewShopName] = useState('');
  const [newShopArea, setNewShopArea] = useState('');
  const [newShopPhone, setNewShopPhone] = useState('');
  const [editingShopId, setEditingShopId] = useState<string | null>(null);
  const [shopFormErr, setShopFormErr] = useState<string | null>(null);
  const [shopFormSuccess, setShopFormSuccess] = useState<string | null>(null);

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'Active'),
    [products]
  );

  const productMap = useMemo(
    () => new Map(activeProducts.map((p) => [p.id, p])),
    [activeProducts]
  );

  const categories = useMemo(() => {
    const set = new Set(activeProducts.map((p) => p.category));
    return ['ALL', ...Array.from(set).sort()];
  }, [activeProducts]);

  const sortedShops = useMemo(
    () => [...shops].sort((a, b) => a.name.localeCompare(b.name)),
    [shops]
  );

  const filteredShops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    if (!q) return sortedShops;
    return sortedShops.filter(
      (s) => s.name.toLowerCase().includes(q) || s.area.toLowerCase().includes(q)
    );
  }, [sortedShops, shopSearch]);

  const myOrders = useMemo(
    () => orders.filter((o) => o.salespersonId === user.id),
    [orders, user.id]
  );

  const indexedActiveProducts = useMemo(
    () =>
      activeProducts.map((p) => ({
        product: p,
        searchIdx: `${p.name} ${p.id} ${p.category}`.toLowerCase(),
      })),
    [activeProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const out: Product[] = [];
    for (let i = 0; i < indexedActiveProducts.length; i += 1) {
      const entry = indexedActiveProducts[i];
      if (categoryFilter !== 'ALL' && entry.product.category !== categoryFilter) continue;
      if (inStockOnly && entry.product.stock <= 0) continue;
      if (q && !entry.searchIdx.includes(q)) continue;
      out.push(entry.product);
    }
    return out;
  }, [indexedActiveProducts, categoryFilter, inStockOnly, deferredSearch]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, catalogLimit),
    [filteredProducts, catalogLimit]
  );

  const cartLines = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => {
        const product = productMap.get(productId);
        const available = product ? product.stock : 0;
        const unitPrice =
          cartPrices[productId] !== undefined
            ? cartPrices[productId]
            : product
              ? product.price
              : 0;
        const insufficient = !product || product.stock <= 0 || qty > available;
        return {
          productId,
          product,
          qty,
          available,
          unitPrice,
          itemTotal: Math.round(qty * unitPrice * 100) / 100,
          insufficient,
        };
      });
  }, [cart, cartPrices, productMap]);

  const grandTotal = useMemo(
    () => Math.round(cartLines.reduce((sum, line) => sum + line.itemTotal, 0) * 100) / 100,
    [cartLines]
  );

  const totalUnits = useMemo(
    () => Math.round(cartLines.reduce((sum, line) => sum + line.qty, 0) * 100) / 100,
    [cartLines]
  );

  const hasCartStockIssue = cartLines.some((l) => l.insufficient);

  const setProductPrice = useCallback((productId: string, rawPrice: number) => {
    setOrderError(null);
    const nextPrice = Math.max(0, Math.round((Number(rawPrice) || 0) * 100) / 100);
    setCartPrices((prev) => ({ ...prev, [productId]: nextPrice }));
  }, []);

  const setProductQty = useCallback((product: Product, rawQty: number) => {
    setOrderError(null);
    const qty = Math.max(0, Math.round((Number(rawQty) || 0) * 100) / 100);
    if (product.stock <= 0 || qty === 0) {
      setCart((prev) => {
        if (prev[product.id] === undefined) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      setCartPrices((prev) => {
        if (prev[product.id] === undefined) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      return;
    }
    if (qty > product.stock) {
      setOrderError(`Insufficient Stock for ${product.name} – Only ${product.stock} Available.`);
      setCart((prev) => ({ ...prev, [product.id]: product.stock }));
      return;
    }
    setCart((prev) => ({ ...prev, [product.id]: qty }));
  }, []);

  const handleOpenReview = () => {
    setOrderError(null);
    if (!isOnline) {
      setOrderError('You are offline. Reconnect to the internet to confirm and deduct live stock.');
      return;
    }
    if (cartLines.length === 0) {
      setOrderError('Add at least one product before reviewing.');
      return;
    }
    if (!selectedShopName.trim()) {
      setOrderError('Please select a saved shop (or add one in the Shops tab).');
      return;
    }
    if (hasCartStockIssue) {
      setOrderError('One or more items exceed live available stock.');
      return;
    }
    setShowReviewModal(true);
  };

  const handleFinalConfirm = async () => {
    if (confirmingOrder) return;
    if (!isOnline) {
      setShowReviewModal(false);
      setOrderError('You are offline. Reconnect to submit this order.');
      return;
    }
    setConfirmingOrder(true);
    try {
      const items: CartItem[] = cartLines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        price: l.unitPrice,
      }));
      const res = await onConfirmOrder(selectedShopName.trim(), items, notes.trim());
      if (!res.success) {
        setShowReviewModal(false);
        setOrderError(res.message || 'Unable to confirm order due to stock changes.');
        return;
      }
      setShowReviewModal(false);
      setCart({});
      setCartPrices({});
      setNotes('');
      setOrderError(null);
      if (res.order) {
        setConfirmedReceipt(res.order);
      }
    } finally {
      setConfirmingOrder(false);
    }
  };

  const handleSaveShopForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setShopFormErr(null);
    setShopFormSuccess(null);
    if (!isOnline) {
      setShopFormErr('You are offline. Reconnect to save a new shop.');
      return;
    }
    const res = await onSaveShop({
      id: editingShopId || undefined,
      name: newShopName,
      area: newShopArea,
      phone: newShopPhone,
    });
    if (!res.success) {
      setShopFormErr(res.message || 'Could not save shop.');
      return;
    }
    if (res.shop) {
      setSelectedShopName(res.shop.name);
      setShopFormSuccess(
        editingShopId ? `Updated "${res.shop.name}"` : `Saved "${res.shop.name}" — ready for ordering`
      );
    }
    setNewShopName('');
    setNewShopArea('');
    setNewShopPhone('');
    setEditingShopId(null);
  };

  const handleQuickAddShopInCart = async () => {
    setQuickShopErr(null);
    const res = await onSaveShop({ name: quickShopName, area: quickShopArea });
    if (!res.success) {
      if (res.shop) {
        setSelectedShopName(res.shop.name);
        setQuickShopOpen(false);
        setQuickShopName('');
        setQuickShopArea('');
        return;
      }
      setQuickShopErr(res.message || 'Enter a valid shop name.');
      return;
    }
    if (res.shop) {
      setSelectedShopName(res.shop.name);
    }
    setQuickShopOpen(false);
    setQuickShopName('');
    setQuickShopArea('');
    setOrderError(null);
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-gradient-to-b from-sky-50/50 via-[#F1F5FB] to-[#ECF2FA]">
      {/* Dedicated Mobile-First Responsive E-Commerce Shell */}
      <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-xl flex-col bg-[#F1F5FB] lg:max-w-6xl md:border-x md:border-slate-200/70">
        {/* Offline Notice Banner (only when disconnected) */}
        {!isOnline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Offline Mode — Browsing cached catalog. Reconnect to submit orders.</span>
          </div>
        )}

        {/* Context Strip */}
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-white px-4 py-3 lg:px-6">
          <div className="min-w-0">
            <p className="text-sm font-extrabold tracking-tight text-[#0F172A] truncate">
              {tab === 'catalog' && 'Wholesale Product Catalog'}
              {tab === 'cart' && 'Order Cart & Checkout'}
              {tab === 'shops' && 'Saved Shops Directory'}
              {tab === 'history' && 'My Orders (Read-Only)'}
            </p>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {selectedShopName ? (
                <span>
                  Delivering to{' '}
                  <strong className="font-semibold text-blue-700">{selectedShopName}</strong>
                </span>
              ) : (
                'Choose a shop to start taking an order'
              )}
            </p>
          </div>
          {tab !== 'shops' && (
            <button
              type="button"
              onClick={() => setTab('shops')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <Store className="h-3.5 w-3.5" />
              <span>{selectedShopName ? 'Switch Shop' : '+ Select Shop'}</span>
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 px-3.5 py-4 pb-32 space-y-4 lg:px-6">
          {/* TAB 1: CATALOG */}
          {tab === 'catalog' && (
            <>
              {/* Clean Gradient Storefront Summary Banner (No Photos) */}
              <div className="rounded-2xl bg-gradient-to-r from-blue-700 via-indigo-700 to-teal-600 p-5 text-white shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-4 sm:p-6">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-teal-200">
                    {settings.companyName} · Hello, {user.name}
                  </p>
                  <h2 className="mt-1 text-lg font-extrabold leading-tight tracking-tight text-white sm:text-xl text-balance">
                    Wholesale Order Catalog
                  </h2>
                  <p className="mt-1 text-xs text-blue-100">
                    {activeProducts.length} active SKUs ·{' '}
                    {activeProducts.filter((p) => p.stock > 0).length} ready to order now
                  </p>
                </div>
                <div className="mt-3 sm:mt-0 flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInStockOnly((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold shadow-xs transition-colors whitespace-nowrap ${
                      inStockOnly
                        ? 'bg-emerald-400 text-[#0F172A] hover:bg-emerald-300'
                        : 'bg-white/95 text-[#0F172A] hover:bg-white'
                    }`}
                  >
                    <span>{inStockOnly ? 'Showing In Stock' : 'Filter In Stock'}</span>
                  </button>
                </div>
              </div>

              {/* Search & Category Strip */}
              <div className="surface-card rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search product, SKU, or category..."
                      className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-9 text-sm text-[#0F172A] focus:border-blue-600 focus:bg-white"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/60"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setInStockOnly((v) => !v)}
                    className={`h-11 rounded-xl border px-3.5 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                      inStockOnly
                        ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'
                    }`}
                  >
                    In Stock
                  </button>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`h-9 rounded-xl px-3.5 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                        categoryFilter === cat
                          ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs'
                          : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-700'
                      }`}
                    >
                      {cat === 'ALL' ? `All (${activeProducts.length})` : cat}
                    </button>
                  ))}
                </div>
              </div>

              {orderError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{orderError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.length === 0 ? (
                  <div className="surface-card rounded-2xl px-4 py-12 text-center text-sm text-slate-500 sm:col-span-2 lg:col-span-3">
                    No matching products found.
                  </div>
                ) : (
                  visibleProducts.map((product) => (
                    <ProductCatalogCard
                      key={product.id}
                      product={product}
                      qty={cart[product.id] || 0}
                      customPrice={cartPrices[product.id]}
                      currency={settings.currency}
                      lowStockThreshold={settings.lowStockThreshold}
                      onQtyChange={setProductQty}
                      onPriceChange={setProductPrice}
                    />
                  ))
                )}
              </div>
              {filteredProducts.length > visibleProducts.length && (
                <button
                  type="button"
                  onClick={() => setCatalogLimit((n) => n + 30)}
                  className="h-11 w-full rounded-xl border border-blue-200 bg-white text-xs font-bold text-blue-700 shadow-xs transition-colors hover:bg-blue-50"
                >
                  Show More Products ({filteredProducts.length - visibleProducts.length} remaining)
                </button>
              )}
            </>
          )}

          {/* TAB 2: CART & CHECKOUT */}
          {tab === 'cart' && (
            <div className="space-y-4">
              {/* Saved Shop Selector */}
              <div className="surface-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="saved-shop-select" className="text-xs font-bold text-[#0B1220]">
                    Select Saved Shop <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickShopOpen((v) => !v);
                      setQuickShopErr(null);
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    {quickShopOpen ? 'Cancel' : '+ New Shop'}
                  </button>
                </div>

                <select
                  id="saved-shop-select"
                  value={selectedShopName}
                  onChange={(e) => {
                    setSelectedShopName(e.target.value);
                    setOrderError(null);
                  }}
                  className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-[#0B1220] focus:border-blue-700"
                >
                  <option value="">-- Choose a saved shop --</option>
                  {sortedShops.map((shop) => (
                    <option key={shop.id} value={shop.name}>
                      {shop.name}
                      {shop.area ? ` (${shop.area})` : ''}
                    </option>
                  ))}
                </select>

                {quickShopOpen && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <p className="text-xs font-semibold text-slate-700">
                      Add &amp; Save Shop for Future Orders
                    </p>
                    <input
                      type="text"
                      value={quickShopName}
                      onChange={(e) => setQuickShopName(e.target.value)}
                      placeholder="Shop name (required)"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                    <input
                      type="text"
                      value={quickShopArea}
                      onChange={(e) => setQuickShopArea(e.target.value)}
                      placeholder="Area / Location (optional)"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                    {quickShopErr && (
                      <p className="text-xs font-medium text-red-700">{quickShopErr}</p>
                    )}
                    <button
                      type="button"
                      onClick={handleQuickAddShopInCart}
                      className="h-11 w-full rounded-xl bg-[#0B1220] text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Save &amp; Select Shop
                    </button>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="mobile-order-notes"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Delivery Notes (Optional)
                  </label>
                  <input
                    id="mobile-order-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Delivery timing or instructions"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>

              {/* Cart Items */}
              <div className="surface-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0B1220]">
                    Selected Items ({cartLines.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('catalog')}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    + Add More
                  </button>
                </div>

                {cartLines.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
                    <p className="text-xs text-slate-500">Your cart is empty.</p>
                    <button
                      type="button"
                      onClick={() => setTab('catalog')}
                      className="mt-3 h-10 rounded-xl bg-[#0B1220] px-4 text-xs font-semibold text-white"
                    >
                      Browse Products
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {cartLines.map((line) => (
                      <div key={line.productId} className="py-3 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#0B1220] truncate">
                              {line.product?.name || line.productId}
                            </p>
                            <p className="text-xs font-mono text-slate-500 mt-0.5">
                              {formatQty(line.qty)} {line.product?.unit} ×{' '}
                              {formatMoney(line.unitPrice, settings.currency)} ={' '}
                              <strong className="text-[#0B1220]">
                                {formatMoney(line.itemTotal, settings.currency)}
                              </strong>
                            </p>
                            {line.insufficient && (
                              <p className="text-xs font-semibold text-red-700 mt-0.5">
                                {line.available <= 0
                                  ? 'OUT OF STOCK'
                                  : `Insufficient Stock – Only ${line.available} Available`}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => line.product && setProductQty(line.product, line.qty - 1)}
                              aria-label="Decrease quantity"
                              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                line.product &&
                                line.qty < line.available &&
                                setProductQty(line.product, line.qty + 1)
                              }
                              aria-label="Increase quantity"
                              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => line.product && setProductQty(line.product, 0)}
                              aria-label="Remove product"
                              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
                          <label
                            htmlFor={`cart-price-${line.productId}`}
                            className="text-xs font-semibold text-slate-600 whitespace-nowrap"
                          >
                            Edit Price ({settings.currency})
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id={`cart-price-${line.productId}`}
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="0.01"
                              value={line.unitPrice}
                              onChange={(e) => setProductPrice(line.productId, Number(e.target.value))}
                              className="h-9 w-28 rounded-lg border border-slate-300 bg-white px-2.5 text-right font-mono text-xs font-bold text-[#0B1220] focus:border-blue-700"
                            />
                            <span className="font-mono text-xs font-bold text-[#0B1220] min-w-[74px] text-right">
                              {formatMoney(line.itemTotal, settings.currency)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {orderError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{orderError}</span>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-semibold text-slate-700">Grand Total</span>
                    <p className="text-xs text-slate-500 font-mono">{formatQty(totalUnits)} total units</p>
                  </div>
                  <span className="font-mono text-xl font-bold text-[#0B1220]">
                    {formatMoney(grandTotal, settings.currency)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleOpenReview}
                  disabled={!isOnline || cartLines.length === 0 || hasCartStockIssue}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-sm font-bold text-white shadow-sm transition-all hover:from-blue-700 hover:to-indigo-700 active:scale-[0.99] disabled:opacity-45"
                >
                  <ShoppingBag className="h-4 w-4" />
                  <span>{isOnline ? 'Review Order Summary' : 'Reconnect to Submit Order'}</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: SAVED SHOPS */}
          {tab === 'shops' && (
            <div className="space-y-4">
              <form
                onSubmit={handleSaveShopForm}
                className="surface-card rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0B1220]">
                    {editingShopId ? 'Edit Saved Shop' : 'Add New Shop'}
                  </h2>
                  {editingShopId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingShopId(null);
                        setNewShopName('');
                        setNewShopArea('');
                        setNewShopPhone('');
                        setShopFormErr(null);
                      }}
                      className="text-xs font-semibold text-slate-500 hover:text-[#0B1220]"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="shop-name-field" className="block text-xs font-semibold text-slate-700 mb-1">
                    Shop Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="shop-name-field"
                    type="text"
                    required
                    value={newShopName}
                    onChange={(e) => {
                      setNewShopName(e.target.value);
                      setShopFormErr(null);
                      setShopFormSuccess(null);
                    }}
                    placeholder="e.g., Al Madina Grocery"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="shop-area-field" className="block text-xs font-semibold text-slate-700 mb-1">
                      Area / Street
                    </label>
                    <input
                      id="shop-area-field"
                      type="text"
                      value={newShopArea}
                      onChange={(e) => setNewShopArea(e.target.value)}
                      placeholder="Optional"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="shop-phone-field" className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone
                    </label>
                    <input
                      id="shop-phone-field"
                      type="tel"
                      value={newShopPhone}
                      onChange={(e) => setNewShopPhone(e.target.value)}
                      placeholder="Optional"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                  </div>
                </div>

                {shopFormErr && (
                  <p className="text-xs font-medium text-red-700">{shopFormErr}</p>
                )}
                {shopFormSuccess && (
                  <p className="text-xs font-medium text-emerald-700">{shopFormSuccess}</p>
                )}

                <button
                  type="submit"
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  <Plus className="h-4 w-4" />
                  <span>{editingShopId ? 'Update Shop' : 'Save Shop'}</span>
                </button>
              </form>

              <div className="surface-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0B1220]">
                    Saved Shops ({sortedShops.length})
                  </h3>
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={shopSearch}
                    onChange={(e) => setShopSearch(e.target.value)}
                    placeholder="Filter saved shops..."
                    className="h-10 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-sm"
                  />
                </div>

                {filteredShops.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No saved shops yet. Add your first shop above.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredShops.map((shop) => {
                      const isSelected = selectedShopName === shop.name;
                      return (
                        <div key={shop.id} className="py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#0B1220] truncate">
                              {shop.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {shop.area || 'No area'}
                              {shop.phone ? ` · ${shop.phone}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedShopName(shop.name);
                                setOrderError(null);
                                setTab('catalog');
                              }}
                              className={`h-10 rounded-xl px-3.5 text-xs font-semibold whitespace-nowrap ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#0B1220] text-white hover:bg-slate-800'
                              }`}
                            >
                              {isSelected ? 'Selected' : 'Order'}
                            </button>
                            {canManageShops && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingShopId(shop.id);
                                    setNewShopName(shop.name);
                                    setNewShopArea(shop.area);
                                    setNewShopPhone(shop.phone);
                                    setShopFormErr(null);
                                    setShopFormSuccess(null);
                                  }}
                                  aria-label={`Edit ${shop.name}`}
                                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (selectedShopName === shop.name) setSelectedShopName('');
                                    onDeleteShop(shop.id);
                                  }}
                                  aria-label={`Delete ${shop.name}`}
                                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: READ-ONLY ORDER HISTORY */}
          {tab === 'history' && (
            <div className="space-y-3">
              <div className="surface-card flex items-center justify-between rounded-2xl px-4 py-3.5">
                <div>
                  <h2 className="text-sm font-bold text-[#0B1220]">Confirmed Orders</h2>
                  <p className="text-xs text-slate-500">
                    Permanent read-only receipts. Contact Admin for edits.
                  </p>
                </div>
                <Lock className="h-4 w-4 text-slate-400 shrink-0" />
              </div>

              {myOrders.length === 0 ? (
                <div className="surface-card rounded-2xl px-4 py-12 text-center text-sm text-slate-500">
                  No orders submitted yet.
                </div>
              ) : (
                myOrders.map((order) => (
                  <button
                    key={order.orderId}
                    type="button"
                    onClick={() => setViewingOrder(order)}
                    className="surface-card w-full rounded-2xl p-4 text-left transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0B1220] truncate">
                          {order.shopName}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">
                          {order.orderId} · {order.dateTime}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          order.status === 'CONFIRMED' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {order.status}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                      <span className="text-slate-600">{order.items.length} products</span>
                      <span className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[#0B1220]">
                        {formatMoney(order.grandTotal, settings.currency)}
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Floating Review Cart Prompt when browsing Catalog with items */}
        {tab === 'catalog' && cartLines.length > 0 && (
          <div className="fixed bottom-16 left-0 right-0 z-20 mx-auto max-w-xl px-3.5 pb-2.5 lg:max-w-6xl lg:px-6">
            <button
              type="button"
              onClick={() => setTab('cart')}
              className="flex h-13 w-full items-center justify-between rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-teal-600 px-5 text-white shadow-[0_14px_30px_-8px_rgba(37,99,235,0.45)] transition-transform hover:brightness-105 active:scale-[0.99]"
            >
              <span className="inline-flex items-center gap-2 text-xs font-bold">
                <ShoppingBag className="h-4 w-4" />
                <span>
                  {cartLines.length} items · {formatQty(totalUnits)} units
                </span>
              </span>
              <span className="font-mono text-sm font-extrabold">
                Checkout · {formatMoney(grandTotal, settings.currency)}
              </span>
            </button>
          </div>
        )}

        {/* Mobile Bottom Thumb-Zone Navigation Bar */}
        <nav
          aria-label="Salesperson navigation"
          className="fixed bottom-0 left-0 right-0 z-30 mx-auto grid h-16 max-w-xl grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-sm lg:max-w-6xl md:border-x"
        >
          {[
            { id: 'catalog' as const, label: 'Catalog', icon: Search },
            {
              id: 'cart' as const,
              label: cartLines.length > 0 ? `Cart (${cartLines.length})` : 'Cart',
              icon: ShoppingBag,
            },
            { id: 'shops' as const, label: `Shops (${shops.length})`, icon: Store },
            { id: 'history' as const, label: 'Orders', icon: ClipboardList },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors ${
                  isActive ? 'text-blue-600' : 'text-slate-500 hover:text-[#0F172A]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 h-0.5 w-10 rounded-full bg-gradient-to-r from-blue-600 to-teal-500"
                    aria-hidden="true"
                  />
                )}
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Pre-Confirmation Order Summary Modal */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/55 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="text-base font-bold text-[#0B1220]">Confirm Sales Order</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Stock will be deducted immediately and this order will become read-only.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="my-3.5 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Salesperson</span>
                <span className="font-semibold text-[#0B1220]">{user.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Shop Name</span>
                <span className="font-semibold text-[#0B1220]">{selectedShopName}</span>
              </div>
              {notes.trim() && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Notes</span>
                  <span className="text-right text-slate-700">{notes}</span>
                </div>
              )}
            </div>

            <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {cartLines.map((line) => (
                <div key={line.productId} className="flex items-center justify-between px-3 py-2 text-xs">
                  <div className="min-w-0 pr-2">
                    <p className="font-medium text-[#0B1220] truncate">{line.product?.name}</p>
                    <p className="font-mono text-slate-500">
                      {formatQty(line.qty)} {line.product?.unit} ×{' '}
                      {formatMoney(line.unitPrice, settings.currency)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-[#0B1220] shrink-0">
                    {formatMoney(line.itemTotal, settings.currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3.5">
              <span className="text-sm font-semibold text-slate-700">Grand Total</span>
              <span className="font-mono text-lg font-bold text-[#0B1220]">
                {formatMoney(grandTotal, settings.currency)}
              </span>
            </div>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                disabled={confirmingOrder}
                onClick={() => setShowReviewModal(false)}
                className="h-12 flex-1 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Edit
              </button>
              <button
                type="button"
                disabled={confirmingOrder}
                onClick={handleFinalConfirm}
                className="h-12 flex-1 rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-55"
              >
                {confirmingOrder ? 'Confirming...' : 'Confirm Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Receipt Modal */}
      {(confirmedReceipt || viewingOrder) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/55 p-4">
          {(() => {
            const ord = confirmedReceipt || viewingOrder!;
            return (
              <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    {confirmedReceipt ? (
                      <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
                    ) : (
                      <Lock className="h-5 w-5 text-slate-400 shrink-0" />
                    )}
                    <div>
                      <h3 className="text-base font-bold text-[#0B1220]">
                        {confirmedReceipt ? 'Order Confirmed' : 'Order Receipt (Read-Only)'}
                      </h3>
                      <p className="font-mono text-xs text-slate-500">
                        {ord.orderId} · {ord.dateTime}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedReceipt(null);
                      setViewingOrder(null);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="my-3.5 grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3 text-xs">
                  <div>
                    <span className="text-slate-500">Shop Name</span>
                    <p className="font-semibold text-[#0B1220] mt-0.5">{ord.shopName}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Salesperson</span>
                    <p className="font-semibold text-[#0B1220] mt-0.5">{ord.salespersonName}</p>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border-y border-slate-200">
                  {ord.items.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between py-2.5 text-xs">
                      <div className="min-w-0 pr-2">
                        <p className="font-medium text-[#0B1220]">{item.name}</p>
                        <p className="font-mono text-slate-500">
                          {formatQty(item.qty)} {item.unit} ×{' '}
                          {formatMoney(item.price, settings.currency)}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#0B1220]">
                        {formatMoney(item.itemTotal, settings.currency)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-3.5 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-700">Grand Total</span>
                  <span className="font-mono text-lg font-bold text-[#0B1220]">
                    {formatMoney(ord.grandTotal, settings.currency)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setConfirmedReceipt(null);
                    setViewingOrder(null);
                  }}
                  className="mt-4 h-12 w-full rounded-xl bg-[#0B1220] text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Done
                </button>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
