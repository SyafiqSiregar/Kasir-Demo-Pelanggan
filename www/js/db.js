// Offline-first IndexedDB storage layer with sync-ready schema (UUID + updated_at + sync_status).
// ponytail: IndexedDB in Capacitor WebView is app-private & zero-native-dep; swap db.js to @capacitor-community/sqlite only if >50k rows or raw SQL joins needed.

import { hashPin, nowISO, uuid } from './utils.js';
import { calculateCart, calculatePayment, calculateShiftExpected, generateInvoiceNo, validateCartStock } from './calc.js';

const DB_NAME = 'kasir_sumber_rezeki_v1';
const DB_VERSION = 2;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('products')) {
        const s = db.createObjectStore('products', { keyPath: 'id' });
        s.createIndex('sku', 'sku', { unique: false });
        s.createIndex('category', 'category', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const s = db.createObjectStore('transactions', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('status', 'status', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('users')) {
        const s = db.createObjectStore('users', { keyPath: 'id' });
        s.createIndex('username', 'username', { unique: true });
      }
      if (!db.objectStoreNames.contains('audit_logs')) {
        const s = db.createObjectStore('audit_logs', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('shifts')) {
        const s = db.createObjectStore('shifts', { keyPath: 'id' });
        s.createIndex('opened_at', 'opened_at', { unique: false });
        s.createIndex('status', 'status', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('expenses')) {
        const s = db.createObjectStore('expenses', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('shift_id', 'shift_id', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Transaksi database gagal.'));
    tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
  });
}

function makeAuditEntry({ action, actor, targetId = null, detail = '' }) {
  return {
    id: uuid(),
    action,
    actor_id: actor?.id || 'system',
    actor_name: actor?.name || 'Sistem',
    actor_role: actor?.role || 'system',
    target_id: targetId,
    detail,
    created_at: nowISO(),
    sync_status: 'pending',
  };
}

const INITIAL_PRODUCTS = [
  { sku: 'PKT-001', name: 'Paket Hemat Ayam + Nasi + Es Teh', category: 'Paket', price: 22000, buyPrice: 12500, stock: 0, trackStock: false, available: true },
  { sku: 'PKT-002', name: 'Paket Geprek Sambal Bawang + Nasi', category: 'Paket', price: 20000, buyPrice: 11500, stock: 0, trackStock: false, available: true },
  { sku: 'AYM-001', name: 'Ayam Goreng Krispi (Dada / Paha Atas)', category: 'Ayam Goreng', price: 14000, buyPrice: 8000, stock: 0, trackStock: false, available: true },
  { sku: 'AYM-002', name: 'Ayam Goreng Krispi (Sayap / Paha Bawah)', category: 'Ayam Goreng', price: 11000, buyPrice: 6500, stock: 0, trackStock: false, available: true },
  { sku: 'TMB-001', name: 'Nasi Putih Hangat', category: 'Tambahan', price: 5000, buyPrice: 2000, stock: 0, trackStock: false, available: true },
  { sku: 'TMB-002', name: 'Sambal Bawang / Geprek Extra', category: 'Tambahan', price: 3000, buyPrice: 1000, stock: 0, trackStock: false, available: true },
  { sku: 'MNM-001', name: 'Es Teh Manis Jumbo', category: 'Minuman', price: 6000, buyPrice: 2000, stock: 0, trackStock: false, available: true },
  { sku: 'MNM-002', name: 'Air Mineral 600ml', category: 'Minuman', price: 5000, buyPrice: 2500, stock: 48, trackStock: true, available: true },
];

export async function initDB() {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  const seeded = await reqPromise(tx.objectStore('meta').get('seeded'));
  if (seeded?.value) return;

  const adminPin = await hashPin('123456');
  const kasirPin = await hashPin('111111');
  const ts = nowISO();

  const wtx = db.transaction(['users', 'products', 'meta', 'audit_logs'], 'readwrite');
  const userStore = wtx.objectStore('users');
  userStore.put({
    id: uuid(),
    username: 'admin',
    name: 'Pemilik Toko',
    role: 'admin',
    pin_salt: adminPin.salt,
    pin_hash: adminPin.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  });
  userStore.put({
    id: uuid(),
    username: 'kasir',
    name: 'Akbar Hidayat',
    role: 'kasir',
    pin_salt: kasirPin.salt,
    pin_hash: kasirPin.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  });

  const prodStore = wtx.objectStore('products');
  for (const p of INITIAL_PRODUCTS) {
    prodStore.put({
      id: uuid(),
      ...p,
      img: '',
      active: true,
      created_at: ts,
      updated_at: ts,
      sync_status: 'pending',
    });
  }

  wtx.objectStore('meta').put({ key: 'seeded', value: true });
  wtx.objectStore('meta').put({
    key: 'store',
    value: {
      name: 'Toko Sumber Rezeki',
      address: 'Jl. Utama No. 1',
      phone: '0812-0000-0000',
      ppnActive: true,
      stockEnabled: false,
      logo: '',
    },
  });
  wtx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'INIT_APP', actor: null, detail: 'Inisialisasi database lokal Fase 1' })
  );

  await txDone(wtx);
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqPromise(tx.objectStore(storeName).getAll());
}

export async function getMeta(key, fallback = null) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  const row = await reqPromise(tx.objectStore('meta').get(key));
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  await txDone(tx);
}

export async function logAudit({ action, actor, targetId = null, detail = '' }) {
  const db = await openDB();
  const tx = db.transaction('audit_logs', 'readwrite');
  const entry = makeAuditEntry({ action, actor, targetId, detail });
  tx.objectStore('audit_logs').put(entry);
  await txDone(tx);
  return entry;
}

export async function getActiveProducts() {
  const all = await getAll('products');
  return all.filter((p) => p.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function getTransactions() {
  const all = await getAll('transactions');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function getAuditLogs(limit = 100) {
  const all = await getAll('audit_logs');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

// RBAC-enforced product create/update.
export async function saveProduct(data, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat mengubah data produk.');
  }
  const name = String(data.name || '').trim();
  const sku = String(data.sku || '').trim().toUpperCase();
  const category = String(data.category || 'Lainnya').trim();
  const price = Math.round(Number(data.price));
  const buyPrice = Math.max(0, Math.round(Number(data.buyPrice) || 0));
  const trackStock = Boolean(data.trackStock);
  const stock = trackStock ? Math.floor(Number(data.stock)) : 0;

  if (!name) throw new Error('Nama produk wajib diisi.');
  if (!sku) throw new Error('Kode SKU wajib diisi.');
  if (!Number.isFinite(price) || price < 0) throw new Error('Harga jual tidak valid.');
  if (trackStock && (!Number.isFinite(stock) || stock < 0)) throw new Error('Stok tidak boleh negatif.');

  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const existing = data.id ? await reqPromise(prodStore.get(data.id)) : null;
  const ts = nowISO();

  const record = {
    id: existing ? existing.id : uuid(),
    sku,
    name,
    category,
    price,
    buyPrice,
    stock,
    trackStock,
    available: data.available !== undefined ? Boolean(data.available) : (existing?.available !== false),
    img: typeof data.img === 'string' ? data.img : (existing?.img || ''),
    active: true,
    created_at: existing ? existing.created_at : ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  prodStore.put(record);
  const action = existing ? 'PRODUCT_UPDATE' : 'PRODUCT_CREATE';
  const detail = existing
    ? `Ubah "${record.name}" (${record.sku}): harga ${existing.price}â†’${record.price}, stok ${existing.stock}â†’${record.stock}`
    : `Tambah "${record.name}" (${record.sku}): harga ${record.price}, stok ${record.stock}`;
  tx.objectStore('audit_logs').put(makeAuditEntry({ action, actor, targetId: record.id, detail }));

  await txDone(tx);
  return record;
}

// RBAC-enforced stock adjustment with mandatory reason.
export async function adjustStock(productId, delta, reason, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat menyesuaikan stok.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('Alasan penyesuaian stok wajib diisi.');
  const diff = Math.trunc(Number(delta));
  if (!Number.isFinite(diff) || diff === 0) throw new Error('Jumlah penyesuaian tidak valid.');

  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod || prod.active === false) throw new Error('Produk tidak ditemukan.');

  const nextStock = prod.stock + diff;
  if (nextStock < 0) throw new Error(`Stok akhir tidak boleh negatif (saat ini ${prod.stock}).`);

  prod.stock = nextStock;
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'STOCK_ADJUST',
      actor,
      targetId: prod.id,
      detail: `${prod.name} (${prod.sku}): ${diff > 0 ? '+' : ''}${diff} â†’ stok ${nextStock}. Alasan: ${cleanReason}`,
    })
  );

  await txDone(tx);
  return prod;
}

// Soft-delete product so historical receipts stay consistent.
export async function deleteProduct(productId, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat menghapus produk.');
  }
  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod) throw new Error('Produk tidak ditemukan.');

  prod.active = false;
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'PRODUCT_DELETE',
      actor,
      targetId: prod.id,
      detail: `Nonaktifkan produk "${prod.name}" (${prod.sku})`,
    })
  );

  await txDone(tx);
}

