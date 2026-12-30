/**
 * ALMAS — Distribution Stock & Sales Order Management (Google Apps Script Backend)
 * Optimized v2: Split CacheService, role-scoped sync, targeted cell updates,
 * single-trip delta polling, and optional old-order archiving.
 *
 * Paste into Extensions -> Apps Script -> Code.gs inside your Google Sheet.
 */

const SHEETS = {
  PRODUCTS: 'Products',
  SALESPERSONS: 'Salespersons',
  SHOPS: 'Shops',
  ORDERS: 'Orders',
  ORDER_ITEMS: 'Order Items',
  TRANSACTIONS: 'Stock Transactions',
  SETTINGS: 'Settings',
  ORDERS_ARCHIVE: 'Orders Archive',
  ORDER_ITEMS_ARCHIVE: 'Order Items Archive',
};

const REV_PROP_KEY = 'ALMAS_DB_REVISION';
const SCHEMA_READY_KEY = 'ALMAS_SCHEMA_READY_V2';
const CAT_META_KEY = 'ALMAS_CAT_META_V2';
const CAT_CHUNK_PREFIX = 'ALMAS_CAT_C_V2_';
const ORD_META_KEY = 'ALMAS_ORD_META_V2';
const ORD_CHUNK_PREFIX = 'ALMAS_ORD_C_V2_';
const TX_META_KEY = 'ALMAS_TX_META_V2';
const TX_CHUNK_PREFIX = 'ALMAS_TX_C_V2_';

const CACHE_CHUNK_SIZE = 90000;
const CACHE_TTL_SEC = 300;
const MAX_CACHE_CHUNKS = 8;

const MAX_RECENT_ORDERS_ADMIN = 250;
const MAX_RECENT_ORDERS_SP = 80;
const MAX_RECENT_TX_ADMIN = 250;

function doGet(e) {
  ensureAllSheets_(false);
  var serviceUrl = '';
  try {
    serviceUrl = ScriptApp.getService().getUrl() || '';
  } catch (err) {}
  const template = HtmlService.createTemplateFromFile('Index');
  template.initialRole = (e && e.parameter && e.parameter.role) || '';
  template.initialSp = (e && e.parameter && e.parameter.sp) || '';
  template.serviceUrl = serviceUrl;
  return template
    .evaluate()
    .setTitle('ALMAS — Order Portal')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function round2_(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function fmtDateCell_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val !== undefined && val !== null ? val : '').trim();
}

function unionKeys_(a, b) {
  var map = {};
  var k;
  if (a) {
    for (k in a) {
      if (Object.prototype.hasOwnProperty.call(a, k)) map[k] = true;
    }
  }
  if (b) {
    for (k in b) {
      if (Object.prototype.hasOwnProperty.call(b, k)) map[k] = true;
    }
  }
  return Object.keys(map);
}

function nowStr_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function genId_(prefix) {
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMddHHmmss');
  const rand = Math.floor(100 + Math.random() * 900);
  return prefix + '-' + stamp + '-' + rand;
}

function getRevision() {
  const props = PropertiesService.getScriptProperties();
  var rev = Number(props.getProperty(REV_PROP_KEY));
  if (!rev || isNaN(rev)) {
    rev = 1;
    props.setProperty(REV_PROP_KEY, String(rev));
  }
  return rev;
}

function bumpRevision_() {
  const props = PropertiesService.getScriptProperties();
  var cur = Number(props.getProperty(REV_PROP_KEY));
  if (!cur || isNaN(cur)) cur = 1;
  const next = cur + 1;
  props.setProperty(REV_PROP_KEY, String(next));
  return next;
}

function clearChunkedCache_(metaKey, chunkPrefix) {
  try {
    const cache = CacheService.getScriptCache();
    const metaRaw = cache.get(metaKey);
    const keys = [metaKey];
    var count = 6;
    if (metaRaw) {
      try {
        const meta = JSON.parse(metaRaw);
        if (meta && meta.chunks) count = meta.chunks;
      } catch (e) {}
    }
    for (var i = 0; i < count; i++) {
      keys.push(chunkPrefix + i);
    }
    cache.removeAll(keys);
  } catch (e) {}
}

function writeChunkedCache_(metaKey, chunkPrefix, obj, rev) {
  try {
    const cache = CacheService.getScriptCache();
    const json = JSON.stringify(obj);
    const totalChunks = Math.ceil(json.length / CACHE_CHUNK_SIZE);
    if (totalChunks > MAX_CACHE_CHUNKS) return;
    const batch = {};
    batch[metaKey] = JSON.stringify({ chunks: totalChunks, rev: rev });
    for (var i = 0; i < totalChunks; i++) {
      batch[chunkPrefix + i] = json.substr(i * CACHE_CHUNK_SIZE, CACHE_CHUNK_SIZE);
    }
    cache.putAll(batch, CACHE_TTL_SEC);
  } catch (e) {}
}

function readChunkedCache_(metaKey, chunkPrefix, expectedRev) {
  try {
    const cache = CacheService.getScriptCache();
    const metaRaw = cache.get(metaKey);
    if (!metaRaw) return null;
    const meta = JSON.parse(metaRaw);
    if (expectedRev && meta.rev !== expectedRev) return null;
    const keys = [];
    for (var i = 0; i < meta.chunks; i++) {
      keys.push(chunkPrefix + i);
    }
    const parts = cache.getAll(keys);
    var json = '';
    for (var j = 0; j < meta.chunks; j++) {
      var chunk = parts[chunkPrefix + j];
      if (!chunk) return null;
      json += chunk;
    }
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function invalidateCache_(scopes) {
  const s = scopes || { cat: true, ord: true, tx: true };
  if (s.cat) clearChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX);
  if (s.ord) clearChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX);
  if (s.tx) clearChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX);
  return bumpRevision_();
}

function getSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (headers && headers.length) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function ensureAllSheets_(force) {
  const props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty(SCHEMA_READY_KEY) === '1') {
    return;
  }
  getSheet_(SHEETS.PRODUCTS, ['Product ID', 'Category', 'Product Name', 'Unit', 'Unit Price', 'Stock', 'Status']);
  const spSh = getSheet_(SHEETS.SALESPERSONS, ['Salesperson ID', 'Name', 'PIN', 'Status']);
  if (spSh.getLastRow() <= 1) {
    spSh.getRange(2, 1, 3, 4).setValues([
      ['SP-01', 'Salesperson A', '1111', 'Active'],
      ['SP-02', 'Salesperson B', '2222', 'Active'],
      ['SP-03', 'Salesperson C', '3333', 'Active'],
    ]);
  }
  getSheet_(SHEETS.SHOPS, ['Shop ID', 'Shop Name', 'Area', 'Phone', 'Added By', 'Created At']);
  getSheet_(SHEETS.ORDERS, ['Order ID', 'Date & Time', 'Salesperson ID', 'Salesperson Name', 'Shop Name', 'Grand Total', 'Status', 'Notes']);
  getSheet_(SHEETS.ORDER_ITEMS, ['Order ID', 'Product ID', 'Product Name', 'Unit', 'Quantity', 'Unit Price', 'Item Total']);
  getSheet_(SHEETS.TRANSACTIONS, ['Tx ID', 'Date & Time', 'Product ID', 'Product Name', 'Type', 'Qty Change', 'Stock After', 'Reference ID', 'Actor', 'Note']);
  const setSh = getSheet_(SHEETS.SETTINGS, ['Key', 'Value']);
  if (setSh.getLastRow() <= 1) {
    setSh.getRange(2, 1, 4, 2).setValues([
      ['COMPANY_NAME', 'ALMAS'],
      ['CURRENCY', 'AED'],
      ['ADMIN_PIN', 'admin123'],
      ['LOW_STOCK_THRESHOLD', 15],
    ]);
  }
  props.setProperty(SCHEMA_READY_KEY, '1');
}

function readTable_(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return [];
  return sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
}

function writeProductStockCells_(prodSheet, prodData, changedRowIndices) {
  if (!changedRowIndices || !changedRowIndices.length) return;
  var minIdx = changedRowIndices[0];
  var maxIdx = changedRowIndices[0];
  for (var i = 1; i < changedRowIndices.length; i++) {
    if (changedRowIndices[i] < minIdx) minIdx = changedRowIndices[i];
    if (changedRowIndices[i] > maxIdx) maxIdx = changedRowIndices[i];
  }
  var span = maxIdx - minIdx + 1;
  // Batch contiguous column-6 slice if span is reasonably compact; else individual cells
  if (span <= Math.max(20, changedRowIndices.length * 4)) {
    var colVals = [];
    for (var r = minIdx; r <= maxIdx; r++) {
      colVals.push([prodData[r][5]]);
    }
    prodSheet.getRange(minIdx + 1, 6, span, 1).setValues(colVals);
  } else {
    changedRowIndices.forEach(function (rIdx) {
      prodSheet.getRange(rIdx + 1, 6).setValue(prodData[rIdx][5]);
    });
  }
}

function loadCatalog_(rev, forceFresh) {
  if (!forceFresh) {
    const cached = readChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX, rev);
    if (cached) return cached;
  }

  const productRows = readTable_(SHEETS.PRODUCTS);
  const products = productRows
    .filter(function (r) {
      return String(r[2] || '').trim() !== '';
    })
    .map(function (r) {
      return {
        id: String(r[0]).trim(),
        category: String(r[1] || 'GENERAL').trim(),
        name: String(r[2]).trim(),
        unit: String(r[3] || 'PCS').trim(),
        price: round2_(r[4]),
        stock: round2_(r[5]),
        status: String(r[6] || 'Active').trim() === 'Inactive' ? 'Inactive' : 'Active',
      };
    });

  const spRows = readTable_(SHEETS.SALESPERSONS);
  const salespersons = spRows
    .filter(function (r) {
      return String(r[0] || '').trim() !== '';
    })
    .map(function (r) {
      return {
        id: String(r[0]).trim(),
        name: String(r[1] || '').trim(),
        pin: String(r[2] || '').trim(),
        status: String(r[3] || 'Active').trim() === 'Inactive' ? 'Inactive' : 'Active',
      };
    });

  const shopRows = readTable_(SHEETS.SHOPS);
  const shops = shopRows
    .filter(function (r) {
      return String(r[1] || '').trim() !== '';
    })
    .map(function (r) {
      return {
        id: String(r[0]).trim(),
        name: String(r[1]).trim(),
        area: String(r[2] || '').trim(),
        phone: String(r[3] || '').trim(),
        addedBy: String(r[4] || '').trim(),
        createdAt: fmtDateCell_(r[5]),
      };
    });

  const setRows = readTable_(SHEETS.SETTINGS);
  const map = {
    COMPANY_NAME: 'ALMAS',
    CURRENCY: 'AED',
    ADMIN_PIN: 'admin123',
    LOW_STOCK_THRESHOLD: '15',
  };
  setRows.forEach(function (r) {
    if (r[0]) map[String(r[0]).trim()] = String(r[1] !== undefined ? r[1] : '').trim();
  });
  const settings = {
    companyName: map.COMPANY_NAME || 'ALMAS',
    currency: map.CURRENCY || 'AED',
    adminPin: map.ADMIN_PIN || 'admin123',
    lowStockThreshold: Number(map.LOW_STOCK_THRESHOLD) || 15,
  };

  const catObj = {
    products: products,
    salespersons: salespersons,
    shops: shops,
    settings: settings,
    revision: rev,
  };
  writeChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX, catObj, rev);
  return catObj;
}

