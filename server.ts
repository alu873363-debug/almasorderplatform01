import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createInitialDatabase } from './src/data/seedData.ts';
import type {
  AppSettings,
  CartItem,
  DistributionDatabase,
  Order,
  OrderItem,
  Product,
  Salesperson,
  SessionUser,
  Shop,
  StockTransaction,
  StockValidationIssue,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'distribution-db.json');

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function formatTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function generateId(prefix: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ts = `${String(d.getFullYear()).slice(-2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}-${ts}-${rand}`;
}

// Mutex queue to serialize every write and guarantee First-Confirmed, First-Served stock integrity
let lockTail: Promise<void> = Promise.resolve();
function withLock<T>(task: () => Promise<T> | T): Promise<T> {
  const next = lockTail.then(() => task());
  lockTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

let cachedDb: DistributionDatabase | null = null;

function ensureDbFile(): DistributionDatabase {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
    cachedDb = initial;
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DistributionDatabase;
    if (!Array.isArray(parsed.products) || !Array.isArray(parsed.salespersons)) {
      const initial = createInitialDatabase();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
      cachedDb = initial;
      return initial;
    }
    if (!Array.isArray(parsed.shops)) parsed.shops = [];
    if (!Array.isArray(parsed.orders)) parsed.orders = [];
    if (!Array.isArray(parsed.stockTransactions)) parsed.stockTransactions = [];
    cachedDb = parsed;
    return parsed;
  } catch {
    const initial = createInitialDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
    cachedDb = initial;
    return initial;
  }
}

const sseClients = new Set<Response>();
const MAX_DEFAULT_TX_ADMIN = 300;
const MAX_DEFAULT_ORDERS_SP = 100;

interface CachedPayload {
  etag: string;
  raw: Buffer;
  gzip: Buffer;
}
let payloadCacheRev = -1;
const payloadCache = new Map<string, CachedPayload>();

function clearPayloadCache(rev: number) {
  if (rev !== payloadCacheRev) {
    payloadCache.clear();
    payloadCacheRev = rev;
  }
}

function buildScopedDb(db: DistributionDatabase, role?: string, userId?: string, fullTx?: boolean): DistributionDatabase {
  const totalOrderCount = db.orders.length;
  const totalTxCount = db.stockTransactions.length;

  if (role === 'public') {
    return {
      products: [],
      salespersons: db.salespersons.map((s) => ({ ...s, pin: '' })),
      shops: [],
      orders: [],
      stockTransactions: [],
      settings: { ...db.settings, adminPin: '' },
      revision: db.revision,
      lastUpdated: db.lastUpdated,
      totalOrderCount: 0,
      totalTxCount: 0,
    };
  }

  if (role === 'login') {
    return {
      products: [],
      salespersons: db.salespersons,
      shops: [],
      orders: [],
      stockTransactions: [],
      settings: db.settings,
      revision: db.revision,
      lastUpdated: db.lastUpdated,
      totalOrderCount: 0,
      totalTxCount: 0,
    };
  }

  if (role === 'salesperson') {
    const cleanId = String(userId || '');
    return {
      products: db.products,
      salespersons: db.salespersons.map((s) => ({ ...s, pin: '' })),
      shops: db.shops,
      orders: db.orders.filter((o) => o.salespersonId === cleanId).slice(0, MAX_DEFAULT_ORDERS_SP),
      stockTransactions: [],
      settings: { ...db.settings, adminPin: '' },
      revision: db.revision,
      lastUpdated: db.lastUpdated,
      totalOrderCount,
      totalTxCount: 0,
    };
  }

  return {
    ...db,
    stockTransactions: fullTx ? db.stockTransactions : db.stockTransactions.slice(0, MAX_DEFAULT_TX_ADMIN),
    totalOrderCount,
    totalTxCount,
  };
}