// 1-click Tersedia / Habis toggle (useful in resto mode when kitchen runs out of an item; logged to audit).
export async function toggleProductAvailable(productId, actor) {
  if (!actor) throw new Error('Sesi tidak valid.');
  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod || prod.active === false) throw new Error('Menu tidak ditemukan.');

  prod.available = !(prod.available !== false);
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'PRODUCT_AVAILABILITY',
      actor,
      targetId: prod.id,
      detail: `Tandai "${prod.name}" (${prod.sku}) sebagai ${prod.available ? 'TERSEDIA' : 'HABIS'}`,
    })
  );
  await txDone(tx);
  return prod;
}

// Atomic checkout: re-validates prices, stock (if enabled), discount approval, payment, and deducts stock in one transaction.
export async function createTransaction(
  { items, discountType, discountValue, ppnActive, paymentMethod, paidAmount, approvedBy = null, shiftId = null },
  actor
) {
  if (!actor) throw new Error('Sesi kasir tidak valid. Silakan login ulang.');

  const db = await openDB();
  const tx = db.transaction(['products', 'transactions', 'audit_logs', 'meta'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const allProducts = await reqPromise(prodStore.getAll());
  const storeMeta = await reqPromise(tx.objectStore('meta').get('store'));
  const stockEnabled = Boolean(storeMeta?.value?.stockEnabled);
  const prodMap = new Map(allProducts.map((p) => [p.id, p]));

  const stockCheck = validateCartStock(items, prodMap, { stockEnabled });
  if (!stockCheck.ok) {
    tx.abort();
    throw new Error(stockCheck.errors[0]);
  }

  // Always compute totals from authoritative DB product prices, never trusting client-passed price.
  const verifiedItems = items.map((item) => {
    const p = prodMap.get(item.id);
    const qty = Math.floor(Number(item.qty));
    const stockDeducted = stockEnabled && p.trackStock !== false;
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      price: p.price,
      buyPrice: p.buyPrice || 0,
      qty,
      lineTotal: p.price * qty,
      stock_deducted: stockDeducted,
    };
  });

  const totals = calculateCart({ items: verifiedItems, discountType, discountValue, ppnActive });
  if (totals.needsAdminApproval && actor.role !== 'admin' && (!approvedBy || approvedBy.role !== 'admin')) {
    tx.abort();
    throw new Error('Diskon melebihi batas kasir. Diperlukan PIN Admin.');
  }

  const pay = calculatePayment({ total: totals.total, paymentMethod, paidAmount });
  if (!pay.ok) {
    tx.abort();
    throw new Error(`Jumlah bayar kurang Rp ${pay.shortfall.toLocaleString('id-ID')}.`);
  }

  const ts = nowISO();
  for (const item of verifiedItems) {
    if (!item.stock_deducted) continue;
    const p = prodMap.get(item.id);
    p.stock -= item.qty;
    p.updated_at = ts;
    p.sync_status = 'pending';
    prodStore.put(p);
  }

  const record = {
    id: uuid(),
    invoice_no: generateInvoiceNo(),
    shift_id: shiftId || null,
    status: 'completed',
    cashier_id: actor.id,
    cashier_name: actor.name,
    payment_method: paymentMethod,
    discount_type: discountType,
    discount_value: Number(discountValue) || 0,
    discount_amount: totals.discountAmount,
    discount_approved_by: approvedBy?.name || (totals.needsAdminApproval ? actor.name : null),
    ppn_active: Boolean(ppnActive),
    ppn_amount: totals.ppnAmount,
    subtotal: totals.subtotal,
    total_amount: totals.total,
    paid_amount: pay.paidAmount,
    change_amount: pay.changeAmount,
    items: verifiedItems,
    void_reason: null,
    voided_by: null,
    voided_at: null,
    created_at: ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('transactions').put(record);

  if (totals.needsAdminApproval) {
    tx.objectStore('audit_logs').put(
      makeAuditEntry({
        action: 'DISCOUNT_OVERRIDE',
        actor: approvedBy || actor,
        targetId: record.id,
        detail: `Diskon ${totals.discountAmount} pada ${record.invoice_no} (kasir: ${actor.name})`,
      })
    );
  }

  await txDone(tx);
  return record;
}

// Atomic void: requires Admin approver + reason, restores stock, marks void, logs audit.
export async function voidTransaction(txId, reason, approver, actor) {
  if (!approver || approver.role !== 'admin') {
    throw new Error('Pembatalan transaksi wajib disetujui Admin.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('Alasan pembatalan (void) wajib diisi.');

  const db = await openDB();
  const tx = db.transaction(['products', 'transactions', 'audit_logs'], 'readwrite');
  const txStore = tx.objectStore('transactions');
  const prodStore = tx.objectStore('products');

  const record = await reqPromise(txStore.get(txId));
  if (!record) throw new Error('Transaksi tidak ditemukan.');
  if (record.status === 'void') throw new Error('Transaksi sudah dibatalkan sebelumnya.');

  const ts = nowISO();
  for (const item of record.items) {
    if (item.stock_deducted === false) continue;
    const prod = await reqPromise(prodStore.get(item.id));
    if (prod && (item.stock_deducted === true || prod.trackStock !== false)) {
      prod.stock += item.qty;
      prod.updated_at = ts;
      prod.sync_status = 'pending';
      prodStore.put(prod);
    }
  }

  record.status = 'void';
  record.void_reason = cleanReason;
  record.voided_by = approver.name;
  record.voided_at = ts;
  record.updated_at = ts;
  record.sync_status = 'pending';
  txStore.put(record);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'TX_VOID',
      actor: approver,
      targetId: record.id,
      detail: `Void ${record.invoice_no} (Rp ${record.total_amount.toLocaleString('id-ID')}) oleh ${actor?.name || approver.name}. Alasan: ${cleanReason}`,
    })
  );

  await txDone(tx);
  return record;
}

// === SHIFTS (BLIND CASH COUNT) ===

export async function getShifts() {
  const all = await getAll('shifts');
  return all.sort((a, b) => b.opened_at.localeCompare(a.opened_at));
}

export async function getOpenShift() {
  const all = await getAll('shifts');
  return all.find((s) => s.status === 'open') || null;
}

export async function openShift(openingCash, actor) {
  if (!actor) throw new Error('Login diperlukan untuk membuka shift.');
  const cash = Math.round(Number(openingCash));
  if (!Number.isFinite(cash) || cash < 0) throw new Error('Modal kas awal tidak valid.');

  const existing = await getOpenShift();
  if (existing) throw new Error(`Shift atas nama ${existing.cashier_name} masih terbuka.`);

  const db = await openDB();
  const tx = db.transaction(['shifts', 'audit_logs'], 'readwrite');
  const ts = nowISO();
  const record = {
    id: uuid(),
    status: 'open',
    cashier_id: actor.id,
    cashier_name: actor.name,
    opening_cash: cash,
    expected_cash: cash,
    actual_cash: null,
    variance: null,
    cash_sales: 0,
    non_cash_sales: 0,
    cash_expenses: 0,
    tx_count: 0,
    void_count: 0,
    notes: '',
    opened_at: ts,
    closed_at: null,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('shifts').put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'SHIFT_OPEN',
      actor,
      targetId: record.id,
      detail: `Buka shift dengan kas awal Rp ${cash.toLocaleString('id-ID')}`,
    })
  );
  await txDone(tx);
  return record;
}