function loadRecentOrders_(rev, forceFresh, limit) {
  const maxKeep = limit || MAX_RECENT_ORDERS_ADMIN;
  if (!forceFresh && maxKeep <= MAX_RECENT_ORDERS_ADMIN) {
    const cached = readChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX, rev);
    if (cached && Array.isArray(cached.orders)) {
      return {
        orders: cached.orders.slice(0, maxKeep),
        totalOrderCount: cached.totalOrderCount || cached.orders.length,
      };
    }
  }

  const orderRows = readTable_(SHEETS.ORDERS);
  const validOrders = [];
  for (var i = orderRows.length - 1; i >= 0; i--) {
    var r = orderRows[i];
    var oid = String(r[0] || '').trim();
    if (!oid) continue;
    validOrders.push(r);
    if (validOrders.length >= maxKeep) break;
  }

  var totalOrderCount = 0;
  for (var t = 0; t < orderRows.length; t++) {
    if (String(orderRows[t][0] || '').trim()) totalOrderCount++;
  }

  const wantedIds = {};
  validOrders.forEach(function (r) {
    wantedIds[String(r[0]).trim()] = true;
  });

  const itemRows = readTable_(SHEETS.ORDER_ITEMS);
  const itemsByOrder = {};
  for (var j = 0; j < itemRows.length; j++) {
    var ir = itemRows[j];
    var itemOid = String(ir[0] || '').trim();
    if (!itemOid || !wantedIds[itemOid]) continue;
    if (!itemsByOrder[itemOid]) itemsByOrder[itemOid] = [];
    itemsByOrder[itemOid].push({
      productId: String(ir[1] || '').trim(),
      name: String(ir[2] || '').trim(),
      unit: String(ir[3] || 'PCS').trim(),
      qty: round2_(ir[4]),
      price: round2_(ir[5]),
      itemTotal: round2_(ir[6]),
    });
  }

  const orders = validOrders.map(function (r) {
    const oid = String(r[0]).trim();
    return {
      orderId: oid,
      dateTime: fmtDateCell_(r[1]),
      salespersonId: String(r[2] || '').trim(),
      salespersonName: String(r[3] || '').trim(),
      shopName: String(r[4] || '').trim(),
      grandTotal: round2_(r[5]),
      status: String(r[6] || 'CONFIRMED').trim() === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED',
      notes: String(r[7] || '').trim(),
      items: itemsByOrder[oid] || [],
    };
  });

  if (maxKeep === MAX_RECENT_ORDERS_ADMIN) {
    writeChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX, { orders: orders, totalOrderCount: totalOrderCount }, rev);
  }
  return { orders: orders, totalOrderCount: totalOrderCount };
}

function loadRecentTransactions_(rev, forceFresh, limit) {
  const maxKeep = limit || MAX_RECENT_TX_ADMIN;
  if (!forceFresh && maxKeep <= MAX_RECENT_TX_ADMIN) {
    const cached = readChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX, rev);
    if (cached && Array.isArray(cached.tx)) {
      return {
        stockTransactions: cached.tx.slice(0, maxKeep),
        totalTxCount: cached.totalTxCount || cached.tx.length,
      };
    }
  }

  const txRows = readTable_(SHEETS.TRANSACTIONS);
  const stockTransactions = [];
  var totalTxCount = 0;
  for (var i = txRows.length - 1; i >= 0; i--) {
    var r = txRows[i];
    if (!String(r[0] || '').trim()) continue;
    totalTxCount++;
    if (stockTransactions.length < maxKeep) {
      stockTransactions.push({
        txId: String(r[0]).trim(),
        dateTime: fmtDateCell_(r[1]),
        productId: String(r[2] || '').trim(),
        productName: String(r[3] || '').trim(),
        type: String(r[4] || '').trim(),
        qtyChange: round2_(r[5]),
        stockAfter: round2_(r[6]),
        refId: String(r[7] || '').trim(),
        actor: String(r[8] || '').trim(),
        note: String(r[9] || '').trim(),
      });
    }
  }

  if (maxKeep === MAX_RECENT_TX_ADMIN) {
    writeChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX, { tx: stockTransactions, totalTxCount: totalTxCount }, rev);
  }
  return { stockTransactions: stockTransactions, totalTxCount: totalTxCount };
}

function sanitizeForPublic_(cat) {
  return {
    products: [],
    salespersons: cat.salespersons.map(function (s) {
      return { id: s.id, name: s.name, pin: '', status: s.status };
    }),
    shops: [],
    orders: [],
    stockTransactions: [],
    settings: {
      companyName: cat.settings.companyName,
      currency: cat.settings.currency,
      adminPin: '',
      lowStockThreshold: cat.settings.lowStockThreshold,
    },
    revision: cat.revision,
    scope: 'public',
  };
}

function sanitizeForSalesperson_(cat, spId, orders) {
  return {
    products: cat.products,
    salespersons: cat.salespersons.map(function (s) {
      return { id: s.id, name: s.name, pin: '', status: s.status };
    }),
    shops: cat.shops,
    orders: (orders || []).filter(function (o) {
      return o.salespersonId === spId;
    }).slice(0, MAX_RECENT_ORDERS_SP),
    stockTransactions: [],
    settings: {
      companyName: cat.settings.companyName,
      currency: cat.settings.currency,
      adminPin: '',
      lowStockThreshold: cat.settings.lowStockThreshold,
    },
    revision: cat.revision,
    scope: 'salesperson',
  };
}

/**
 * Role-scoped lightweight bootstrap payload.
 * Salespersons do NOT receive stockTransactions, admin PINs, other reps' PINs, or other reps' orders.
 */
function getBootstrap(role, userId, forceFresh) {
  const rev = getRevision();
  const cat = loadCatalog_(rev, Boolean(forceFresh));

  if (!role || role === 'public') {
    return sanitizeForPublic_(cat);
  }

  if (role === 'salesperson') {
    const ordData = loadRecentOrders_(rev, Boolean(forceFresh), MAX_RECENT_ORDERS_ADMIN);
    return sanitizeForSalesperson_(cat, String(userId || ''), ordData.orders);
  }

  const ordData = loadRecentOrders_(rev, Boolean(forceFresh), MAX_RECENT_ORDERS_ADMIN);
  const txData = loadRecentTransactions_(rev, Boolean(forceFresh), MAX_RECENT_TX_ADMIN);
  return {
    products: cat.products,
    salespersons: cat.salespersons,
    shops: cat.shops,
    orders: ordData.orders,
    totalOrderCount: ordData.totalOrderCount,
    stockTransactions: txData.stockTransactions,
    totalTxCount: txData.totalTxCount,
    settings: cat.settings,
    revision: rev,
    scope: 'admin',
  };
}

/**
 * Single-round-trip sync: returns { upToDate: true, revision } if client already has latest revision.
 */
function syncIfChanged(clientRev, role, userId) {
  const rev = getRevision();
  if (Number(clientRev) === rev) {
    return { upToDate: true, revision: rev };
  }
  return {
    upToDate: false,
    revision: rev,
    db: getBootstrap(role, userId, false),
  };
}

