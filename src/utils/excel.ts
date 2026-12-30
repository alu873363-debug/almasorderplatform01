import * as XLSX from 'xlsx';
import { Order, Product } from '../types';

/**
 * Exports confirmed orders to a real .xlsx workbook matching the required columns:
 * Order ID | Date and Time | Salesperson Name | Shop Name | Product Name | Quantity | Unit Price | Item Total | Grand Total
 */
export function exportSelectedOrdersToXlsx(
  ordersToExport: Order[],
  currency: string,
  customFileName?: string
): { count: number; fileName: string } {
  const headers = [
    'Order ID',
    'Date and Time',
    'Salesperson Name',
    'Shop Name',
    'Product Name',
    'Quantity',
    `Unit Price (${currency})`,
    `Item Total (${currency})`,
    `Grand Total (${currency})`,
  ];

  const rows: (string | number)[][] = [headers];

  ordersToExport.forEach((order) => {
    if (!order.items || order.items.length === 0) return;
    order.items.forEach((item, idx) => {
      rows.push([
        order.orderId,
        order.dateTime,
        order.salespersonName,
        order.shopName,
        item.name,
        item.qty,
        item.price,
        item.itemTotal,
        idx === 0 ? order.grandTotal : '',
      ]);
    });
  });

  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 24 },
    { wch: 36 },
    { wch: 10 },
    { wch: 15 },
    { wch: 16 },
    { wch: 16 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    ordersToExport.length === 1 ? ordersToExport[0].orderId.slice(0, 31) : 'Sales Orders'
  );

  const today = new Date().toISOString().slice(0, 10);
  const fileName =
    customFileName ||
    (ordersToExport.length === 1
      ? `${ordersToExport[0].orderId}.xlsx`
      : `Selected_Sales_Orders_${today}.xlsx`);
  XLSX.writeFile(workbook, fileName);

  return { count: ordersToExport.length, fileName };
}

export function exportConfirmedOrdersToXlsx(orders: Order[], currency: string): { count: number; fileName: string } {
  const confirmed = orders.filter((o) => o.status === 'CONFIRMED');
  const today = new Date().toISOString().slice(0, 10);
  return exportSelectedOrdersToXlsx(confirmed, currency, `Confirmed_Sales_Orders_${today}.xlsx`);
}