export async function closeShift(shiftId, actualCash, notes, actor) {
  if (!actor) throw new Error('Login diperlukan untuk menutup shift.');
  const actual = Math.round(Number(actualCash));
  if (!Number.isFinite(actual) || actual < 0) throw new Error('Nominal kas fisik tidak valid.');

  const db = await openDB();
  const tx = db.transaction(['shifts', 'transactions', 'expenses', 'audit_logs'], 'readwrite');
  const shiftStore = tx.objectStore('shifts');
  const shift = await reqPromise(shiftStore.get(shiftId));
  if (!shift || shift.status !== 'open') throw new Error('Shift aktif tidak ditemukan.');

  const allTx = await reqPromise(tx.objectStore('transactions').getAll());
  const allExp = await reqPromise(tx.objectStore('expenses').getAll());
  const shiftTx = allTx.filter((t) => t.shift_id === shift.id);
  const shiftExp = allExp.filter((e) => e.shift_id === shift.id && e.active !== false);

  const summary = calculateShiftExpected({
    openingCash: shift.opening_cash,
    transactions: shiftTx,
    expenses: shiftExp,
    actualCash: actual,
  });

  const ts = nowISO();
  shift.status = 'closed';
  shift.expected_cash = summary.expectedCash;
  shift.actual_cash = summary.actual;
  shift.variance = summary.variance;
  shift.cash_sales = summary.cashSales;
  shift.non_cash_sales = summary.nonCashSales;
  shift.cash_expenses = summary.cashExpenses;
  shift.tx_count = summary.txCount;
  shift.void_count = summary.voidCount;
  shift.notes = String(notes || '').trim();
  shift.closed_by = actor.name;
  shift.closed_at = ts;
  shift.updated_at = ts;
  shift.sync_status = 'pending';

  shiftStore.put(shift);
  const varLabel = summary.variance === 0 ? 'PAS' : `${summary.variance > 0 ? '+' : ''}Rp ${summary.variance.toLocaleString('id-ID')}`;
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'SHIFT_CLOSE',
      actor,
      targetId: shift.id,
      detail: `Tutup shift (${shift.cashier_name}): fisik Rp ${actual.toLocaleString('id-ID')} vs sistem Rp ${summary.expectedCash.toLocaleString('id-ID')} (selisih ${varLabel})`,
    })
  );

  await txDone(tx);
  return shift;
}