/**
 * On-demand full history for Admin Excel export (no silent truncation).
 */
function getAllOrdersForExport() {
  const rev = getRevision();
  const ordData = loadRecentOrders_(rev, true, 100000);
  return ordData.orders;
}

/**
 * On-demand full ledger for Admin Stock Ledger view.
 */
function getFullLedger() {
  const rev = getRevision();
  return loadRecentTransactions_(rev, true, 100000);
}

/**
 * Backwards-compatible wrapper.
 */
function getDatabase(forceFresh) {
  return getBootstrap('admin', 'ADMIN', Boolean(forceFresh));
}

function authenticate(role, identifier, pin) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) {
    return { success: false, message: 'Please enter your PIN.' };
  }
  const cleanId = String(identifier || '').trim();
  if (role !== 'admin' && !cleanId) {
    return { success: false, message: 'Please select a salesperson.' };
  }

  const rev = getRevision();
  // Read cached catalog first (fast!); only hit sheet fresh on cache miss
  const cat = loadCatalog_(rev, false);

  if (role === 'admin') {
    if (cleanPin !== cat.settings.adminPin) {
      // Retry fresh once in case PIN was just edited directly in the Google Sheet
      const freshCat = loadCatalog_(rev, true);
      if (cleanPin !== freshCat.settings.adminPin) {
        return { success: false, message: 'Invalid Admin PIN.' };
      }
      return {
        success: true,
        user: { role: 'admin', id: 'ADMIN', name: 'Administrator' },
        db: getBootstrap('admin', 'ADMIN', false),
      };
    }
    return {
      success: true,
      user: { role: 'admin', id: 'ADMIN', name: 'Administrator' },
      db: getBootstrap('admin', 'ADMIN', false),
    };
  }

  var sp = cat.salespersons.find(function (s) {
    return s.id === cleanId && s.pin === cleanPin && s.status === 'Active';
  });
  if (!sp) {
    const freshCat = loadCatalog_(rev, true);
    sp = freshCat.salespersons.find(function (s) {
      return s.id === cleanId && s.pin === cleanPin && s.status === 'Active';
    });
    if (!sp) {
      return { success: false, message: 'Invalid PIN or disabled salesperson access.' };
    }
  }
  return {
    success: true,
    user: { role: 'salesperson', id: sp.id, name: sp.name },
    db: getBootstrap('salesperson', sp.id, false),
  };
}

