import { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Package,
  PackagePlus,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AppSettings,
  DistributionDatabase,
  Order,
  Product,
  Salesperson,
} from '../types';
import {
  exportConfirmedOrdersToXlsx,
  exportProductsTemplateToXlsx,
  exportSelectedOrdersToXlsx,
  parseProductsSpreadsheet,
  ParsedProductRow,
} from '../utils/excel';
import { formatMoney, formatQty } from '../utils/format';
import { AdminSettingsTab } from './AdminSettingsTab';

type AdminTab = 'overview' | 'orders' | 'products' | 'salespersons' | 'transactions' | 'settings';

interface AdminWorkspaceProps {
  db: DistributionDatabase;
  useSupabaseAuth?: boolean;
  onSaveProduct: (
    payload: Omit<Product, 'id'> & { id?: string }
  ) => Promise<{ success: boolean; message?: string }>;
  onAdjustStock: (
    productId: string,
    deltaQty: number,
    note: string
  ) => Promise<{ success: boolean; message?: string }>;
  onDeleteProduct: (productId: string) => Promise<void> | void;
  onImportProducts: (rows: ParsedProductRow[], mode: 'merge' | 'replace') => Promise<number>;
  onSaveSalesperson: (
    payload: Omit<Salesperson, 'id'> & { id?: string }
  ) => Promise<{ success: boolean; message?: string }>;
  onDeleteSalesperson: (id: string) => Promise<void> | void;
  onEditOrder: (
    orderId: string,
    shopName: string,
    notes: string,
    items: { productId: string; qty: number; price?: number }[]
  ) => Promise<{ success: boolean; message?: string }>;
  onCancelOrder: (orderId: string, reason: string) => Promise<{ success: boolean; message?: string }>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void> | void;
  onResetDemo: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

export function AdminWorkspace({
  db,
  useSupabaseAuth = false,
  onSaveProduct,
  onAdjustStock,
  onDeleteProduct,
  onImportProducts,
  onSaveSalesperson,
  onDeleteSalesperson,
  onEditOrder,
  onCancelOrder,
  onUpdateSettings,
  onResetDemo,
  onToast,
}: AdminWorkspaceProps) {
  const [tab, setTab] = useState<AdminTab>('overview');

  // Orders filters & modals
  const [orderSearch, setOrderSearch] = useState('');
  const deferredOrderSearch = useDeferredValue(orderSearch);
  const [orderLimit, setOrderLimit] = useState(40);
  const [orderSpFilter, setOrderSpFilter] = useState('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'ALL' | 'CONFIRMED' | 'CANCELLED'>('ALL');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editShopName, setEditShopName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editItems, setEditItems] = useState<{ productId: string; qty: number; price: number }[]>([]);
  const [editOrderErr, setEditOrderErr] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [addProductToOrderId, setAddProductToOrderId] = useState('');

  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Products filters & modals
  const [prodSearch, setProdSearch] = useState('');
  const deferredProdSearch = useDeferredValue(prodSearch);
  const [prodLimit, setProdLimit] = useState(45);
  const [prodCategory, setProdCategory] = useState('ALL');
  const [productModal, setProductModal] = useState<{
    open: boolean;
    id?: string;
    category: string;
    name: string;
    unit: string;
    price: string;
    stock: string;
    status: 'Active' | 'Inactive';
  } | null>(null);
  const [productModalErr, setProductModalErr] = useState<string | null>(null);

  const [adjustModal, setAdjustModal] = useState<{ product: Product; delta: string; note: string } | null>(null);
  const [adjustErr, setAdjustErr] = useState<string | null>(null);

  // Excel import
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<{ fileName: string; rows: ParsedProductRow[] } | null>(null);

  // Salesperson modal
  const [spModal, setSpModal] = useState<{
    id?: string;
    name: string;
    email: string;
    pin: string;
    status: 'Active' | 'Inactive';
  } | null>(null);
  const [spModalErr, setSpModalErr] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  // Stock transaction filter
  const [txSearch, setTxSearch] = useState('');
  const deferredTxSearch = useDeferredValue(txSearch);
  const [txLimit, setTxLimit] = useState(50);

  const confirmedOrders = useMemo(
    () => db.orders.filter((o) => o.status === 'CONFIRMED'),
    [db.orders]
  );

  const totalAvailableStock = useMemo(
    () => Math.round(db.products.reduce((s, p) => s + p.stock, 0) * 100) / 100,
    [db.products]
  );

  const totalStockValue = useMemo(
    () => Math.round(db.products.reduce((s, p) => s + p.stock * p.price, 0) * 100) / 100,
    [db.products]
  );

  const totalRevenue = useMemo(
    () => Math.round(confirmedOrders.reduce((s, o) => s + o.grandTotal, 0) * 100) / 100,
    [confirmedOrders]
  );

  const lowStockProducts = useMemo(
    () =>
      db.products
        .filter((p) => p.status === 'Active' && p.stock <= db.settings.lowStockThreshold)
        .sort((a, b) => a.stock - b.stock),
    [db.products, db.settings.lowStockThreshold]
  );

  const salespersonStats = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (let i = 0; i < confirmedOrders.length; i += 1) {
      const o = confirmedOrders[i];
      const cur = map.get(o.salespersonId);
      if (cur) {
        cur.count += 1;
        cur.total += o.grandTotal;
      } else {
        map.set(o.salespersonId, { count: 1, total: o.grandTotal });
      }
    }
    return map;
  }, [confirmedOrders]);

  const inventoryHealth = useMemo(() => {
    const active = db.products.filter((p) => p.status === 'Active');
    let out = 0;
    let low = 0;
    let healthy = 0;
    for (let i = 0; i < active.length; i += 1) {
      const s = active[i].stock;
      if (s <= 0) out += 1;
      else if (s <= db.settings.lowStockThreshold) low += 1;
      else healthy += 1;
    }
    const total = Math.max(1, active.length);
    return {
      totalActive: active.length,
      healthy,
      low,
      out,
      healthyPct: Math.round((healthy / total) * 100),
      lowPct: Math.round((low / total) * 100),
      outPct: Math.round((out / total) * 100),
    };
  }, [db.products, db.settings.lowStockThreshold]);