// === EXPENSES ===

export async function getActiveExpenses() {
  const all = await getAll('expenses');
  return all.filter((e) => e.active !== false).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function addExpense({ title, category, amount, source = 'Kas Laci', notes = '', shiftId = null }, actor) {
  if (!actor) throw new Error('Sesi tidak valid.');
  const cleanTitle = String(title || '').trim();
  const cleanCat = String(category || 'Operasional').trim();
  const amt = Math.round(Number(amount));
  if (!cleanTitle) throw new Error('Keterangan pengeluaran wajib diisi.');
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('Nominal pengeluaran harus lebih dari 0.');

  const db = await openDB();
  const tx = db.transaction(['expenses', 'audit_logs'], 'readwrite');
  const ts = nowISO();
  const record = {
    id: uuid(),
    title: cleanTitle,
    category: cleanCat,
    amount: amt,
    source: source === 'Non-Tunai' ? 'Non-Tunai' : 'Kas Laci',
    notes: String(notes || '').trim(),
    shift_id: shiftId || null,
    actor_id: actor.id,
    actor_name: actor.name,
    active: true,
    created_at: ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('expenses').put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'EXPENSE_ADD',
      actor,
      targetId: record.id,
      detail: `Pengeluaran "${record.title}" Rp ${amt.toLocaleString('id-ID')} (${record.source})`,
    })
  );
  await txDone(tx);
  return record;
}