function submitOrder(user, shopName, cartItems, notes, opts) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return {
      success: false,
      message: 'Server is busy confirming another order. Please tap Confirm again in a second.',
    };
  }
  const fastMode = Boolean(opts && opts.fast);
  try {
    const cleanShop = String(shopName || '').trim();
    if (!cleanShop) {
      return {
        success: false,
        message: 'Shop name is required.',
        db: fastMode ? null : getBootstrap(user && user.role, user && user.id, false),
      };
    }

    const items = (cartItems || []).filter(function (i) {
      return round2_(i.qty) > 0;
    });
    if (!items.length) {
      return {
        success: false,
        message: 'Add at least one product.',
        db: fastMode ? null : getBootstrap(user && user.role, user && user.id, false),
      };
    }

    // Fast salesperson active check via cached catalog (falls back to sheet if cache empty)
    const curRev = getRevision();
    const cachedCat = readChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX, curRev);
    var spName = (user && user.name) || 'Salesperson';
    if (user && user.role === 'salesperson') {
      const spList = cachedCat
        ? cachedCat.salespersons
        : readTable_(SHEETS.SALESPERSONS).map(function (r) {
            return {
              id: String(r[0]).trim(),
              name: String(r[1] || '').trim(),
              status: String(r[3] || 'Active').trim(),
            };
          });
      const spObj = spList.find(function (s) {
        return s.id === user.id && s.status === 'Active';
      });
      if (!spObj) {
        return { success: false, message: 'Salesperson access is disabled.' };
      }
      spName = spObj.name;
    }

    // ALWAYS read fresh Products stock inside the lock for atomic integrity
    const prodSheet = getSheet_(SHEETS.PRODUCTS);
    const lastProdRow = prodSheet.getLastRow();
    const prodData = lastProdRow > 0 ? prodSheet.getRange(1, 1, lastProdRow, 7).getValues() : [];
    const rowByPid = {};
    for (var i = 1; i < prodData.length; i++) {
      rowByPid[String(prodData[i][0]).trim()] = i;
    }

    const issues = [];
    const verified = [];
    var grandTotal = 0;

    items.forEach(function (reqItem) {
      const pid = String(reqItem.productId).trim();
      const qty = round2_(reqItem.qty);
      const rIdx = rowByPid[pid];
      if (rIdx === undefined) {
        issues.push('Product ' + pid + ' not found.');
        return;
      }
      const row = prodData[rIdx];
      const name = String(row[2]).trim();
      const unit = String(row[3] || 'PCS').trim();
      const defaultPrice = round2_(row[4]);
      const hasCustomPrice =
        reqItem.price !== undefined &&
        reqItem.price !== null &&
        reqItem.price !== '' &&
        isFinite(Number(reqItem.price)) &&
        Number(reqItem.price) >= 0;
      const price = hasCustomPrice ? round2_(reqItem.price) : defaultPrice;
      const stock = round2_(row[5]);
      const status = String(row[6] || 'Active').trim();

      if (status !== 'Active') {
        issues.push(name + ' is inactive.');
        return;
      }
      if (qty > stock) {
        issues.push(
          stock <= 0
            ? name + ' is OUT OF STOCK.'
            : 'Insufficient Stock for ' + name + ' – Only ' + stock + ' Available.'
        );
        return;
      }
      const itemTotal = round2_(qty * price);
      grandTotal = round2_(grandTotal + itemTotal);
      verified.push({
        rIdx: rIdx,
        productId: pid,
        name: name,
        unit: unit,
        qty: qty,
        price: price,
        itemTotal: itemTotal,
      });
    });

    if (issues.length) {
      // Return fresh stockPatch so client updates quantities immediately without full reload
      const stockPatch = {};
      for (var sIdx = 1; sIdx < prodData.length; sIdx++) {
        stockPatch[String(prodData[sIdx][0]).trim()] = round2_(prodData[sIdx][5]);
      }
      return {
        success: false,
        message: issues.join(' | '),
        stockPatch: stockPatch,
        db: fastMode ? null : getBootstrap(user && user.role, user && user.id, false),
      };
    }

    const now = nowStr_();
    const orderId = genId_('ORD');
    const orderItemsToAppend = [];
    const txToAppend = [];
    const changedRows = [];
    const stockPatch = {};

    verified.forEach(function (v) {
      const nextStock = Math.max(0, round2_(round2_(prodData[v.rIdx][5]) - v.qty));
      prodData[v.rIdx][5] = nextStock;
      changedRows.push(v.rIdx);
      stockPatch[v.productId] = nextStock;
      orderItemsToAppend.push([orderId, v.productId, v.name, v.unit, v.qty, v.price, v.itemTotal]);
      txToAppend.push([
        genId_('TX'),
        now,
        v.productId,
        v.name,
        'ORDER_DEDUCT',
        -v.qty,
        nextStock,
        orderId,
        spName,
        'Shop: ' + cleanShop,
      ]);
    });

    // Write ONLY changed stock cells instead of rewriting the whole Products sheet
    writeProductStockCells_(prodSheet, prodData, changedRows);

    const ordersSheet = getSheet_(SHEETS.ORDERS);
    ordersSheet.appendRow([
      orderId,
      now,
      (user && user.id) || 'ADMIN',
      spName,
      cleanShop,
      grandTotal,
      'CONFIRMED',
      String(notes || '').trim(),
    ]);

    if (orderItemsToAppend.length) {
      const oiSheet = getSheet_(SHEETS.ORDER_ITEMS);
      oiSheet
        .getRange(oiSheet.getLastRow() + 1, 1, orderItemsToAppend.length, 7)
        .setValues(orderItemsToAppend);
    }

    if (txToAppend.length) {
      const txSheet = getSheet_(SHEETS.TRANSACTIONS);
      txSheet.getRange(txSheet.getLastRow() + 1, 1, txToAppend.length, 10).setValues(txToAppend);
    }

    const createdOrder = {
      orderId: orderId,
      dateTime: now,
      salespersonId: (user && user.id) || 'ADMIN',
      salespersonName: spName,
      shopName: cleanShop,
      grandTotal: grandTotal,
      status: 'CONFIRMED',
      notes: String(notes || '').trim(),
      items: verified.map(function (v) {
        return {
          productId: v.productId,
          name: v.name,
          unit: v.unit,
          qty: v.qty,
          price: v.price,
          itemTotal: v.itemTotal,
        };
      }),
    };

    // Incrementally update caches in memory instead of re-reading all 7 sheets!
    const nextRev = bumpRevision_();
    if (cachedCat) {
      cachedCat.products.forEach(function (p) {
        if (Object.prototype.hasOwnProperty.call(stockPatch, p.id)) {
          p.stock = stockPatch[p.id];
        }
      });
      cachedCat.revision = nextRev;
      writeChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX, cachedCat, nextRev);
    } else {
      clearChunkedCache_(CAT_META_KEY, CAT_CHUNK_PREFIX);
    }

    const cachedOrd = readChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX, curRev);
    if (cachedOrd && Array.isArray(cachedOrd.orders)) {
      cachedOrd.orders.unshift(createdOrder);
      if (cachedOrd.orders.length > MAX_RECENT_ORDERS_ADMIN) {
        cachedOrd.orders.length = MAX_RECENT_ORDERS_ADMIN;
      }
      cachedOrd.totalOrderCount = (cachedOrd.totalOrderCount || 0) + 1;
      writeChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX, cachedOrd, nextRev);
    } else {
      clearChunkedCache_(ORD_META_KEY, ORD_CHUNK_PREFIX);
    }

    const cachedTx = readChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX, curRev);
    if (cachedTx && Array.isArray(cachedTx.tx)) {
      txToAppend.forEach(function (tr) {
        cachedTx.tx.unshift({
          txId: tr[0],
          dateTime: tr[1],
          productId: tr[2],
          productName: tr[3],
          type: tr[4],
          qtyChange: tr[5],
          stockAfter: tr[6],
          refId: tr[7],
          actor: tr[8],
          note: tr[9],
        });
      });
      if (cachedTx.tx.length > MAX_RECENT_TX_ADMIN) cachedTx.tx.length = MAX_RECENT_TX_ADMIN;
      cachedTx.totalTxCount = (cachedTx.totalTxCount || 0) + txToAppend.length;
      writeChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX, cachedTx, nextRev);
    } else {
      clearChunkedCache_(TX_META_KEY, TX_CHUNK_PREFIX);
    }

    return {
      success: true,
      orderId: orderId,
      order: createdOrder,
      stockPatch: stockPatch,
      revision: nextRev,
      db: fastMode ? null : getBootstrap(user && user.role, user && user.id, false),
    };
  } finally {
    lock.releaseLock();
  }
}

