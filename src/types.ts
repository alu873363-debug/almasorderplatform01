export type UserRole = 'admin' | 'salesperson';

export type ProductStatus = 'Active' | 'Inactive';
export type SalespersonStatus = 'Active' | 'Inactive';
export type OrderStatus = 'CONFIRMED' | 'CANCELLED';

export type StockTxType =
  | 'ORDER_DEDUCT'
  | 'ORDER_EDIT'
  | 'ORDER_CANCEL_RESTORE'
  | 'RESTOCK'
  | 'ADJUSTMENT'
  | 'INITIAL_STOCK'
  | 'ADMIN_EDIT';

export interface Product {
  id: string;
  category: string;
  name: string;
  unit: string;
  price: number;
  stock: number;
  status: ProductStatus;
}

export interface Salesperson {
  id: string;
  name: string;
  pin: string;
  status: SalespersonStatus;
  email?: string;
  authId?: string;
}

export interface OrderItem {
  productId: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
  itemTotal: number;
}

export interface Order {
  orderId: string;
  dateTime: string;
  salespersonId: string;
  salespersonName: string;
  shopName: string;
  grandTotal: number;
  status: OrderStatus;
  notes: string;
  items: OrderItem[];
  editedAt?: string;
}

export interface StockTransaction {
  txId: string;
  dateTime: string;
  productId: string;
  productName: string;
  type: StockTxType;
  qtyChange: number;
  stockAfter: number;
  refId: string;
  actor: string;
  note: string;
}

export interface AppSettings {
  adminPin: string;
  currency: string;
  companyName: string;
  lowStockThreshold: number;
}

export interface SessionUser {
  role: UserRole;
  id: string;
  name: string;
}

export interface CartItem {
  productId: string;
  qty: number;
  price?: number;
}

export interface StockValidationIssue {
  productId: string;
  name: string;
  available: number;
  requested: number;
  message: string;
}

export interface OrderSubmitResult {
  success: boolean;
  code?: 'INSUFFICIENT_STOCK' | 'VALIDATION_ERROR' | 'LOCK_BUSY';
  message?: string;
  issues?: StockValidationIssue[];
  order?: Order;
}

export interface Shop {
  id: string;
  name: string;
  area: string;
  phone: string;
  addedBy: string;
  createdAt: string;
}

export interface DistributionDatabase {
  products: Product[];
  salespersons: Salesperson[];
  shops: Shop[];
  orders: Order[];
  stockTransactions: StockTransaction[];
  settings: AppSettings;
  revision: number;
  lastUpdated: string;
  totalOrderCount?: number;
  totalTxCount?: number;
}