export async function deleteExpense(expenseId, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Hanya Admin yang dapat menghapus pengeluaran.');
  }
  const db = await openDB();
  const tx = db.transaction(['expenses', 'audit_logs'], 'readwrite');
  const store = tx.objectStore('expenses');
  const rec = await reqPromise(store.get(expenseId));
  if (!rec) throw new Error('Data pengeluaran tidak ditemukan.');

  rec.active = false;
  rec.updated_at = nowISO();
  rec.sync_status = 'pending';
  store.put(rec);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'EXPENSE_DELETE',
      actor,
      targetId: rec.id,
      detail: `Hapus pengeluaran "${rec.title}" (Rp ${rec.amount.toLocaleString('id-ID')})`,
    })
  );
  await txDone(tx);
}

// === USER MANAGEMENT & STORE SETTINGS (ADMIN) ===

export async function saveStoreSettings(settings, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah pengaturan toko.');
  const name = String(settings.name || '').trim();
  if (!name) throw new Error('Nama toko wajib diisi.');
  const logo = typeof settings.logo === 'string' ? settings.logo : '';
  if (logo && (!logo.startsWith('data:image/') || logo.length > 350000)) {
    throw new Error('Format atau ukuran logo tidak valid (maksimal ~250KB).');
  }
  const clean = {
    name,
    address: String(settings.address || '').trim(),
    phone: String(settings.phone || '').trim(),
    ppnActive: Boolean(settings.ppnActive),
    stockEnabled: Boolean(settings.stockEnabled),
    logo,
  };
  const db = await openDB();
  const tx = db.transaction(['meta', 'audit_logs'], 'readwrite');
  tx.objectStore('meta').put({ key: 'store', value: clean });
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'STORE_SETTINGS', actor, detail: `Perbarui info toko "${clean.name}"` })
  );
  await txDone(tx);
  return clean;
}