function adminEditOrder(orderId, shopName, notes, editedItems) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(12000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const cleanShop = String(shopName || '').trim();
    if (!cleanShop) return { success: false, message: 'Shop name is required.' };

    const validItems = (editedItems || []).filter(function (i) {
      return round2_(i.qty) > 0;
    });
    if (!validItems.length) {
      return { success: false, message: 'Order must keep at least one item.' };
    }

    const ordSh = getSheet_(SHEETS.ORDERS);
    const ordData = ordSh.getDataRange().getValues();
    var ordRowIdx = -1;
    for (var i = 1; i < ordData.length; i++) {
      if (String(ordData[i][0]).trim() === String(orderId)) {
        if (String(ordData[i][6]).trim() === 'CANCELLED') {
          return { success: false, message: 'Cannot edit a cancelled order.' };
        }
        ordRowIdx = i;
        break;
      }
    }
    if (ordRowIdx === -1) return { success: false, message: 'Order not found.' };

    const oiSh = getSheet_(SHEETS.ORDER_ITEMS);
    const oiData = oiSh.getDataRange().getValues();
    const oldQtyByPid = {};
    const oldPriceByPid = {};
    const keptItemRows = [];
    for (var j = 1; j < oiData.length; j++) {
      if (String(oiData[j][0]).trim() === String(orderId)) {
        const pid = String(oiData[j][1]).trim();
        oldQtyByPid[pid] = round2_((oldQtyByPid[pid] || 0) + round2_(oiData[j][4]));
        oldPriceByPid[pid] = round2_(oiData[j][5]);
      } else {
        keptItemRows.push(oiData[j]);
      }
    }

    const newQtyByPid = {};
    const newPriceByPid = {};
    validItems.forEach(function (it) {
      const pid = String(it.productId).trim();
      newQtyByPid[pid] = round2_((newQtyByPid[pid] || 0) + round2_(it.qty));
      if (
        it.price !== undefined &&
        it.price !== null &&
        it.price !== '' &&
        isFinite(Number(it.price)) &&
        Number(it.price) >= 0
      ) {
        newPriceByPid[pid] = round2_(it.price);
      }
    });

    const prodSh = getSheet_(SHEETS.PRODUCTS);
    const prodData = prodSh.getDataRange().getValues();
    const prodRowByPid = {};
    for (var p = 1; p < prodData.length; p++) {
      prodRowByPid[String(prodData[p][0]).trim()] = p;
    }

    const allPids = unionKeys_(oldQtyByPid, newQtyByPid);
    const issues = [];
    allPids.forEach(function (pid) {
      const extraNeeded = round2_((newQtyByPid[pid] || 0) - (oldQtyByPid[pid] || 0));
      if (extraNeeded > 0) {
        const rIdx = prodRowByPid[pid];
        if (rIdx === undefined) {
          issues.push('Product ' + pid + ' not found.');
        } else if (extraNeeded > round2_(prodData[rIdx][5])) {
          issues.push(
            'Insufficient stock for ' + prodData[rIdx][2] + ': need ' + extraNeeded + ' more.'
          );
        }
      }
    });
    if (issues.length) return { success: false, message: issues.join(' | ') };

    const now = nowStr_();
    const txRows = [];
    const changedRows = [];
    allPids.forEach(function (pid) {
      const oldQty = oldQtyByPid[pid] || 0;
      const newQty = newQtyByPid[pid] || 0;
      const delta = round2_(oldQty - newQty);
      if (delta === 0) return;
      const rIdx = prodRowByPid[pid];
      if (rIdx === undefined) return;
      const nextStock = Math.max(0, round2_(round2_(prodData[rIdx][5]) + delta));
      prodData[rIdx][5] = nextStock;
      changedRows.push(rIdx);
      txRows.push([
        genId_('TX'),
        now,
        pid,
        String(prodData[rIdx][2]),
        'ORDER_EDIT',
        delta,
        nextStock,
        orderId,
        'Administrator',
        'Order edited (' + oldQty + ' -> ' + newQty + ')',
      ]);
    });
    writeProductStockCells_(prodSh, prodData, changedRows);

    if (txRows.length) {
      const txSh = getSheet_(SHEETS.TRANSACTIONS);
      txSh.getRange(txSh.getLastRow() + 1, 1, txRows.length, 10).setValues(txRows);
    }

    // Batch rewrite Order Items in ONE call instead of deleteRow RPC loop
    var grandTotal = 0;
    Object.keys(newQtyByPid).forEach(function (pid) {
      const qty = newQtyByPid[pid];
      const rIdx = prodRowByPid[pid];
      const name = rIdx !== undefined ? String(prodData[rIdx][2]) : pid;
      const unit = rIdx !== undefined ? String(prodData[rIdx][3] || 'PCS') : 'PCS';
      const price =
        newPriceByPid[pid] !== undefined
          ? newPriceByPid[pid]
          : oldPriceByPid[pid] !== undefined
            ? oldPriceByPid[pid]
            : rIdx !== undefined
              ? round2_(prodData[rIdx][4])
              : 0;
      const itemTotal = round2_(qty * price);
      grandTotal = round2_(grandTotal + itemTotal);
      keptItemRows.push([orderId, pid, name, unit, qty, price, itemTotal]);
    });

    const prevLastOiRow = oiSh.getLastRow();
    if (keptItemRows.length) {
      oiSh.getRange(2, 1, keptItemRows.length, 7).setValues(keptItemRows);
    }
    if (prevLastOiRow > keptItemRows.length + 1) {
      oiSh.getRange(keptItemRows.length + 2, 1, prevLastOiRow - keptItemRows.length - 1, 7).clearContent();
    }

    // Targeted single-row Orders update
    const updatedRow = ordData[ordRowIdx].slice();
    updatedRow[4] = cleanShop;
    updatedRow[5] = grandTotal;
    updatedRow[7] = String(notes || '').trim();
    ordSh.getRange(ordRowIdx + 1, 1, 1, 8).setValues([updatedRow]);

    invalidateCache_({ cat: changedRows.length > 0, ord: true, tx: txRows.length > 0 });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function adminCancelOrder(orderId, reason) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(12000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const ordSh = getSheet_(SHEETS.ORDERS);
    const ordData = ordSh.getDataRange().getValues();
    var targetRow = -1;
    for (var i = 1; i < ordData.length; i++) {
      if (String(ordData[i][0]).trim() === String(orderId)) {
        if (String(ordData[i][6]).trim() === 'CANCELLED') {
          return { success: false, message: 'Order already cancelled.' };
        }
        targetRow = i;
        break;
      }
    }
    if (targetRow === -1) return { success: false, message: 'Order not found.' };

    const oiData = readTable_(SHEETS.ORDER_ITEMS).filter(function (r) {
      return String(r[0]).trim() === String(orderId);
    });
    const prodSh = getSheet_(SHEETS.PRODUCTS);
    const prodData = prodSh.getDataRange().getValues();
    const prodRowByPid = {};
    for (var p = 1; p < prodData.length; p++) {
      prodRowByPid[String(prodData[p][0]).trim()] = p;
    }

    const txSh = getSheet_(SHEETS.TRANSACTIONS);
    const now = nowStr_();
    const txRows = [];
    const changedRows = [];

    oiData.forEach(function (item) {
      const pid = String(item[1]).trim();
      const qty = round2_(item[4]);
      const rIdx = prodRowByPid[pid];
      if (rIdx === undefined) return;
      const nextStock = round2_(round2_(prodData[rIdx][5]) + qty);
      prodData[rIdx][5] = nextStock;
      changedRows.push(rIdx);
      txRows.push([
        genId_('TX'),
        now,
        pid,
        String(prodData[rIdx][2]),
        'ORDER_CANCEL_RESTORE',
        qty,
        nextStock,
        orderId,
        'Administrator',
        String(reason || 'Cancelled by Admin'),
      ]);
    });

    writeProductStockCells_(prodSh, prodData, changedRows);
    if (txRows.length) {
      txSh.getRange(txSh.getLastRow() + 1, 1, txRows.length, 10).setValues(txRows);
    }

    const noteVal = reason ? String(reason) : ordData[targetRow][7];
    ordSh.getRange(targetRow + 1, 7, 1, 2).setValues([['CANCELLED', noteVal]]);

    invalidateCache_({ cat: changedRows.length > 0, ord: true, tx: txRows.length > 0 });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function saveShopRecord(actorName, payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const cleanName = String((payload && payload.name) || '').trim();
    if (!cleanName) return { success: false, message: 'Shop name is required.' };
    const sh = getSheet_(SHEETS.SHOPS, ['Shop ID', 'Shop Name', 'Area', 'Phone', 'Added By', 'Created At']);
    const data = sh.getDataRange().getValues();

    for (var i = 1; i < data.length; i++) {
      if (
        String(data[i][1]).trim().toLowerCase() === cleanName.toLowerCase() &&
        String(data[i][0]).trim() !== String((payload && payload.id) || '')
      ) {
        return {
          success: false,
          message: '"' + data[i][1] + '" is already saved.',
          shopName: String(data[i][1]).trim(),
        };
      }
    }

    if (payload && payload.id) {
      for (var j = 1; j < data.length; j++) {
        if (String(data[j][0]).trim() === String(payload.id)) {
          const areaVal = String(payload.area || '').trim();
          const phoneVal = String(payload.phone || '').trim();
          sh.getRange(j + 1, 2, 1, 3).setValues([[cleanName, areaVal, phoneVal]]);
          const nextRev = invalidateCache_({ cat: true, ord: false, tx: false });
          return {
            success: true,
            shopName: cleanName,
            revision: nextRev,
            shop: {
              id: String(payload.id),
              name: cleanName,
              area: areaVal,
              phone: phoneVal,
              addedBy: String(data[j][4] || ''),
              createdAt: fmtDateCell_(data[j][5]),
            },
          };
        }
      }
    }

    const newId = genId_('SHP');
    const areaVal = String((payload && payload.area) || '').trim();
    const phoneVal = String((payload && payload.phone) || '').trim();
    const addedBy = String(actorName || 'Salesperson');
    const createdAt = nowStr_();
    sh.appendRow([newId, cleanName, areaVal, phoneVal, addedBy, createdAt]);
    const nextRev = invalidateCache_({ cat: true, ord: false, tx: false });
    return {
      success: true,
      shopName: cleanName,
      revision: nextRev,
      shop: { id: newId, name: cleanName, area: areaVal, phone: phoneVal, addedBy: addedBy, createdAt: createdAt },
    };
  } finally {
    lock.releaseLock();
  }
}

function deleteShopRecord(shopId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const sh = getSheet_(SHEETS.SHOPS);
    const data = sh.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0]).trim() === String(shopId)) {
        sh.deleteRow(i + 1);
      }
    }
    const nextRev = invalidateCache_({ cat: true, ord: false, tx: false });
    return { success: true, shopId: String(shopId), revision: nextRev };
  } finally {
    lock.releaseLock();
  }
}