function sendCachedJson(req: Request, res: Response, cacheKey: string, db: DistributionDatabase, dataFactory: () => DistributionDatabase) {
  clearPayloadCache(db.revision);
  let entry = payloadCache.get(cacheKey);
  if (!entry) {
    const raw = Buffer.from(JSON.stringify(dataFactory()), 'utf8');
    const gzip = raw.length >= 1024 ? zlib.gzipSync(raw, { level: 6 }) : raw;
    entry = {
      etag: `"almas-r${db.revision}-${cacheKey}"`,
      raw,
      gzip,
    };
    if (payloadCache.size > 64) payloadCache.clear();
    payloadCache.set(cacheKey, entry);
  }

  res.setHeader('ETag', entry.etag);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Vary', 'Accept-Encoding');

  if (req.headers['if-none-match'] === entry.etag) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const acceptGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
  if (acceptGzip && entry.raw.length >= 1024) {
    res.setHeader('Content-Encoding', 'gzip');
    res.send(entry.gzip);
  } else {
    res.send(entry.raw);
  }
}

let writeQueue: Promise<void> = Promise.resolve();

function saveDb(next: DistributionDatabase): DistributionDatabase {
  const stamped: DistributionDatabase = {
    ...next,
    revision: (next.revision || 0) + 1,
    lastUpdated: formatTimestamp(),
  };
  cachedDb = stamped;
  clearPayloadCache(stamped.revision);

  // Compact JSON written asynchronously in order (atomic tmp -> rename) so event loop stays responsive
  const serialized = JSON.stringify(stamped);
  writeQueue = writeQueue
    .then(async () => {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DB_FILE}.tmp`;
      await fs.promises.writeFile(tmpFile, serialized, 'utf8');
      await fs.promises.rename(tmpFile, DB_FILE);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });

  // Lightweight SSE notification (~55 bytes instead of broadcasting entire DB to every phone!)
  const payload = `data: ${JSON.stringify({ revision: stamped.revision, lastUpdated: stamped.lastUpdated })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
  return stamped;
}

async function startServer() {
  ensureDbFile();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // SSE Live Sync Stream
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const current = ensureDbFile();
    res.write(`data: ${JSON.stringify({ revision: current.revision, lastUpdated: current.lastUpdated })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  app.get('/api/version', (req, res) => {
    const db = ensureDbFile();
    const etag = `"almas-v${db.revision}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.json({ revision: db.revision, lastUpdated: db.lastUpdated });
  });

  const sendPublicAsText = (fileName: string, res: Response) => {
    const publicPath = path.resolve(process.cwd(), 'public', fileName);
    const distPath = path.resolve(process.cwd(), 'dist', fileName);
    const target = fs.existsSync(publicPath) ? publicPath : distPath;
    if (!fs.existsSync(target)) {
      res.status(404).type('text/plain').send('File not found');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(target);
  };

  app.get('/Code.txt', (_req, res) => sendPublicAsText('Code.gs', res));
  app.get('/Index.txt', (_req, res) => sendPublicAsText('Index.html', res));

  const sendSupabaseSqlAsText = (fileName: '01_schema_and_rls.sql' | '02_seed_sample_data.sql', res: Response) => {
    const baseDir = path.resolve(process.cwd(), 'supabase');
    const target = path.resolve(baseDir, fileName);
    if (!target.startsWith(baseDir + path.sep) || !fs.existsSync(target)) {
      res.status(404).type('text/plain').send('File not found');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(target);
  };
  app.get('/supabase-01.txt', (_req, res) => sendSupabaseSqlAsText('01_schema_and_rls.sql', res));
  app.get('/supabase-02.txt', (_req, res) => sendSupabaseSqlAsText('02_seed_sample_data.sql', res));

  app.get('/api/db', (req, res) => {
    const db = ensureDbFile();
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
    const fullTx = req.query.fullTx === '1';
    const cacheKey = role === 'salesperson'
      ? `sp:${userId || ''}`
      : role === 'public'
        ? 'pub'
        : role === 'login'
          ? 'login'
          : fullTx
            ? 'admin:full'
            : 'admin';
    sendCachedJson(req, res, cacheKey, db, () => buildScopedDb(db, role, userId, fullTx));
  });

  app.post('/api/login', (req, res) => {
    const { role, identifier, pin } = req.body || {};
    const db = ensureDbFile();
    const cleanPin = String(pin || '').trim();

    if (role === 'admin') {
      if (cleanPin !== db.settings.adminPin) {
        return res.json({ success: false, message: 'Invalid Admin PIN.' });
      }
      return res.json({
        success: true,
        user: { role: 'admin', id: 'ADMIN', name: 'Administrator' },
      });
    }

    const sp = db.salespersons.find(
      (s) => s.id === String(identifier || '') && s.pin === cleanPin && s.status === 'Active'
    );
    if (!sp) {
      return res.json({
        success: false,
        message: 'Invalid PIN or disabled salesperson access.',
      });
    }
    return res.json({
      success: true,
      user: { role: 'salesperson', id: sp.id, name: sp.name },
    });
  });

  app.post('/api/orders', async (req, res) => {
    const { user, shopName, cartItems, notes } = req.body as {
      user: SessionUser;
      shopName: string;
      cartItems: CartItem[];
      notes: string;
    };

    const outcome = await withLock(() => {
      const latestDb = ensureDbFile();
      const sp =
        user?.role === 'salesperson'
          ? latestDb.salespersons.find((s) => s.id === user.id && s.status === 'Active')
          : null;
      if (user?.role === 'salesperson' && !sp) {
        return {
          result: { success: false, code: 'VALIDATION_ERROR', message: 'Salesperson access is disabled.' },
          db: latestDb,
        };
      }

      const cleanShop = String(shopName || '').trim();
      if (!cleanShop) {
        return {
          result: { success: false, code: 'VALIDATION_ERROR', message: 'Shop name is required.' },
          db: latestDb,
        };
      }

      const nonEmpty = (Array.isArray(cartItems) ? cartItems : []).filter((i) => round2(i.qty) > 0);
      if (nonEmpty.length === 0) {
        return {
          result: { success: false, code: 'VALIDATION_ERROR', message: 'Add at least one product.' },
          db: latestDb,
        };
      }

      const productMap = new Map(latestDb.products.map((p) => [p.id, { ...p }]));
      const issues: StockValidationIssue[] = [];
      const verifiedItems: OrderItem[] = [];
      let grandTotal = 0;

      for (const reqItem of nonEmpty) {
        const qty = round2(reqItem.qty);
        const prod = productMap.get(reqItem.productId);
        if (!prod) {
          issues.push({
            productId: reqItem.productId,
            name: `Product ${reqItem.productId}`,
            available: 0,
            requested: qty,
            message: `Product ${reqItem.productId} not found.`,
          });
          continue;
        }
        if (prod.status !== 'Active') {
          issues.push({
            productId: prod.id,
            name: prod.name,
            available: 0,
            requested: qty,
            message: `${prod.name} is inactive.`,
          });
          continue;
        }
        if (qty > prod.stock) {
          issues.push({
            productId: prod.id,
            name: prod.name,
            available: prod.stock,
            requested: qty,
            message:
              prod.stock <= 0
                ? `${prod.name} is OUT OF STOCK.`
                : `Insufficient Stock for ${prod.name} – Only ${prod.stock} Available.`,
          });
          continue;
        }

        const unitPrice =
          reqItem.price !== undefined &&
          reqItem.price !== null &&
          Number.isFinite(Number(reqItem.price)) &&
          Number(reqItem.price) >= 0
            ? round2(Number(reqItem.price))
            : prod.price;
        const itemTotal = round2(qty * unitPrice);
        grandTotal = round2(grandTotal + itemTotal);
        verifiedItems.push({
          productId: prod.id,
          name: prod.name,
          unit: prod.unit,
          qty,
          price: unitPrice,
          itemTotal,
        });
      }

      if (issues.length > 0) {
        return {
          result: {
            success: false,
            code: 'INSUFFICIENT_STOCK',
            message: issues.map((i) => i.message).join(' | '),
            issues,
          },
          db: latestDb,
        };
      }

      const now = formatTimestamp();
      const orderId = generateId('ORD');
      const actorName = sp ? sp.name : user?.name || 'Salesperson';
      const newTxEntries: StockTransaction[] = [];

      verifiedItems.forEach((vi) => {
        const prod = productMap.get(vi.productId);
        if (!prod) return;
        const nextStock = Math.max(0, round2(prod.stock - vi.qty));
        prod.stock = nextStock;
        productMap.set(prod.id, prod);

        newTxEntries.push({
          txId: generateId('TX'),
          dateTime: now,
          productId: prod.id,
          productName: prod.name,
          type: 'ORDER_DEDUCT',
          qtyChange: -vi.qty,
          stockAfter: nextStock,
          refId: orderId,
          actor: actorName,
          note: `Shop: ${cleanShop}`,
        });
      });

      const newOrder: Order = {
        orderId,
        dateTime: now,
        salespersonId: sp ? sp.id : user?.id || 'ADMIN',
        salespersonName: actorName,
        shopName: cleanShop,
        grandTotal,
        status: 'CONFIRMED',
        notes: String(notes || '').trim(),
        items: verifiedItems,
      };

      const committed = saveDb({
        ...latestDb,
        products: latestDb.products.map((p) => productMap.get(p.id) || p),
        orders: [newOrder, ...latestDb.orders],
        stockTransactions: [...newTxEntries, ...latestDb.stockTransactions],
      });

      return { result: { success: true, order: newOrder }, db: committed };
    });

    const scopedDb = user?.role === 'salesperson'
      ? buildScopedDb(outcome.db, 'salesperson', user.id)
      : buildScopedDb(outcome.db, 'admin');
    res.json({ result: outcome.result, db: scopedDb });
  });

  app.post('/api/orders/:orderId/edit', async (req, res) => {
    const { orderId } = req.params;
    const { shopName, notes, editedItems } = req.body as {
      shopName: string;
      notes: string;
      editedItems: { productId: string; qty: number; price?: number }[];
    };

    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const order = db.orders.find((o) => o.orderId === orderId);
      if (!order) return { success: false, message: 'Order not found.', db };
      if (order.status === 'CANCELLED') {
        return { success: false, message: 'Cannot edit a cancelled order.', db };
      }
      const cleanShop = String(shopName || '').trim();
      if (!cleanShop) return { success: false, message: 'Shop name is required.', db };

      const validItems = (Array.isArray(editedItems) ? editedItems : []).filter(
        (i) => round2(i.qty) > 0
      );
      if (validItems.length === 0) {
        return {
          success: false,
          message: 'Order must contain at least one item. Cancel the order instead.',
          db,
        };
      }

      const productMap = new Map(db.products.map((p) => [p.id, { ...p }]));
      const oldQtyByProduct = new Map<string, number>();
      order.items.forEach((item) => {
        oldQtyByProduct.set(item.productId, round2((oldQtyByProduct.get(item.productId) || 0) + item.qty));
      });
      const newQtyByProduct = new Map<string, number>();
      const newPriceByProduct = new Map<string, number>();
      validItems.forEach((item) => {
        newQtyByProduct.set(item.productId, round2((newQtyByProduct.get(item.productId) || 0) + item.qty));
        if (
          item.price !== undefined &&
          item.price !== null &&
          Number.isFinite(Number(item.price)) &&
          Number(item.price) >= 0
        ) {
          newPriceByProduct.set(item.productId, round2(Number(item.price)));
        }
      });

      const allProductIds = new Set([...oldQtyByProduct.keys(), ...newQtyByProduct.keys()]);
      const issues: string[] = [];

      for (const pid of allProductIds) {
        const extraNeeded = round2((newQtyByProduct.get(pid) || 0) - (oldQtyByProduct.get(pid) || 0));
        if (extraNeeded > 0) {
          const prod = productMap.get(pid);
          if (!prod) {
            issues.push(`Product ${pid} not found.`);
          } else if (extraNeeded > prod.stock) {
            issues.push(
              `Insufficient stock for ${prod.name}: need ${extraNeeded} more, only ${prod.stock} available.`
            );
          }
        }
      }

      if (issues.length > 0) {
        return { success: false, message: issues.join(' | '), db };
      }

      const now = formatTimestamp();
      const txRows: StockTransaction[] = [];

      for (const pid of allProductIds) {
        const oldQty = oldQtyByProduct.get(pid) || 0;
        const newQty = newQtyByProduct.get(pid) || 0;
        const stockDelta = round2(oldQty - newQty);
        if (stockDelta === 0) continue;
        const prod = productMap.get(pid);
        if (!prod) continue;
        const nextStock = Math.max(0, round2(prod.stock + stockDelta));
        prod.stock = nextStock;
        productMap.set(pid, prod);

        txRows.push({
          txId: generateId('TX'),
          dateTime: now,
          productId: prod.id,
          productName: prod.name,
          type: 'ORDER_EDIT',
          qtyChange: stockDelta,
          stockAfter: nextStock,
          refId: orderId,
          actor: 'Administrator',
          note: `Order edited (${oldQty} -> ${newQty})`,
        });
      }

      let grandTotal = 0;
      const finalItems: OrderItem[] = [];
      for (const [pid, qty] of newQtyByProduct.entries()) {
        const oldItem = order.items.find((i) => i.productId === pid);
        const prod = productMap.get(pid);
        const editedPrice = newPriceByProduct.get(pid);
        const unitPrice =
          editedPrice !== undefined
            ? editedPrice
            : oldItem
              ? oldItem.price
              : prod
                ? prod.price
                : 0;
        const name = oldItem ? oldItem.name : prod ? prod.name : pid;
        const unit = oldItem ? oldItem.unit : prod ? prod.unit : 'PCS';
        const itemTotal = round2(qty * unitPrice);
        grandTotal = round2(grandTotal + itemTotal);
        finalItems.push({ productId: pid, name, unit, qty, price: unitPrice, itemTotal });
      }

      const updatedOrder: Order = {
        ...order,
        shopName: cleanShop,
        notes: String(notes || '').trim(),
        items: finalItems,
        grandTotal,
        editedAt: now,
      };

      const committed = saveDb({
        ...db,
        products: db.products.map((p) => productMap.get(p.id) || p),
        orders: db.orders.map((o) => (o.orderId === orderId ? updatedOrder : o)),
        stockTransactions: [...txRows, ...db.stockTransactions],
      });

      return { success: true, db: committed };
    });

    res.json(outcome);
  });

  app.post('/api/orders/:orderId/cancel', async (req, res) => {
    const { orderId } = req.params;
    const { reason } = req.body as { reason: string };

    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const order = db.orders.find((o) => o.orderId === orderId);
      if (!order) return { success: false, message: 'Order not found.', db };
      if (order.status === 'CANCELLED') {
        return { success: false, message: 'Order is already cancelled.', db };
      }

      const now = formatTimestamp();
      const productMap = new Map(db.products.map((p) => [p.id, { ...p }]));
      const txRows: StockTransaction[] = [];

      order.items.forEach((item) => {
        const prod = productMap.get(item.productId);
        if (!prod) return;
        const nextStock = round2(prod.stock + item.qty);
        prod.stock = nextStock;
        productMap.set(prod.id, prod);

        txRows.push({
          txId: generateId('TX'),
          dateTime: now,
          productId: prod.id,
          productName: prod.name,
          type: 'ORDER_CANCEL_RESTORE',
          qtyChange: item.qty,
          stockAfter: nextStock,
          refId: orderId,
          actor: 'Administrator',
          note: String(reason || '').trim() || 'Order cancelled by Admin',
        });
      });

      const committed = saveDb({
        ...db,
        products: db.products.map((p) => productMap.get(p.id) || p),
        orders: db.orders.map((o) =>
          o.orderId === orderId
            ? { ...o, status: 'CANCELLED', notes: String(reason || '').trim() || o.notes, editedAt: now }
            : o
        ),
        stockTransactions: [...txRows, ...db.stockTransactions],
      });

      return { success: true, db: committed };
    });

    res.json(outcome);
  });

  app.post('/api/products', async (req, res) => {
    const payload = req.body as Omit<Product, 'id'> & { id?: string };
    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const cleanName = String(payload.name || '').trim();
      if (!cleanName) return { success: false, message: 'Product name is required.', db };
      const stock = round2(payload.stock);
      if (stock < 0) return { success: false, message: 'Stock cannot be negative.', db };
      const price = Math.max(0, round2(payload.price));
      const now = formatTimestamp();

      if (payload.id) {
        const existing = db.products.find((p) => p.id === payload.id);
        if (!existing) return { success: false, message: 'Product not found.', db };
        const delta = round2(stock - existing.stock);
        const updatedProduct: Product = {
          id: existing.id,
          category: (payload.category || 'GENERAL').trim().toUpperCase(),
          name: cleanName,
          unit: (payload.unit || 'PCS').trim().toUpperCase(),
          price,
          stock,
          status: payload.status || 'Active',
        };
        const nextTxs = [...db.stockTransactions];
        if (delta !== 0) {
          nextTxs.unshift({
            txId: generateId('TX'),
            dateTime: now,
            productId: existing.id,
            productName: cleanName,
            type: 'ADMIN_EDIT',
            qtyChange: delta,
            stockAfter: stock,
            refId: 'ADMIN_EDIT',
            actor: 'Administrator',
            note: 'Product edit stock update',
          });
        }
        const committed = saveDb({
          ...db,
          products: db.products.map((p) => (p.id === existing.id ? updatedProduct : p)),
          stockTransactions: nextTxs,
        });
        return { success: true, db: committed };
      }

      const maxId = db.products.reduce((max, p) => Math.max(max, Number(p.id) || 1000), 1000);
      const newId = String(maxId + 1);
      const newProduct: Product = {
        id: newId,
        category: (payload.category || 'GENERAL').trim().toUpperCase(),
        name: cleanName,
        unit: (payload.unit || 'PCS').trim().toUpperCase(),
        price,
        stock,
        status: payload.status || 'Active',
      };
      const nextTxs = [...db.stockTransactions];
      if (stock > 0) {
        nextTxs.unshift({
          txId: generateId('TX'),
          dateTime: now,
          productId: newId,
          productName: cleanName,
          type: 'INITIAL_STOCK',
          qtyChange: stock,
          stockAfter: stock,
          refId: 'NEW_PRODUCT',
          actor: 'Administrator',
          note: 'Initial stock on product creation',
        });
      }
      const committed = saveDb({
        ...db,
        products: [...db.products, newProduct],
        stockTransactions: nextTxs,
      });
      return { success: true, db: committed };
    });

    res.json(outcome);
  });

  app.post('/api/products/:productId/adjust', async (req, res) => {
    const { productId } = req.params;
    const { deltaQty, note } = req.body as { deltaQty: number; note: string };

    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const target = db.products.find((p) => p.id === productId);
      if (!target) return { success: false, message: 'Product not found.', db };
      const delta = round2(deltaQty);
      if (delta === 0) return { success: false, message: 'Adjustment quantity cannot be zero.', db };
      const nextStock = round2(target.stock + delta);
      if (nextStock < 0) {
        return {
          success: false,
          message: `Insufficient stock. Current available stock is ${target.stock}.`,
          db,
        };
      }
      const tx: StockTransaction = {
        txId: generateId('TX'),
        dateTime: formatTimestamp(),
        productId: target.id,
        productName: target.name,
        type: delta > 0 ? 'RESTOCK' : 'ADJUSTMENT',
        qtyChange: delta,
        stockAfter: nextStock,
        refId: 'ADMIN_ADJ',
        actor: 'Administrator',
        note: String(note || '').trim() || (delta > 0 ? 'Stock replenishment' : 'Manual stock reduction'),
      };
      const committed = saveDb({
        ...db,
        products: db.products.map((p) => (p.id === productId ? { ...p, stock: nextStock } : p)),
        stockTransactions: [tx, ...db.stockTransactions],
      });
      return { success: true, db: committed };
    });

    res.json(outcome);
  });

  app.delete('/api/products/:productId', async (req, res) => {
    const { productId } = req.params;
    const db = await withLock(() => {
      const current = ensureDbFile();
      return saveDb({
        ...current,
        products: current.products.filter((p) => p.id !== productId),
      });
    });
    res.json({ success: true, db });
  });

  app.post('/api/products/import', async (req, res) => {
    const { rows, mode } = req.body as {
      rows: {
        id?: string;
        category: string;
        name: string;
        unit: string;
        price: number;
        stock: number;
        status: 'Active' | 'Inactive';
      }[];
      mode: 'merge' | 'replace';
    };

    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const now = formatTimestamp();
      const nextTxs: StockTransaction[] = [];

      if (mode === 'replace') {
        let seq = 1001;
        const replaced: Product[] = rows.map((r) => {
          const id = r.id && !Number.isNaN(Number(r.id)) ? r.id : String(seq++);
          if (r.stock > 0) {
            nextTxs.push({
              txId: generateId('TX'),
              dateTime: now,
              productId: id,
              productName: r.name,
              type: 'INITIAL_STOCK',
              qtyChange: r.stock,
              stockAfter: r.stock,
              refId: 'XLSX_IMPORT',
              actor: 'Administrator',
              note: 'Catalog replaced via Excel import',
            });
          }
          return {
            id,
            category: r.category,
            name: r.name,
            unit: r.unit,
            price: r.price,
            stock: r.stock,
            status: r.status,
          };
        });

        const committed = saveDb({
          ...db,
          products: replaced,
          stockTransactions: [...nextTxs, ...db.stockTransactions],
        });
        return { importedCount: replaced.length, db: committed };
      }

      const list = db.products.map((p) => ({ ...p }));
      let maxId = list.reduce((m, p) => Math.max(m, Number(p.id) || 1000), 1000);

      rows.forEach((r) => {
        const existingIdx = list.findIndex(
          (p) => (r.id && p.id === r.id) || p.name.toLowerCase() === r.name.toLowerCase()
        );
        if (existingIdx !== -1) {
          const prev = list[existingIdx];
          const delta = round2(r.stock - prev.stock);
          list[existingIdx] = {
            ...prev,
            category: r.category,
            name: r.name,
            unit: r.unit,
            price: r.price,
            stock: r.stock,
            status: r.status,
          };
          if (delta !== 0) {
            nextTxs.push({
              txId: generateId('TX'),
              dateTime: now,
              productId: prev.id,
              productName: r.name,
              type: 'ADMIN_EDIT',
              qtyChange: delta,
              stockAfter: r.stock,
              refId: 'XLSX_MERGE',
              actor: 'Administrator',
              note: 'Updated via Excel import',
            });
          }
        } else {
          maxId += 1;
          const newId = r.id || String(maxId);
          list.push({
            id: newId,
            category: r.category,
            name: r.name,
            unit: r.unit,
            price: r.price,
            stock: r.stock,
            status: r.status,
          });
          if (r.stock > 0) {
            nextTxs.push({
              txId: generateId('TX'),
              dateTime: now,
              productId: newId,
              productName: r.name,
              type: 'INITIAL_STOCK',
              qtyChange: r.stock,
              stockAfter: r.stock,
              refId: 'XLSX_IMPORT',
              actor: 'Administrator',
              note: 'Added via Excel import',
            });
          }
        }
      });

      const committed = saveDb({
        ...db,
        products: list,
        stockTransactions: [...nextTxs, ...db.stockTransactions],
      });
      return { importedCount: rows.length, db: committed };
    });

    res.json(outcome);
  });

  app.post('/api/salespersons', async (req, res) => {
    const payload = req.body as Omit<Salesperson, 'id'> & { id?: string };
    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const name = String(payload.name || '').trim();
      const pin = String(payload.pin || '').trim();
      if (!name || !pin) {
        return { success: false, message: 'Salesperson name and PIN are required.', db };
      }

      if (payload.id) {
        const committed = saveDb({
          ...db,
          salespersons: db.salespersons.map((s) =>
            s.id === payload.id
              ? { ...s, name, pin, status: payload.status || 'Active' }
              : s
          ),
        });
        return { success: true, db: committed };
      }

      const maxNum = db.salespersons.reduce((max, s) => {
        const num = Number(s.id.replace(/\D/g, '')) || 0;
        return Math.max(max, num);
      }, 0);
      const newId = `SP-${String(maxNum + 1).padStart(2, '0')}`;
      const committed = saveDb({
        ...db,
        salespersons: [
          ...db.salespersons,
          { id: newId, name, pin, status: payload.status || 'Active' },
        ],
      });
      return { success: true, db: committed };
    });

    res.json(outcome);
  });

  app.delete('/api/salespersons/:id', async (req, res) => {
    const { id } = req.params;
    const db = await withLock(() => {
      const current = ensureDbFile();
      return saveDb({
        ...current,
        salespersons: current.salespersons.filter((s) => s.id !== id),
      });
    });
    res.json({ success: true, db });
  });

  app.post('/api/shops', async (req, res) => {
    const { actorName, id, name, area, phone } = req.body as {
      actorName: string;
      id?: string;
      name: string;
      area?: string;
      phone?: string;
    };

    const outcome = await withLock(() => {
      const db = ensureDbFile();
      const cleanName = String(name || '').trim();
      if (!cleanName) return { success: false, message: 'Shop name is required.', db };

      const duplicate = db.shops.find(
        (s) => s.name.toLowerCase() === cleanName.toLowerCase() && s.id !== id
      );
      if (duplicate) {
        return {
          success: false,
          message: `"${duplicate.name}" is already saved.`,
          shop: duplicate,
          db,
        };
      }

      if (id) {
        let updatedShop: Shop | undefined;
        const committed = saveDb({
          ...db,
          shops: db.shops.map((s) => {
            if (s.id !== id) return s;
            updatedShop = {
              ...s,
              name: cleanName,
              area: String(area || '').trim(),
              phone: String(phone || '').trim(),
            };
            return updatedShop;
          }),
        });
        return { success: true, shop: updatedShop, db: committed };
      }

      const maxNum = db.shops.reduce((max, s) => {
        const num = Number(s.id.replace(/\D/g, '')) || 0;
        return Math.max(max, num);
      }, 0);
      const newShop: Shop = {
        id: `SHP-${String(maxNum + 1).padStart(2, '0')}`,
        name: cleanName,
        area: String(area || '').trim(),
        phone: String(phone || '').trim(),
        addedBy: String(actorName || 'Salesperson'),
        createdAt: formatTimestamp(),
      };

      const committed = saveDb({
        ...db,
        shops: [newShop, ...db.shops],
      });
      return { success: true, shop: newShop, db: committed };
    });

    res.json(outcome);
  });

  app.delete('/api/shops/:id', async (req, res) => {
    const { id } = req.params;
    const db = await withLock(() => {
      const current = ensureDbFile();
      return saveDb({
        ...current,
        shops: current.shops.filter((s) => s.id !== id),
      });
    });
    res.json({ success: true, db });
  });

  app.post('/api/settings', async (req, res) => {
    const patch = req.body as Partial<AppSettings>;
    const db = await withLock(() => {
      const current = ensureDbFile();
      return saveDb({
        ...current,
        settings: { ...current.settings, ...patch },
      });
    });
    res.json({ success: true, db });
  });

  app.post('/api/reset', async (_req, res) => {
    const db = await withLock(() => saveDb(createInitialDatabase()));
    res.json({ success: true, db });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Distribution Stock Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