  const maxRepSales = useMemo(() => {
    let max = 0;
    salespersonStats.forEach((v) => {
      if (v.total > max) max = v.total;
    });
    return max;
  }, [salespersonStats]);

  const indexedOrders = useMemo(
    () =>
      db.orders.map((o) => ({
        order: o,
        searchIdx: `${o.orderId} ${o.shopName} ${o.salespersonName} ${o.items.map((i) => i.name).join(' ')}`.toLowerCase(),
      })),
    [db.orders]
  );

  const filteredOrders = useMemo(() => {
    const q = deferredOrderSearch.trim().toLowerCase();
    const out: Order[] = [];
    for (let i = 0; i < indexedOrders.length; i += 1) {
      const { order, searchIdx } = indexedOrders[i];
      if (orderSpFilter !== 'ALL' && order.salespersonId !== orderSpFilter) continue;
      if (orderStatusFilter !== 'ALL' && order.status !== orderStatusFilter) continue;
      if (q && !searchIdx.includes(q)) continue;
      out.push(order);
    }
    return out;
  }, [indexedOrders, deferredOrderSearch, orderSpFilter, orderStatusFilter]);

  const visibleOrders = useMemo(
    () => filteredOrders.slice(0, orderLimit),
    [filteredOrders, orderLimit]
  );

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(db.products.map((p) => p.category))).sort()],
    [db.products]
  );

  const indexedProducts = useMemo(
    () =>
      db.products.map((p) => ({
        product: p,
        searchIdx: `${p.name} ${p.id} ${p.category}`.toLowerCase(),
      })),
    [db.products]
  );

  const filteredProducts = useMemo(() => {
    const q = deferredProdSearch.trim().toLowerCase();
    const out: Product[] = [];
    for (let i = 0; i < indexedProducts.length; i += 1) {
      const { product, searchIdx } = indexedProducts[i];
      if (prodCategory !== 'ALL' && product.category !== prodCategory) continue;
      if (q && !searchIdx.includes(q)) continue;
      out.push(product);
    }
    return out;
  }, [indexedProducts, prodCategory, deferredProdSearch]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, prodLimit),
    [filteredProducts, prodLimit]
  );

  const indexedTransactions = useMemo(
    () =>
      db.stockTransactions.map((t) => ({
        tx: t,
        searchIdx: `${t.productName} ${t.refId} ${t.type} ${t.actor}`.toLowerCase(),
      })),
    [db.stockTransactions]
  );

  const filteredTransactions = useMemo(() => {
    const q = deferredTxSearch.trim().toLowerCase();
    if (!q) return db.stockTransactions;
    const out = [];
    for (let i = 0; i < indexedTransactions.length; i += 1) {
      if (indexedTransactions[i].searchIdx.includes(q)) {
        out.push(indexedTransactions[i].tx);
      }
    }
    return out;
  }, [db.stockTransactions, indexedTransactions, deferredTxSearch]);

  const visibleTransactions = useMemo(
    () => filteredTransactions.slice(0, txLimit),
    [filteredTransactions, txLimit]
  );

  const handleExportOrders = () => {
    if (confirmedOrders.length === 0) {
      onToast('No confirmed orders to export');
      return;
    }
    const res = exportConfirmedOrdersToXlsx(db.orders, db.settings.currency);
    onToast(`Exported ${res.count} confirmed orders to ${res.fileName}`);
  };

  const handleExportSingleOrder = (order: Order) => {
    const res = exportSelectedOrdersToXlsx([order], db.settings.currency);
    onToast(`Downloaded ${res.fileName}`);
  };

  const handleExportSelectedOrders = () => {
    const picked = db.orders.filter((o) => selectedOrderIds.includes(o.orderId));
    if (picked.length === 0) {
      onToast('Select at least one order first');
      return;
    }
    const res = exportSelectedOrdersToXlsx(picked, db.settings.currency);
    onToast(`Downloaded ${res.count} order${res.count > 1 ? 's' : ''} (${res.fileName})`);
  };

  const toggleOrderSelected = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const allFilteredSelected =
    filteredOrders.length > 0 && filteredOrders.every((o) => selectedOrderIds.includes(o.orderId));

  const toggleAllFilteredOrders = () => {
    if (allFilteredSelected) {
      const visible = new Set(filteredOrders.map((o) => o.orderId));
      setSelectedOrderIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      const next = new Set(selectedOrderIds);
      filteredOrders.forEach((o) => next.add(o.orderId));
      setSelectedOrderIds(Array.from(next));
    }
  };

  const handleOpenEditOrder = (order: Order) => {
    setEditingOrder(order);
    setEditShopName(order.shopName);
    setEditNotes(order.notes || '');
    setEditItems(order.items.map((i) => ({ productId: i.productId, qty: i.qty, price: i.price })));
    setEditOrderErr(null);
    setAddProductToOrderId('');
  };

  const handleSaveEditedOrder = async () => {
    if (!editingOrder || savingOrder) return;
    setSavingOrder(true);
    try {
      const res = await onEditOrder(editingOrder.orderId, editShopName, editNotes, editItems);
      if (!res.success) {
        setEditOrderErr(res.message || 'Failed to update order.');
        return;
      }
      setEditingOrder(null);
      onToast(`Order ${editingOrder.orderId} updated & stock adjusted`);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancellingOrder) return;
    const res = await onCancelOrder(cancellingOrder.orderId, cancelReason);
    if (!res.success) {
      onToast(res.message || 'Could not cancel order');
      return;
    }
    setCancellingOrder(null);
    setCancelReason('');
    onToast(`Order ${cancellingOrder.orderId} cancelled & stock restored`);
  };

  const handleSaveProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productModal) return;
    const res = await onSaveProduct({
      id: productModal.id,
      category: productModal.category,
      name: productModal.name,
      unit: productModal.unit,
      price: Number(productModal.price) || 0,
      stock: Number(productModal.stock) || 0,
      status: productModal.status,
    });
    if (!res.success) {
      setProductModalErr(res.message || 'Failed to save product.');
      return;
    }
    setProductModal(null);
    onToast(productModal.id ? 'Product updated' : 'Product added');
  };

  const handleAdjustStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal) return;
    const res = await onAdjustStock(
      adjustModal.product.id,
      Number(adjustModal.delta) || 0,
      adjustModal.note
    );
    if (!res.success) {
      setAdjustErr(res.message || 'Invalid stock adjustment.');
      return;
    }
    setAdjustModal(null);
    onToast(`Updated stock for ${adjustModal.product.name}`);
  };

  const handleSpreadsheetPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseProductsSpreadsheet(file);
      if (parsed.length === 0) {
        onToast('No valid product rows found in spreadsheet');
        return;
      }
      setPendingImport({ fileName: file.name, rows: parsed });
    } catch {
      onToast('Could not read file — upload .xlsx or .csv');
    }
  };

  const handleSaveSalespersonSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spModal) return;
    const res = await onSaveSalesperson({
      id: spModal.id,
      name: spModal.name,
      email: spModal.email.trim(),
      pin: spModal.pin,
      status: spModal.status,
    });
    if (!res.success) {
      setSpModalErr(res.message || 'Failed to save salesperson.');
      return;
    }
    setSpModal(null);
    onToast(spModal.id ? 'Salesperson updated' : 'Salesperson added');
  };

  const handleToggleSalespersonAccess = async (sp: Salesperson) => {
    const nextStatus = sp.status === 'Active' ? 'Inactive' : 'Active';
    const res = await onSaveSalesperson({
      id: sp.id,
      name: sp.name,
      pin: sp.pin,
      status: nextStatus,
    });
    if (res.success) {
      onToast(`${sp.name} access set to ${nextStatus}`);
    }
  };

  const handleCopyAccessLink = async (spId: string) => {
    const url = `${window.location.origin}${window.location.pathname}?role=salesperson&sp=${encodeURIComponent(spId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkId(spId);
      onToast(`Copied direct login link for ${spId}`);
      setTimeout(() => setCopiedLinkId(null), 2000);
    } catch {
      onToast(url);
    }
  };

  const navItems: {
    id: AdminTab;
    label: string;
    count?: number;
    icon: typeof LayoutDashboard;
    subtitle: string;
  }[] = [
    {
      id: 'overview',
      label: 'Overview',
      icon: LayoutDashboard,
      subtitle: 'Real-time stock KPIs, recent confirmed orders, and replenishment queue.',
    },
    {
      id: 'orders',
      label: 'Sales Orders',
      count: db.totalOrderCount ?? db.orders.length,
      icon: ClipboardList,
      subtitle: 'Inspect, edit quantities with automatic stock deltas, cancel, or export to Excel.',
    },
    {
      id: 'products',
      label: 'Products & Stock',
      count: db.products.length,
      icon: Package,
      subtitle: 'Full SKU catalog, live stock levels, adjustments, and Excel/CSV import-export.',
    },
    {
      id: 'salespersons',
      label: 'Salespersons',
      count: db.salespersons.length,
      icon: Users,
      subtitle: useSupabaseAuth
        ? 'Manage field rep names, login emails, instant access control, and direct mobile links.'
        : 'Manage field rep names, PINs, access status, and direct mobile sign-in links.',
    },
    {
      id: 'transactions',
      label: 'Stock Ledger',
      count: db.totalTxCount ?? db.stockTransactions.length,
      icon: History,
      subtitle: 'Audit trail of every order deduction, order edit, cancellation restore, and restock.',
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      subtitle: useSupabaseAuth
        ? 'Company identity, currency, low-stock threshold, and Excel backup export.'
        : 'Company identity, currency, Admin PIN, low-stock threshold, and workbook export.',
    },
  ];

  const activeNav = navItems.find((n) => n.id === tab)!;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-6">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Desktop Executive Sidebar Navigation (240px) */}
        <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:sticky lg:top-20 space-y-4">
          <div className="rounded-2xl bg-[#0F172A] p-3 shadow-lg space-y-1 border border-slate-800/80">
            <div className="px-3 pb-2 pt-1">
              <p className="text-[11px] font-semibold tracking-wide text-slate-400">
                Admin Console
              </p>
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-all whitespace-nowrap ${
                    isActive
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 p-4 text-white shadow-md space-y-3">
            <div>
              <p className="text-xs font-bold">Excel Reporting</p>
              <p className="mt-0.5 text-xs text-emerald-50/90 leading-relaxed">
                Download confirmed orders formatted for accounting.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportOrders}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white px-3 text-xs font-bold text-teal-800 shadow-xs transition-colors hover:bg-emerald-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Export Orders (.xlsx)</span>
            </button>
          </div>
        </aside>

        {/* Mobile / Tablet Compact Tab Switcher */}
        <div className="flex items-center justify-between gap-3 lg:hidden">
          <nav className="flex flex-1 items-center gap-1 overflow-x-auto rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
            {navItems.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`h-9 rounded-lg px-3 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <button
            type="button"
            onClick={handleExportOrders}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 text-xs font-bold text-white shadow-xs hover:from-emerald-700 hover:to-teal-700 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Export (.xlsx)</span>
          </button>
        </div>

        {/* Main Workspace Content */}
        <div className="min-w-0 flex-1 space-y-5">
          {/* Contextual Page Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-4">
            <div>
              <p className="text-xs font-semibold text-blue-700">
                <span>{db.settings.companyName}</span>
                <span className="mx-1.5 text-slate-300" aria-hidden="true">/</span>
                <span className="text-slate-600">{activeNav.label}</span>
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0F172A]">
                {activeNav.label}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">{activeNav.subtitle}</p>
            </div>
            {tab === 'orders' && (
              <button
                type="button"
                onClick={handleExportOrders}
                className="hidden lg:inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-xs font-bold text-white shadow-xs hover:from-emerald-700 hover:to-teal-700 whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Export Confirmed Orders (.xlsx)</span>
              </button>
            )}
          </div>

          {/* OVERVIEW TAB */}
          {tab === 'overview' && (
            <div className="space-y-6">
              {/* Colorful 5 KPI Strip */}
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
                <div className="surface-card card-lift rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Total Products</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 shrink-0">
                      <Boxes className="h-4.5 w-4.5" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight text-[#0F172A] tabular-nums">
                    {db.products.length}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-blue-700">
                    {db.products.filter((p) => p.status === 'Active').length} active SKUs
                  </p>
                </div>

                <div className="surface-card card-lift rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Available Stock</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 shrink-0">
                      <Package className="h-4.5 w-4.5" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight text-[#0F172A] tabular-nums">
                    {formatQty(totalAvailableStock)}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-amber-700">
                    {lowStockProducts.length} items low or out
                  </p>
                </div>

                <div className="surface-card card-lift rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Stock Value</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
                      <TrendingUp className="h-4.5 w-4.5" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl xl:text-2xl font-extrabold tracking-tight text-[#0F172A] tabular-nums truncate">
                    {formatMoney(totalStockValue, db.settings.currency)}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-emerald-700">
                    {db.products.filter((p) => p.stock > 0).length} stocked SKUs
                  </p>
                </div>

                <div className="surface-card card-lift rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Confirmed Orders</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 shrink-0">
                      <ClipboardList className="h-4.5 w-4.5" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight text-[#0F172A] tabular-nums">
                    {confirmedOrders.length}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-slate-500">
                    {db.orders.filter((o) => o.status === 'CANCELLED').length} cancelled
                  </p>
                </div>

                <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-teal-600 p-5 text-white shadow-md">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-blue-100">Confirmed Sales</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 text-white shrink-0">
                      <TrendingUp className="h-4.5 w-4.5" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl xl:text-2xl font-extrabold tracking-tight text-white tabular-nums truncate">
                    {formatMoney(totalRevenue, db.settings.currency)}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-teal-100">
                    {db.salespersons.filter((s) => s.status === 'Active').length} active reps
                  </p>
                </div>
              </div>

              {/* Live Visual Analytics Row */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                {/* Inventory Health Breakdown */}
                <div className="xl:col-span-5 surface-card rounded-2xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-[#0F172A]">Inventory Health</h2>
                      <button
                        type="button"
                        onClick={() => setTab('products')}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Open Catalog
                      </button>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Live distribution across {inventoryHealth.totalActive} active SKUs
                    </p>

                    <div className="mt-4 flex h-4 w-full overflow-hidden rounded-full bg-slate-100">
                      {inventoryHealth.healthy > 0 && (
                        <div
                          className="h-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${inventoryHealth.healthyPct}%` }}
                          title={`Healthy: ${inventoryHealth.healthy}`}
                        />
                      )}
                      {inventoryHealth.low > 0 && (
                        <div
                          className="h-full bg-amber-400 transition-all duration-300"
                          style={{ width: `${inventoryHealth.lowPct}%` }}
                          title={`Low Stock: ${inventoryHealth.low}`}
                        />
                      )}
                      {inventoryHealth.out > 0 && (
                        <div
                          className="h-full bg-rose-500 transition-all duration-300"
                          style={{ width: `${inventoryHealth.outPct}%` }}
                          title={`Out of Stock: ${inventoryHealth.out}`}
                        />
                      )}
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
                    <div>
                      <p className="text-xs font-semibold text-emerald-700">Healthy</p>
                      <p className="mt-0.5 font-mono text-lg font-extrabold text-[#0F172A] tabular-nums">
                        {inventoryHealth.healthy}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {inventoryHealth.healthyPct}% of catalog
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-amber-700">Low Stock</p>
                      <p className="mt-0.5 font-mono text-lg font-extrabold text-[#0F172A] tabular-nums">
                        {inventoryHealth.low}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        &le; {db.settings.lowStockThreshold} units
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-rose-700">Out of Stock</p>
                      <p className="mt-0.5 font-mono text-lg font-extrabold text-[#0F172A] tabular-nums">
                        {inventoryHealth.out}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {inventoryHealth.outPct}% unavailable
                      </p>
                    </div>
                  </div>
                </div>

                {/* Salesperson Performance Bars */}
                <div className="xl:col-span-7 surface-card rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-[#0F172A]">Sales by Representative</h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Confirmed sales revenue across your field sales team
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('salespersons')}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Manage Team
                    </button>
                  </div>

                  <div className="mt-4 space-y-3.5">
                    {db.salespersons.map((sp, idx) => {
                      const stats = salespersonStats.get(sp.id) || { count: 0, total: 0 };
                      const widthPct =
                        maxRepSales > 0 ? Math.max(4, Math.round((stats.total / maxRepSales) * 100)) : 0;
                      const barGradients = [
                        'from-blue-600 to-indigo-500',
                        'from-emerald-500 to-teal-500',
                        'from-amber-500 to-orange-500',
                        'from-cyan-500 to-blue-500',
                      ];
                      const barClass = barGradients[idx % barGradients.length];
                      return (
                        <div key={sp.id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#0F172A] truncate">
                              {sp.name}{' '}
                              <span className="font-normal text-slate-400">
                                · {stats.count} {stats.count === 1 ? 'order' : 'orders'}
                              </span>
                            </span>
                            <span className="font-mono font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                              {formatMoney(stats.total, db.settings.currency)}
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r ${barClass} transition-all duration-300`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                {/* Recent Orders */}
                <div className="xl:col-span-8 surface-card rounded-2xl overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <h2 className="text-sm font-bold text-[#0F172A]">Recent Sales Orders</h2>
                    <button
                      type="button"
                      onClick={() => setTab('orders')}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-800"
                    >
                      View all orders
                    </button>
                  </div>
                  <div className="table-scroll">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-500">
                          <th className="px-4 py-3">Order ID</th>
                          <th className="px-4 py-3">Salesperson</th>
                          <th className="px-4 py-3">Shop Name</th>
                          <th className="px-4 py-3 text-right">Total</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {db.orders.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500">
                              No orders submitted yet. Orders placed on mobile appear here live.
                            </td>
                          </tr>
                        ) : (
                          db.orders.slice(0, 7).map((o) => (
                            <tr
                              key={o.orderId}
                              onClick={() => setInspectOrder(o)}
                              className="cursor-pointer transition-colors hover:bg-blue-50/40"
                            >
                              <td className="px-4 py-3 font-mono text-xs font-bold text-blue-700 whitespace-nowrap">
                                {o.orderId}
                              </td>
                              <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                                {o.salespersonName}
                              </td>
                              <td className="px-4 py-3 text-sm font-semibold text-[#0F172A]">
                                {o.shopName}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#0F172A] whitespace-nowrap">
                                {formatMoney(o.grandTotal, db.settings.currency)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className={`text-xs font-bold ${
                                    o.status === 'CONFIRMED' ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {o.status}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Stock Watchlist */}
                <div className="xl:col-span-4 surface-card rounded-2xl overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <h2 className="text-sm font-bold text-[#0F172A]">Low &amp; Out of Stock</h2>
                    <button
                      type="button"
                      onClick={() => setTab('products')}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-800"
                    >
                      Manage stock
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {lowStockProducts.length === 0 ? (
                      <p className="px-5 py-10 text-center text-xs text-slate-500">
                        All active products are adequately stocked.
                      </p>
                    ) : (
                      lowStockProducts.slice(0, 7).map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-amber-50/40 transition-colors">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#0F172A] truncate">{p.name}</p>
                            <p
                              className={`mt-0.5 font-mono text-xs font-bold ${
                                p.stock <= 0 ? 'text-rose-700' : 'text-amber-700'
                              }`}
                            >
                              {p.stock <= 0 ? 'OUT OF STOCK' : `${formatQty(p.stock)} ${p.unit} left`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustModal({ product: p, delta: '50', note: 'Restock' });
                              setAdjustErr(null);
                            }}
                            className="h-8 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0"
                          >
                            + Restock
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ORDERS TAB */}
          {tab === 'orders' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="border-b border-slate-200 p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Search Order ID, shop name, or product..."
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
                    />
                  </div>
                  <select
                    value={orderSpFilter}
                    onChange={(e) => setOrderSpFilter(e.target.value)}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-44"
                  >
                    <option value="ALL">All Salespersons</option>
                    {db.salespersons.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 shrink-0">
                    {(['ALL', 'CONFIRMED', 'CANCELLED'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setOrderStatusFilter(status)}
                        className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          orderStatusFilter === status
                            ? 'bg-white text-[#0B1220] shadow-xs'
                            : 'text-slate-600 hover:text-[#0B1220]'
                        }`}
                      >
                        {status === 'ALL' ? 'All' : status === 'CONFIRMED' ? 'Confirmed' : 'Cancelled'}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedOrderIds.length > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 shrink-0">
                    <span className="text-xs font-semibold text-blue-900">
                      {selectedOrderIds.length} selected
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleExportSelectedOrders}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download Selected (.xlsx)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderIds([])}
                        className="h-8 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="table-scroll">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleAllFilteredOrders}
                          aria-label="Select all visible orders"
                          className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
                        />
                      </th>
                      <th className="px-4 py-3">Order ID</th>
                      <th className="px-4 py-3">Date &amp; Time</th>
                      <th className="px-4 py-3">Salesperson</th>
                      <th className="px-4 py-3">Shop Name</th>
                      <th className="px-4 py-3 text-right">Lines</th>
                      <th className="px-4 py-3 text-right">Grand Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-500">
                          No matching orders found.
                        </td>
                      </tr>
                    ) : (
                      visibleOrders.map((o) => {
                        const checked = selectedOrderIds.includes(o.orderId);
                        return (
                          <tr
                            key={o.orderId}
                            className={`cv-row hover:bg-slate-50/80 ${
                              checked ? 'bg-blue-50/40' : ''
                            }`}
                          >
                            <td className="px-3 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleOrderSelected(o.orderId)}
                                aria-label={`Select order ${o.orderId}`}
                                className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
                              />
                            </td>
                            <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0B1220] whitespace-nowrap">
                              {o.orderId}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                              {o.dateTime}
                            </td>
                            <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {o.salespersonName}
                            </td>
                            <td className="px-4 py-3 text-sm font-semibold text-[#0B1220]">
                              {o.shopName}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                              {o.items.length}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-sm font-semibold text-[#0B1220] whitespace-nowrap">
                              {formatMoney(o.grandTotal, db.settings.currency)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold ${
                                  o.status === 'CONFIRMED' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleExportSingleOrder(o)}
                                  title="Download this order (.xlsx)"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>Excel</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectOrder(o)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>Details</span>
                                </button>
                                {o.status === 'CONFIRMED' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditOrder(o)}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCancellingOrder(o);
                                        setCancelReason('');
                                      }}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 hover:bg-red-100"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      <span>Cancel</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                {filteredOrders.length > visibleOrders.length && (
                  <div className="border-t border-slate-100 p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setOrderLimit((n) => n + 50)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Show More Orders ({filteredOrders.length - visibleOrders.length} remaining)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PRODUCTS & STOCK TAB */}
          {tab === 'products' && (
            <div className="space-y-4">
              <div className="surface-card rounded-2xl p-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-1 flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="Search product name, SKU, or category..."
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
                    />
                  </div>
                  <select
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-48"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c === 'ALL' ? 'All Categories' : c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleSpreadsheetPick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const file = exportProductsTemplateToXlsx(db.products);
                      onToast(`Downloaded ${file}`);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Export Catalog</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProductModalErr(null);
                      setProductModal({
                        open: true,
                        category: 'GENERAL',
                        name: '',
                        unit: 'CASE',
                        price: '0',
                        stock: '0',
                        status: 'Active',
                      });
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 text-xs font-bold text-white shadow-xs hover:from-blue-700 hover:to-indigo-700 whitespace-nowrap"
                  >
                    <PackagePlus className="h-3.5 w-3.5" />
                    <span>Add Product</span>
                  </button>
                </div>
              </div>

              <div className="surface-card rounded-2xl table-scroll">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3">Unit</th>
                      <th className="px-4 py-3 text-right">Unit Price</th>
                      <th className="px-4 py-3 text-right">Available Stock</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {visibleProducts.map((p) => {
                      const pct = Math.min(100, Math.round((p.stock / Math.max(db.settings.lowStockThreshold * 4, 60)) * 100));
                      return (
                        <tr key={p.id} className="cv-row hover:bg-slate-50/80">
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">{p.id}</td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-600">{p.category}</td>
                          <td className="px-4 py-3 font-semibold text-[#0B1220]">{p.name}</td>
                          <td className="px-4 py-3 text-xs font-mono text-slate-600">{p.unit}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#0B1220] whitespace-nowrap">
                            {formatMoney(p.price, db.settings.currency)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2.5">
                              <div className="hidden sm:block h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${
                                    p.stock <= 0
                                      ? 'bg-red-600'
                                      : p.stock <= db.settings.lowStockThreshold
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-600'
                                  }`}
                                  style={{ width: `${p.stock <= 0 ? 100 : Math.max(12, pct)}%` }}
                                />
                              </div>
                              <span
                                className={`font-mono text-sm font-semibold ${
                                  p.stock <= 0
                                    ? 'text-red-700'
                                    : p.stock <= db.settings.lowStockThreshold
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {formatQty(p.stock)}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold text-slate-600">{p.status}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustErr(null);
                                  setAdjustModal({ product: p, delta: '25', note: '' });
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>Stock</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProductModalErr(null);
                                  setProductModal({
                                    open: true,
                                    id: p.id,
                                    category: p.category,
                                    name: p.name,
                                    unit: p.unit,
                                    price: String(p.price),
                                    stock: String(p.stock),
                                    status: p.status,
                                  });
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteProduct(p.id);
                                  onToast(`Deleted ${p.name}`);
                                }}
                                aria-label={`Delete ${p.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredProducts.length > visibleProducts.length && (
                  <div className="border-t border-slate-100 p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setProdLimit((n) => n + 60)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Show More Products ({filteredProducts.length - visibleProducts.length} remaining)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SALESPERSONS TAB */}
          {tab === 'salespersons' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-bold text-[#0B1220]">Salesperson Accounts</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Edit names, update PINs, enable or disable access live, and share direct mobile links.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSpModalErr(null);
                    setSpModal({ name: '', email: '', pin: '', status: 'Active' });
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 text-xs font-bold text-white shadow-xs hover:from-blue-700 hover:to-indigo-700 whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Add Salesperson</span>
                </button>
              </div>

              <div className="table-scroll">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">Salesperson Name</th>
                      <th className="px-4 py-3">{useSupabaseAuth ? 'Login Email' : 'Login PIN'}</th>
                      <th className="px-4 py-3">Access</th>
                      <th className="px-4 py-3 text-right">Confirmed Orders</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {db.salespersons.map((sp) => {
                      const stats = salespersonStats.get(sp.id) || { count: 0, total: 0 };
                      return (
                        <tr key={sp.id} className="cv-row hover:bg-slate-50/80">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-600">
                            {sp.id}
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0B1220]">{sp.name}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            {useSupabaseAuth ? sp.email || '—' : sp.pin}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`text-xs font-semibold ${
                                sp.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {sp.status === 'Active' ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                            {stats.count} · {formatMoney(stats.total, db.settings.currency)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleToggleSalespersonAccess(sp)}
                                className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-semibold ${
                                  sp.status === 'Active'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                {sp.status === 'Active' ? 'Disable Access' : 'Enable Access'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyAccessLink(sp.id)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {copiedLinkId === sp.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                <span>Copy Link</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSpModalErr(null);
                                  setSpModal({
                                    id: sp.id,
                                    name: sp.name,
                                    email: sp.email || '',
                                    pin: useSupabaseAuth ? '' : sp.pin,
                                    status: sp.status,
                                  });
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
                              {!useSupabaseAuth && db.salespersons.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteSalesperson(sp.id);
                                    onToast(`Removed ${sp.name}`);
                                  }}
                                  aria-label={`Remove ${sp.name}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* STOCK TRANSACTIONS LEDGER */}
          {tab === 'transactions' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div>
                  <h2 className="text-sm font-bold text-[#0B1220]">Stock Transactions Ledger</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every deduction, edit delta, cancellation restore, and restock is recorded here.
                  </p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Filter by product, ref ID, actor..."
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
                  />
                </div>
              </div>

              <div className="table-scroll">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                      <th className="px-4 py-3">Date &amp; Time</th>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3 text-right">Change</th>
                      <th className="px-4 py-3 text-right">Stock After</th>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3">Actor &amp; Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                          No stock movements recorded yet.
                        </td>
                      </tr>
                    ) : (
                      visibleTransactions.map((tx) => (
                        <tr key={tx.txId} className="cv-row hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {tx.dateTime}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-[#0B1220]">{tx.productName}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                            {tx.type}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                              tx.qtyChange >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {tx.qtyChange > 0 ? `+${formatQty(tx.qtyChange)}` : formatQty(tx.qtyChange)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-[#0B1220]">
                            {formatQty(tx.stockAfter)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {tx.refId}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {tx.actor} · {tx.note}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                {filteredTransactions.length > visibleTransactions.length && (
                  <div className="border-t border-slate-100 p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setTxLimit((n) => n + 60)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Show More Entries ({filteredTransactions.length - visibleTransactions.length} remaining)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS */}
          {tab === 'settings' && (
            <AdminSettingsTab
              db={db}
              settings={db.settings}
              useSupabaseAuth={useSupabaseAuth}
              onUpdateSettings={onUpdateSettings}
              onResetDemo={onResetDemo}
              onToast={onToast}
            />
          )}
        </div>
      </div>

      {/* INSPECT ORDER DETAILS MODAL */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-[#0B1220]">
                  Order Details · {inspectOrder.orderId}
                </h3>
                <p className="font-mono text-xs text-slate-500 mt-0.5">
                  {inspectOrder.dateTime} · {inspectOrder.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="my-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
              <div>
                <span className="text-slate-500">Shop Name</span>
                <p className="font-semibold text-[#0B1220] mt-0.5">{inspectOrder.shopName}</p>
              </div>
              <div>
                <span className="text-slate-500">Salesperson</span>
                <p className="font-semibold text-[#0B1220] mt-0.5">{inspectOrder.salespersonName}</p>
              </div>
              {inspectOrder.notes && (
                <div className="col-span-2">
                  <span className="text-slate-500">Notes</span>
                  <p className="text-slate-800 mt-0.5">{inspectOrder.notes}</p>
                </div>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Price</th>
                    <th className="px-3 py-2 text-right">Item Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectOrder.items.map((i) => (
                    <tr key={i.productId}>
                      <td className="px-3 py-2 font-medium text-[#0B1220]">{i.name}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatQty(i.qty)} {i.unit}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatMoney(i.price, db.settings.currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatMoney(i.itemTotal, db.settings.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-700">Grand Total</span>
              <span className="font-mono text-lg font-bold text-[#0B1220]">
                {formatMoney(inspectOrder.grandTotal, db.settings.currency)}
              </span>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleExportSingleOrder(inspectOrder)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Order (.xlsx)</span>
              </button>
              {inspectOrder.status === 'CONFIRMED' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectOrder;
                    setInspectOrder(null);
                    handleOpenEditOrder(target);
                  }}
                  className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Edit Order
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="h-10 rounded-xl bg-[#0B1220] px-4 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN EDIT ORDER MODAL */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-[#0B1220]">
                  Edit Order · {editingOrder.orderId}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Quantity changes automatically deduct or restore stock in the central inventory.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="my-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Name</label>
                <input
                  type="text"
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="hidden sm:grid sm:grid-cols-12 sm:gap-2 px-1 pb-1 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                <span className="col-span-5">Product</span>
                <span className="col-span-2 text-center">Qty</span>
                <span className="col-span-2 text-right">Unit Price</span>
                <span className="col-span-2 text-right">Line Total</span>
                <span className="col-span-1" />
              </div>

              {editItems.map((line) => {
                const prod = db.products.find((p) => p.id === line.productId);
                const oldItem = editingOrder.items.find((i) => i.productId === line.productId);
                const maxAllowed = (prod?.stock || 0) + (oldItem?.qty || 0);
                const lineTotal = Math.round(line.qty * line.price * 100) / 100;
                return (
                  <div
                    key={line.productId}
                    className="grid grid-cols-1 gap-2 py-2 border-b border-slate-100 last:border-b-0 sm:grid-cols-12 sm:items-center"
                  >
                    <div className="sm:col-span-5 min-w-0">
                      <p className="text-xs font-semibold text-[#0B1220] truncate">
                        {prod?.name || oldItem?.name || line.productId}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Max qty: {formatQty(maxAllowed)} {prod?.unit || oldItem?.unit || ''}
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        max={maxAllowed}
                        step="any"
                        aria-label="Quantity"
                        value={line.qty}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setEditItems((prev) =>
                            prev.map((x) =>
                              x.productId === line.productId ? { ...x, qty: val } : x
                            )
                          );
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 text-center font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        aria-label="Unit price"
                        value={line.price}
                        onChange={(e) => {
                          const val = Math.max(0, Math.round((Number(e.target.value) || 0) * 100) / 100);
                          setEditItems((prev) =>
                            prev.map((x) =>
                              x.productId === line.productId ? { ...x, price: val } : x
                            )
                          );
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 px-2 text-right font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 text-right font-mono text-xs font-semibold text-[#0B1220]">
                      {formatMoney(lineTotal, db.settings.currency)}
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setEditItems((prev) => prev.filter((x) => x.productId !== line.productId))
                        }
                        aria-label="Remove item"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="flex gap-2 border-t border-slate-100 pt-3 mt-2">
                <select
                  value={addProductToOrderId}
                  onChange={(e) => setAddProductToOrderId(e.target.value)}
                  className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                >
                  <option value="">+ Add another product to order...</option>
                  {db.products
                    .filter(
                      (p) =>
                        p.status === 'Active' &&
                        p.stock > 0 &&
                        !editItems.some((ei) => ei.productId === p.id)
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stock} avail · {formatMoney(p.price, db.settings.currency)})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!addProductToOrderId}
                  onClick={() => {
                    if (!addProductToOrderId) return;
                    const p = db.products.find((x) => x.id === addProductToOrderId);
                    setEditItems((prev) => [
                      ...prev,
                      { productId: addProductToOrderId, qty: 1, price: p ? p.price : 0 },
                    ]);
                    setAddProductToOrderId('');
                  }}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-slate-600">Updated Grand Total</span>
              <span className="font-mono text-base font-bold text-[#0B1220]">
                {formatMoney(
                  editItems.reduce((sum, item) => sum + item.qty * item.price, 0),
                  db.settings.currency
                )}
              </span>
            </div>

            {editOrderErr && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {editOrderErr}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={savingOrder}
                onClick={() => setEditingOrder(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingOrder}
                onClick={handleSaveEditedOrder}
                className="h-10 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-55"
              >
                {savingOrder ? 'Saving...' : 'Save Changes & Adjust Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANCEL ORDER CONFIRM MODAL */}
      {cancellingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-[#0B1220]">
              Cancel Order {cancellingOrder.orderId}?
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              All {cancellingOrder.items.length} product quantities for {cancellingOrder.shopName} will be restored to central stock automatically.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cancellation Reason
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g., Shop closed / Duplicate entry"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancellingOrder(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelOrder}
                className="h-10 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700"
              >
                Cancel &amp; Restore Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {productModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <form
            onSubmit={handleSaveProductSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B1220]">
                {productModal.id ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
              <input
                type="text"
                required
                value={productModal.name}
                onChange={(e) => setProductModal({ ...productModal, name: e.target.value })}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={productModal.category}
                  onChange={(e) => setProductModal({ ...productModal, category: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                <input
                  type="text"
                  value={productModal.unit}
                  onChange={(e) => setProductModal({ ...productModal, unit: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unit Price ({db.settings.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={productModal.price}
                  onChange={(e) => setProductModal({ ...productModal, price: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Stock</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={productModal.stock}
                  onChange={(e) => setProductModal({ ...productModal, stock: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={productModal.status}
                onChange={(e) =>
                  setProductModal({
                    ...productModal,
                    status: e.target.value as 'Active' | 'Inactive',
                  })
                }
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            {productModalErr && (
              <p className="text-xs font-medium text-red-700">{productModalErr}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProductModal(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADJUST STOCK MODAL */}
      {adjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <form
            onSubmit={handleAdjustStockSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B1220]">Adjust Stock</h3>
              <button
                type="button"
                onClick={() => setAdjustModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              <strong className="text-[#0B1220]">{adjustModal.product.name}</strong> · Current Stock:{' '}
              <span className="font-mono font-semibold">{formatQty(adjustModal.product.stock)}</span>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity Change (use negative to deduct, e.g. -5)
              </label>
              <input
                type="number"
                step="any"
                required
                value={adjustModal.delta}
                onChange={(e) => setAdjustModal({ ...adjustModal, delta: e.target.value })}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason / Note</label>
              <input
                type="text"
                value={adjustModal.note}
                onChange={(e) => setAdjustModal({ ...adjustModal, note: e.target.value })}
                placeholder="e.g., Supplier shipment / Damaged stock"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            {adjustErr && <p className="text-xs font-medium text-red-700">{adjustErr}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustModal(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Apply Adjustment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EXCEL / CSV IMPORT MODAL */}
      {pendingImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#0B1220]">Import Product List</h3>
                <p className="mt-1 text-xs text-slate-600">
                  Found <strong className="font-mono">{pendingImport.rows.length}</strong> products in{' '}
                  <span className="font-mono">{pendingImport.fileName}</span>. Choose how to apply them:
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={async () => {
                  const n = await onImportProducts(pendingImport.rows, 'merge');
                  setPendingImport(null);
                  onToast(`Merged ${n} products into catalog`);
                }}
                className="h-11 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Merge &amp; Update Existing Products
              </button>
              <button
                type="button"
                onClick={async () => {
                  const n = await onImportProducts(pendingImport.rows, 'replace');
                  setPendingImport(null);
                  onToast(`Replaced catalog with ${n} imported products`);
                }}
                className="h-11 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                Replace Entire Product Catalog
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT SALESPERSON MODAL */}
      {spModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/50 p-4">
          <form
            onSubmit={handleSaveSalespersonSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B1220]">
                {spModal.id ? `Edit ${spModal.id}` : 'Add Salesperson'}
              </h3>
              <button
                type="button"
                onClick={() => setSpModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={spModal.name}
                onChange={(e) => setSpModal({ ...spModal, name: e.target.value })}
                placeholder="e.g., Salesperson D or Ahmed Ali"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            {useSupabaseAuth && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Login Email
                </label>
                <input
                  type="email"
                  required={!spModal.id}
                  readOnly={Boolean(spModal.id)}
                  value={spModal.email}
                  onChange={(e) => setSpModal({ ...spModal, email: e.target.value })}
                  placeholder="e.g., ahmed@almas.app"
                  className={`h-10 w-full rounded-xl border border-slate-300 px-3 text-sm ${
                    spModal.id ? 'bg-slate-50 text-slate-500' : 'bg-white'
                  }`}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {useSupabaseAuth && spModal.id ? 'New PIN / Password (optional)' : 'Access PIN'}
              </label>
              <input
                type="text"
                required={!useSupabaseAuth || !spModal.id}
                value={spModal.pin}
                onChange={(e) => setSpModal({ ...spModal, pin: e.target.value })}
                placeholder={
                  useSupabaseAuth
                    ? spModal.id
                      ? 'Leave blank to keep current PIN'
                      : 'Minimum 6 characters'
                    : '4-digit PIN'
                }
                className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Access Status</label>
              <select
                value={spModal.status}
                onChange={(e) =>
                  setSpModal({ ...spModal, status: e.target.value as 'Active' | 'Inactive' })
                }
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive (Disabled)</option>
              </select>
            </div>
            {spModalErr && <p className="text-xs font-medium text-red-700">{spModalErr}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSpModal(null)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Save Salesperson
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