function adminSaveProduct(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const cleanName = String((payload && payload.name) || '').trim();
    if (!cleanName) return { success: false, message: 'Product name is required.' };
    const stock = Math.max(0, round2_(payload.stock));
    const price = Math.max(0, round2_(payload.price));
    const category = String(payload.category || 'GENERAL').trim().toUpperCase();
    const unit = String(payload.unit || 'PCS').trim().toUpperCase();
    const status = payload.status === 'Inactive' ? 'Inactive' : 'Active';

    const sh = getSheet_(SHEETS.PRODUCTS);
    const data = sh.getDataRange().getValues();
    if (payload.id) {
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(payload.id)) {
          const delta = round2_(stock - round2_(data[i][5]));
          sh.getRange(i + 1, 1, 1, 7).setValues([[payload.id, category, cleanName, unit, price, stock, status]]);
          if (delta !== 0) {
            getSheet_(SHEETS.TRANSACTIONS).appendRow([
              genId_('TX'),
              nowStr_(),
              payload.id,
              cleanName,
              'ADMIN_EDIT',
              delta,
              stock,
              'ADMIN_EDIT',
              'Administrator',
              'Product edit stock update',
            ]);
          }
          invalidateCache_({ cat: true, ord: false, tx: delta !== 0 });
          return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
        }
      }
    }

    var maxId = 1000;
    for (var k = 1; k < data.length; k++) {
      maxId = Math.max(maxId, Number(data[k][0]) || 1000);
    }
    const newId = String(maxId + 1);
    sh.appendRow([newId, category, cleanName, unit, price, stock, status]);
    if (stock > 0) {
      getSheet_(SHEETS.TRANSACTIONS).appendRow([
        genId_('TX'),
        nowStr_(),
        newId,
        cleanName,
        'INITIAL_STOCK',
        stock,
        stock,
        'NEW_PRODUCT',
        'Administrator',
        'Initial stock on product creation',
      ]);
    }
    invalidateCache_({ cat: true, ord: false, tx: stock > 0 });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function adminAdjustStock(productId, deltaQty, note) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const delta = round2_(deltaQty);
    if (delta === 0) return { success: false, message: 'Adjustment cannot be zero.' };
    const sh = getSheet_(SHEETS.PRODUCTS);
    const data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(productId)) {
        const nextStock = round2_(round2_(data[i][5]) + delta);
        if (nextStock < 0) {
          return { success: false, message: 'Resulting stock cannot be negative.' };
        }
        sh.getRange(i + 1, 6).setValue(nextStock);
        getSheet_(SHEETS.TRANSACTIONS).appendRow([
          genId_('TX'),
          nowStr_(),
          productId,
          String(data[i][2]),
          delta > 0 ? 'RESTOCK' : 'ADJUSTMENT',
          delta,
          nextStock,
          'ADMIN_ADJ',
          'Administrator',
          String(note || '').trim() || 'Manual adjustment',
        ]);
        invalidateCache_({ cat: true, ord: false, tx: true });
        return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
      }
    }
    return { success: false, message: 'Product not found.' };
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteProduct(productId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const sh = getSheet_(SHEETS.PRODUCTS);
    const data = sh.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0]).trim() === String(productId)) {
        sh.deleteRow(i + 1);
      }
    }
    invalidateCache_({ cat: true, ord: false, tx: false });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function adminSaveSalesperson(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const name = String((payload && payload.name) || '').trim();
    const pin = String((payload && payload.pin) || '').trim();
    const status = payload.status === 'Inactive' ? 'Inactive' : 'Active';
    if (!name || !pin) return { success: false, message: 'Name and PIN are required.' };

    const sh = getSheet_(SHEETS.SALESPERSONS);
    const data = sh.getDataRange().getValues();
    if (payload.id) {
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(payload.id)) {
          sh.getRange(i + 1, 1, 1, 4).setValues([[payload.id, name, pin, status]]);
          invalidateCache_({ cat: true, ord: false, tx: false });
          return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
        }
      }
    }

    var maxNum = 0;
    for (var k = 1; k < data.length; k++) {
      var num = Number(String(data[k][0]).replace(/\D/g, '')) || 0;
      maxNum = Math.max(maxNum, num);
    }
    const newId = 'SP-' + ('0' + (maxNum + 1)).slice(-2);
    sh.appendRow([newId, name, pin, status]);
    invalidateCache_({ cat: true, ord: false, tx: false });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteSalesperson(spId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const sh = getSheet_(SHEETS.SALESPERSONS);
    const data = sh.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0]).trim() === String(spId)) {
        sh.deleteRow(i + 1);
      }
    }
    invalidateCache_({ cat: true, ord: false, tx: false });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