export function exportProductsTemplateToXlsx(products: Product[]): string {
  const headers = ['ID', 'Category', 'Product Name', 'Unit', 'Unit Price', 'Stock', 'Status'];
  const rows: (string | number)[][] = [
    headers,
    ...products.map((p) => [p.id, p.category, p.name, p.unit, p.price, p.stock, p.status]),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 10 },
    { wch: 18 },
    { wch: 40 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Products');
  const today = new Date().toISOString().slice(0, 10);
  const fileName = `Distribution_Products_${today}.xlsx`;
  XLSX.writeFile(workbook, fileName);
  return fileName;
}

export function exportGoogleSheetReadyWorkbook(db: {
  products: Product[];
  salespersons: { id: string; name: string; pin: string; status: string }[];
  shops: { id: string; name: string; area: string; phone: string; addedBy: string; createdAt: string }[];
  orders: Order[];
  stockTransactions: {
    txId: string;
    dateTime: string;
    productId: string;
    productName: string;
    type: string;
    qtyChange: number;
    stockAfter: number;
    refId: string;
    actor: string;
    note: string;
  }[];
  settings: { companyName: string; currency: string; adminPin: string; lowStockThreshold: number };
}): string {
  const wb = XLSX.utils.book_new();

  const productsSheet = XLSX.utils.aoa_to_sheet([
    ['Product ID', 'Category', 'Product Name', 'Unit', 'Unit Price', 'Stock', 'Status'],
    ...db.products.map((p) => [p.id, p.category, p.name, p.unit, p.price, p.stock, p.status]),
  ]);
  productsSheet['!cols'] = [{ wch: 12 }, { wch: 18 }, { wch: 42 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, productsSheet, 'Products');

  const spSheet = XLSX.utils.aoa_to_sheet([
    ['Salesperson ID', 'Name', 'PIN', 'Status'],
    ...db.salespersons.map((s) => [s.id, s.name, s.pin, s.status]),
  ]);
  spSheet['!cols'] = [{ wch: 16 }, { wch: 24 }, { wch: 12 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, spSheet, 'Salespersons');

  const shopsSheet = XLSX.utils.aoa_to_sheet([
    ['Shop ID', 'Shop Name', 'Area', 'Phone', 'Added By', 'Created At'],
    ...db.shops.map((sh) => [sh.id, sh.name, sh.area, sh.phone, sh.addedBy, sh.createdAt]),
  ]);
  shopsSheet['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 22 }, { wch: 16 }, { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, shopsSheet, 'Shops');

  const ordersSheet = XLSX.utils.aoa_to_sheet([
    ['Order ID', 'Date & Time', 'Salesperson ID', 'Salesperson Name', 'Shop Name', 'Grand Total', 'Status', 'Notes'],
    ...[...db.orders].reverse().map((o) => [
      o.orderId,
      o.dateTime,
      o.salespersonId,
      o.salespersonName,
      o.shopName,
      o.grandTotal,
      o.status,
      o.notes || '',
    ]),
  ]);
  ordersSheet['!cols'] = [{ wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 24 }, { wch: 14 }, { wch: 12 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, ordersSheet, 'Orders');

  const orderItemsRows: (string | number)[][] = [
    ['Order ID', 'Product ID', 'Product Name', 'Unit', 'Quantity', 'Unit Price', 'Item Total'],
  ];
  [...db.orders].reverse().forEach((o) => {
    o.items.forEach((it) => {
      orderItemsRows.push([o.orderId, it.productId, it.name, it.unit, it.qty, it.price, it.itemTotal]);
    });
  });
  const orderItemsSheet = XLSX.utils.aoa_to_sheet(orderItemsRows);
  orderItemsSheet['!cols'] = [{ wch: 20 }, { wch: 12 }, { wch: 38 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, orderItemsSheet, 'Order Items');

  const txSheet = XLSX.utils.aoa_to_sheet([
    ['Tx ID', 'Date & Time', 'Product ID', 'Product Name', 'Type', 'Qty Change', 'Stock After', 'Reference ID', 'Actor', 'Note'],
    ...[...db.stockTransactions].reverse().map((tx) => [
      tx.txId,
      tx.dateTime,
      tx.productId,
      tx.productName,
      tx.type,
      tx.qtyChange,
      tx.stockAfter,
      tx.refId,
      tx.actor,
      tx.note,
    ]),
  ]);
  txSheet['!cols'] = [{ wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 36 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, txSheet, 'Stock Transactions');

  const settingsSheet = XLSX.utils.aoa_to_sheet([
    ['Key', 'Value'],
    ['COMPANY_NAME', db.settings.companyName],
    ['CURRENCY', db.settings.currency],
    ['ADMIN_PIN', db.settings.adminPin],
    ['LOW_STOCK_THRESHOLD', db.settings.lowStockThreshold],
  ]);
  settingsSheet['!cols'] = [{ wch: 24 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, settingsSheet, 'Settings');

  const fileName = 'Distribution_Google_Sheet_Ready.xlsx';
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export interface ParsedProductRow {
  id?: string;
  category: string;
  name: string;
  unit: string;
  price: number;
  stock: number;
  status: 'Active' | 'Inactive';
}

export async function parseProductsSpreadsheet(file: File): Promise<ParsedProductRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const entries = Object.entries(row);
    for (const k of keys) {
      const found = entries.find(([col]) => col.trim().toLowerCase() === k.toLowerCase());
      if (found && String(found[1]).trim() !== '') return String(found[1]).trim();
    }
    return '';
  };

  const results: ParsedProductRow[] = [];
  for (const row of rawRows) {
    const name = pick(row, ['Product Name', 'Name', 'Product', 'Item Name', 'Description']);
    if (!name) continue;
    const id = pick(row, ['ID', 'Product ID', 'SKU', 'Code']);
    const category = pick(row, ['Category', 'Group', 'Department']) || 'GENERAL';
    const unit = pick(row, ['Unit', 'UOM', 'Pack']) || 'PCS';
    const priceRaw = Number(pick(row, ['Unit Price', 'Price', 'Rate', 'Cost'])) || 0;
    const stockRaw = Number(pick(row, ['Stock', 'Available Stock', 'Qty', 'Quantity'])) || 0;
    const statusRaw = pick(row, ['Status', 'Active']);
    const status: 'Active' | 'Inactive' =
      statusRaw.toLowerCase() === 'inactive' ? 'Inactive' : 'Active';

    results.push({
      id: id || undefined,
      category: category.toUpperCase(),
      name,
      unit: unit.toUpperCase(),
      price: Math.max(0, Math.round(priceRaw * 100) / 100),
      stock: Math.max(0, Math.round(stockRaw * 100) / 100),
      status,
    });
  }

  return results;
}