export async function createUserAccount({ username, name, role, pin }, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat menambah akun.');
  const uname = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanName = String(name || '').trim();
  const cleanPin = String(pin || '').trim();
  if (!uname || uname.length < 3) throw new Error('Username minimal 3 karakter (huruf/angka).');
  if (!cleanName) throw new Error('Nama pengguna wajib diisi.');
  if (!/^[0-9]{4,6}$/.test(cleanPin)) throw new Error('PIN harus 4â€“6 digit angka.');

  const hashed = await hashPin(cleanPin);
  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const existing = await reqPromise(uStore.getAll());
  if (existing.some((u) => u.username === uname)) {
    tx.abort();
    throw new Error(`Username "${uname}" sudah digunakan.`);
  }

  const ts = nowISO();
  const record = {
    id: uuid(),
    username: uname,
    name: cleanName,
    role: role === 'admin' ? 'admin' : 'kasir',
    pin_salt: hashed.salt,
    pin_hash: hashed.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  };
  uStore.put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'USER_CREATE', actor, targetId: record.id, detail: `Tambah akun ${record.name} (@${record.username}, ${record.role})` })
  );
  await txDone(tx);
  return record;
}

export async function updateUserPin(userId, newPin, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah PIN.');
  const cleanPin = String(newPin || '').trim();
  if (!/^[0-9]{4,6}$/.test(cleanPin)) throw new Error('PIN baru harus 4â€“6 digit angka.');

  const hashed = await hashPin(cleanPin);
  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const user = await reqPromise(uStore.get(userId));
  if (!user) throw new Error('Akun tidak ditemukan.');

  user.pin_salt = hashed.salt;
  user.pin_hash = hashed.hash;
  user.updated_at = nowISO();
  uStore.put(user);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'PIN_CHANGE', actor, targetId: user.id, detail: `Reset PIN untuk ${user.name} (@${user.username})` })
  );
  await txDone(tx);
}

export async function toggleUserActive(userId, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah status akun.');
  if (actor.id === userId) throw new Error('Tidak dapat menonaktifkan akun sendiri.');

  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const all = await reqPromise(uStore.getAll());
  const user = all.find((u) => u.id === userId);
  if (!user) throw new Error('Akun tidak ditemukan.');
  if (user.role === 'admin' && user.active) {
    const activeAdmins = all.filter((u) => u.role === 'admin' && u.active !== false);
    if (activeAdmins.length <= 1) throw new Error('Minimal harus ada 1 akun Admin aktif.');
  }

  user.active = !(user.active !== false);
  user.updated_at = nowISO();
  uStore.put(user);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'USER_STATUS',
      actor,
      targetId: user.id,
      detail: `${user.active ? 'Aktifkan' : 'Nonaktifkan'} akun ${user.name} (@${user.username})`,
    })
  );
  await txDone(tx);
  return user;
}

// === LOCAL BACKUP & RESTORE (ADMIN) ===

const BACKUP_STORES = ['products', 'transactions', 'shifts', 'expenses', 'users', 'audit_logs', 'meta'];

export async function exportBackup(actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengekspor backup.');
  const data = {};
  for (const name of BACKUP_STORES) data[name] = await getAll(name);
  await logAudit({ action: 'BACKUP_EXPORT', actor, detail: 'Ekspor backup database lokal (JSON)' });
  return {
    app: 'kasir-sumber-rezeki',
    schemaVersion: DB_VERSION,
    exportedAt: nowISO(),
    data,
  };
}

export async function importBackup(payload, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat memulihkan backup.');
  if (!payload || payload.app !== 'kasir-sumber-rezeki' || !payload.data || !Array.isArray(payload.data.products)) {
    throw new Error('File backup tidak valid atau rusak.');
  }
  const hasAdmin = Array.isArray(payload.data.users) && payload.data.users.some((u) => u.role === 'admin' && u.active !== false);
  if (!hasAdmin) throw new Error('File backup ditolak: tidak memiliki akun Admin aktif.');

  const db = await openDB();
  const tx = db.transaction(BACKUP_STORES, 'readwrite');
  for (const name of BACKUP_STORES) {
    const rows = payload.data[name];
    if (!Array.isArray(rows)) continue;
    const store = tx.objectStore(name);
    store.clear();
    for (const row of rows) store.put(row);
  }
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'BACKUP_RESTORE', actor, detail: `Restore database dari backup (${payload.exportedAt || '-'})` })
  );
  await txDone(tx);
}
