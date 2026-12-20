// Pure POS calculation, stock validation, and anti-fraud discount rules.

export const PPN_RATE = 0.11;
export const KASIR_MAX_DISC_PCT = 10;
export const KASIR_MAX_DISC_RP = 20000;

export function calculateCart({
  items = [],
  discountType = '%',
  discountValue = 0,
  ppnActive = true,
}) {
  let subtotal = 0;
  let totalQty = 0;

  for (const item of items) {
    const price = Math.max(0, Math.round(Number(item.price) || 0));
    const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
    subtotal += price * qty;
    totalQty += qty;
  }

  const rawDisc = Math.max(0, Number(discountValue) || 0);
  let discountAmount = 0;

  if (discountType === '%') {
    const pct = Math.min(100, rawDisc);
    discountAmount = Math.round(subtotal * (pct / 100));
  } else {
    discountAmount = Math.min(subtotal, Math.round(rawDisc));
  }

  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const ppnAmount = ppnActive ? Math.round(afterDiscount * PPN_RATE) : 0;
  const total = afterDiscount + ppnAmount;

  const effectivePct = subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
  const needsAdminApproval =
    discountAmount > 0 &&
    (effectivePct > KASIR_MAX_DISC_PCT + 0.0001 || discountAmount > KASIR_MAX_DISC_RP);

  return {
    subtotal,
    discountAmount,
    afterDiscount,
    ppnAmount,
    total,
    itemCount: items.length,
    totalQty,
    needsAdminApproval,
  };
}

export function calculatePayment({ total, paymentMethod, paidAmount = 0 }) {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0));
  if (paymentMethod !== 'Tunai') {
    return { ok: true, paidAmount: safeTotal, changeAmount: 0, shortfall: 0 };
  }
  const paid = Math.max(0, Math.round(Number(paidAmount) || 0));
  if (paid < safeTotal) {
    return { ok: false, paidAmount: paid, changeAmount: 0, shortfall: safeTotal - paid };
  }
  return { ok: true, paidAmount: paid, changeAmount: paid - safeTotal, shortfall: 0 };
}

export function validateCartStock(cartItems, productById, { stockEnabled = true } = {}) {
  const errors = [];
  if (!cartItems.length) {
    return { ok: false, errors: ['Keranjang masih kosong.'] };
  }
  for (const item of cartItems) {
    const prod = productById.get(item.id);
    if (!prod || prod.active === false) {
      errors.push(`Menu "${item.name}" sudah tidak aktif.`);
      continue;
    }
    if (prod.available === false) {
      errors.push(`Menu "${prod.name}" sedang habis.`);
      continue;
    }
    const qty = Math.floor(Number(item.qty) || 0);
    if (qty <= 0) {
      errors.push(`Jumlah "${prod.name}" tidak valid.`);
      continue;
    }
    const tracked = Boolean(stockEnabled) && prod.trackStock !== false;
    if (tracked && qty > prod.stock) {
      errors.push(`Stok "${prod.name}" kurang (tersedia ${prod.stock}, diminta ${qty}).`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function generateInvoiceNo(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `INV-${y}${m}${d}-${rand}`;
}

// Blind cash-count calculation for a shift: opening + completed Tunai sales - Kas Laci expenses.
export function calculateShiftExpected({ openingCash = 0, transactions = [], expenses = [], actualCash = null }) {
  const opening = Math.max(0, Math.round(Number(openingCash) || 0));
  let cashSales = 0;
  let nonCashSales = 0;
  let txCount = 0;
  let voidCount = 0;

  for (const tx of transactions) {
    if (tx.status === 'void') {
      voidCount += 1;
      continue;
    }
    txCount += 1;
    if (tx.payment_method === 'Tunai') cashSales += Math.round(Number(tx.total_amount) || 0);
    else nonCashSales += Math.round(Number(tx.total_amount) || 0);
  }

  let cashExpenses = 0;
  for (const exp of expenses) {
    if (exp.active === false) continue;
    if (exp.source === 'Kas Laci') cashExpenses += Math.round(Number(exp.amount) || 0);
  }

  const expectedCash = Math.max(0, opening + cashSales - cashExpenses);
  const actual = actualCash === null || actualCash === undefined ? null : Math.max(0, Math.round(Number(actualCash) || 0));
  const variance = actual === null ? null : actual - expectedCash;

  return { opening, cashSales, nonCashSales, cashExpenses, expectedCash, actual, variance, txCount, voidCount };
}

// Offline financial report aggregation (revenue, COGS/HPP, gross/net profit, payment split, top products, daily totals).
export function calculateReport({ transactions = [], expenses = [] }) {
  let grossSales = 0;
  let totalCogs = 0;
  let totalDiscount = 0;
  let totalPpn = 0;
  let txCount = 0;
  let voidCount = 0;
  const byMethod = { Tunai: 0, QRIS: 0, Debit: 0 };
  const productTotals = new Map();
  const dailyMap = new Map();

  for (const tx of transactions) {
    if (tx.status === 'void') {
      voidCount += 1;
      continue;
    }
    txCount += 1;
    const amt = Math.round(Number(tx.total_amount) || 0);
    grossSales += amt;
    totalDiscount += Math.round(Number(tx.discount_amount) || 0);
    totalPpn += Math.round(Number(tx.ppn_amount) || 0);
    byMethod[tx.payment_method] = (byMethod[tx.payment_method] || 0) + amt;

    const dayKey = String(tx.created_at || '').slice(0, 10);
    if (dayKey) dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + amt);

    for (const item of tx.items || []) {
      const qty = Math.max(0, Number(item.qty) || 0);
      totalCogs += Math.round(Number(item.buyPrice) || 0) * qty;
      const prev = productTotals.get(item.id) || { name: item.name, qty: 0, revenue: 0 };
      prev.qty += qty;
      prev.revenue += Math.round(Number(item.lineTotal) || 0);
      productTotals.set(item.id, prev);
    }
  }

  let totalExpenses = 0;
  for (const exp of expenses) {
    if (exp.active === false) continue;
    totalExpenses += Math.round(Number(exp.amount) || 0);
  }

  // Revenue ex-PPN minus COGS = gross profit; minus operational expenses = net profit.
  const netRevenue = Math.max(0, grossSales - totalPpn);
  const grossProfit = netRevenue - totalCogs;
  const netProfit = grossProfit - totalExpenses;

  const topProducts = [...productTotals.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5);

  const dailySales = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, total]) => ({ date, total }));

  return {
    grossSales,
    netRevenue,
    totalCogs,
    totalDiscount,
    totalPpn,
    grossProfit,
    totalExpenses,
    netProfit,
    txCount,
    voidCount,
    byMethod,
    topProducts,
    dailySales,
  };
}