function adminUpdateSettings(patch) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const sh = getSheet_(SHEETS.SETTINGS, ['Key', 'Value']);
    const data = sh.getDataRange().getValues();
    const map = {};
    for (var i = 1; i < data.length; i++) {
      map[String(data[i][0]).trim()] = i;
    }
    const pairs = {
      COMPANY_NAME: String((patch && patch.companyName) || 'ALMAS').trim(),
      CURRENCY: String((patch && patch.currency) || 'AED').trim().toUpperCase(),
      ADMIN_PIN: String((patch && patch.adminPin) || 'admin123').trim(),
      LOW_STOCK_THRESHOLD: Math.max(1, Number((patch && patch.lowStockThreshold) || 15)),
    };
    const toAppend = [];
    Object.keys(pairs).forEach(function (k) {
      if (map[k] !== undefined) {
        data[map[k]][1] = pairs[k];
      } else {
        toAppend.push([k, pairs[k]]);
      }
    });
    if (data.length > 0) {
      sh.getRange(1, 1, data.length, 2).setValues(data);
    }
    if (toAppend.length) {
      sh.getRange(data.length + 1, 1, toAppend.length, 2).setValues(toAppend);
    }
    invalidateCache_({ cat: true, ord: false, tx: false });
    return { success: true, db: getBootstrap('admin', 'ADMIN', false) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Optional database maintenance tool for Admin:
 * Moves orders older than keepLatest (default 250) into archive tabs so active sheets stay fast.
 */
function adminArchiveOldOrders(keepLatest) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: 'Server busy. Please try again.' };
  }
  try {
    const keep = Math.max(50, Number(keepLatest) || 250);
    const ordSh = getSheet_(SHEETS.ORDERS);
    const ordData = ordSh.getDataRange().getValues();
    if (ordData.length <= keep + 1) {
      return { success: true, archivedCount: 0, message: 'Nothing to archive yet (' + (ordData.length - 1) + ' orders).' };
    }
    const splitIdx = ordData.length - keep;
    const oldOrdRows = ordData.slice(1, splitIdx);
    const keepOrdRows = ordData.slice(splitIdx);
    const oldIds = {};
    oldOrdRows.forEach(function (r) {
      var id = String(r[0] || '').trim();
      if (id) oldIds[id] = true;
    });

    const archOrdSh = getSheet_(SHEETS.ORDERS_ARCHIVE, ordData[0]);
    archOrdSh.getRange(archOrdSh.getLastRow() + 1, 1, oldOrdRows.length, oldOrdRows[0].length).setValues(oldOrdRows);

    const oiSh = getSheet_(SHEETS.ORDER_ITEMS);
    const oiData = oiSh.getDataRange().getValues();
    const oldOiRows = [];
    const keepOiRows = [];
    for (var j = 1; j < oiData.length; j++) {
      if (oldIds[String(oiData[j][0] || '').trim()]) oldOiRows.push(oiData[j]);
      else keepOiRows.push(oiData[j]);
    }
    if (oldOiRows.length) {
      const archOiSh = getSheet_(SHEETS.ORDER_ITEMS_ARCHIVE, oiData[0]);
      archOiSh.getRange(archOiSh.getLastRow() + 1, 1, oldOiRows.length, oldOiRows[0].length).setValues(oldOiRows);
    }

    ordSh.getRange(2, 1, keepOrdRows.length, keepOrdRows[0].length).setValues(keepOrdRows);
    if (ordData.length > keepOrdRows.length + 1) {
      ordSh.getRange(keepOrdRows.length + 2, 1, ordData.length - keepOrdRows.length - 1, ordData[0].length).clearContent();
    }

    if (keepOiRows.length) {
      oiSh.getRange(2, 1, keepOiRows.length, 7).setValues(keepOiRows);
    }
    if (oiData.length > keepOiRows.length + 1) {
      oiSh.getRange(keepOiRows.length + 2, 1, oiData.length - keepOiRows.length - 1, 7).clearContent();
    }

    invalidateCache_({ cat: false, ord: true, tx: false });
    return {
      success: true,
      archivedCount: oldOrdRows.length,
      message: 'Archived ' + oldOrdRows.length + ' older orders into "' + SHEETS.ORDERS_ARCHIVE + '".',
      db: getBootstrap('admin', 'ADMIN', false),
    };
  } finally {
    lock.releaseLock();
  }
}
