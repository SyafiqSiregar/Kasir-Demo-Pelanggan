// Minimal self-check for money, stock, anti-fraud discount rules, shift blind count, reports, ESC/POS, and PBKDF2 PIN crypto.
import assert from 'node:assert/strict';
import { calculateCart, calculatePayment, calculateReport, calculateShiftExpected, validateCartStock } from '../www/js/calc.js';
import { formatRupiah, hashPin, parseRupiah, verifyPinHash } from '../www/js/utils.js';
import { buildEscPosReceipt } from '../www/js/printer.js';
import { buildExcelWorkbookXml } from '../www/js/report-export.js';

// 1. Cart totals with % discount + PPN 11%
const c1 = calculateCart({
  items: [
    { id: '1', name: 'Mie', price: 12000, qty: 2 },
    { id: '2', name: 'Teh', price: 8000, qty: 1 },
  ],
  discountType: '%',
  discountValue: 10,
  ppnActive: true,
});
assert.equal(c1.subtotal, 32000);
assert.equal(c1.discountAmount, 3200);
assert.equal(c1.afterDiscount, 28800);
assert.equal(c1.ppnAmount, 3168);
assert.equal(c1.total, 31968);
assert.equal(c1.needsAdminApproval, false);

// 2. Anti-fraud discount cap: >10% or >Rp 20.000 requires Admin PIN (including Rp bypass on small order)
const c2 = calculateCart({
  items: [{ id: '1', name: 'Mie', price: 12000, qty: 1 }],
  discountType: 'Rp',
  discountValue: 5000, // 41.6% of 12000 even though < Rp 20.000
  ppnActive: false,
});
assert.equal(c2.total, 7000);
assert.equal(c2.needsAdminApproval, true);

const c3 = calculateCart({
  items: [{ id: '1', name: 'Paket', price: 300000, qty: 1 }],
  discountType: '%',
  discountValue: 8, // 24000 > Rp 20.000
  ppnActive: false,
});
assert.equal(c3.needsAdminApproval, true);

// 3. Payment & change calculation
const pShort = calculatePayment({ total: 31968, paymentMethod: 'Tunai', paidAmount: 30000 });
assert.equal(pShort.ok, false);
assert.equal(pShort.shortfall, 1968);

const pOk = calculatePayment({ total: 31968, paymentMethod: 'Tunai', paidAmount: 50000 });
assert.equal(pOk.ok, true);
assert.equal(pOk.changeAmount, 18032);

const pQris = calculatePayment({ total: 31968, paymentMethod: 'QRIS', paidAmount: 0 });
assert.equal(pQris.ok, true);
assert.equal(pQris.paidAmount, 31968);
assert.equal(pQris.changeAmount, 0);

// 4. Stock validation
const prodMap = new Map([
  ['a', { id: 'a', name: 'Martabak', stock: 3, active: true }],
  ['b', { id: 'b', name: 'Lama', stock: 10, active: false }],
]);
assert.equal(validateCartStock([], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'a', name: 'Martabak', qty: 4 }], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'b', name: 'Lama', qty: 1 }], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'a', name: 'Martabak', qty: 3 }], prodMap).ok, true);

// 5. Rupiah helpers
assert.equal(formatRupiah(15000), 'Rp 15.000');
assert.equal(parseRupiah('Rp 50.000'), 50000);

// 6. PBKDF2 PIN hashing & verification
const h1 = await hashPin('123456');
const h2 = await hashPin('123456');
assert.notEqual(h1.salt, h2.salt);
assert.equal(await verifyPinHash('123456', h1.salt, h1.hash), true);
assert.equal(await verifyPinHash('111111', h1.salt, h1.hash), false);

// 7. Shift Blind Cash Count (Tunai + opening - Kas Laci expenses; excludes void & non-cash)
const shiftSummary = calculateShiftExpected({
  openingCash: 200000,
  transactions: [
    { status: 'completed', payment_method: 'Tunai', total_amount: 50000 },
    { status: 'completed', payment_method: 'QRIS', total_amount: 40000 },
    { status: 'void', payment_method: 'Tunai', total_amount: 99000 },
  ],
  expenses: [
    { active: true, source: 'Kas Laci', amount: 15000 },
    { active: true, source: 'Non-Tunai', amount: 30000 },
  ],
  actualCash: 230000, // expected = 200k + 50k - 15k = 235k -> variance = -5000
});
assert.equal(shiftSummary.expectedCash, 235000);
assert.equal(shiftSummary.variance, -5000);
assert.equal(shiftSummary.nonCashSales, 40000);
assert.equal(shiftSummary.voidCount, 1);

// 8. Financial report aggregation
const report = calculateReport({
  transactions: [
    {
      status: 'completed',
      payment_method: 'Tunai',
      total_amount: 22200,
      discount_amount: 0,
      ppn_amount: 2200,
      created_at: '2026-12-18T10:00:00.000Z',
      items: [{ id: 'p1', name: 'Mie', qty: 2, buyPrice: 7000, lineTotal: 20000 }],
    },
    { status: 'void', payment_method: 'Tunai', total_amount: 10000, items: [] },
  ],
  expenses: [{ active: true, source: 'Kas Laci', amount: 3000 }],
});
assert.equal(report.grossSales, 22200);
assert.equal(report.netRevenue, 20000);
assert.equal(report.totalCogs, 14000);
assert.equal(report.grossProfit, 6000);
assert.equal(report.netProfit, 3000);
assert.equal(report.topProducts[0].name, 'Mie');

// 9. ESC/POS thermal byte stream check
const escBytes = buildEscPosReceipt(
  {
    invoice_no: 'INV-20261218-TEST',
    status: 'completed',
    created_at: '2026-12-18T10:00:00.000Z',
    cashier_name: 'Akbar',
    payment_method: 'Tunai',
    subtotal: 12000,
    discount_amount: 0,
    ppn_active: false,
    ppn_amount: 0,
    total_amount: 12000,
    paid_amount: 20000,
    change_amount: 8000,
    items: [{ name: 'Mie Goreng', qty: 1, price: 12000, lineTotal: 12000 }],
  },
  { name: 'Toko Sumber Rezeki' },
  '58'
);
assert.equal(escBytes[0], 0x1b);
assert.equal(escBytes[1], 0x40); // ESC @ init
assert.equal(escBytes[escBytes.length - 4], 0x1d);
assert.equal(escBytes[escBytes.length - 3], 0x56); // GS V partial cut
assert.ok(Buffer.from(escBytes).toString('latin1').includes('INV-20261218-TEST'));

// 10. Multi-sheet Excel export XML + formula injection neutralization
const xlsXml = buildExcelWorkbookXml({
  storeInfo: { name: 'Toko Sumber Rezeki' },
  period: '7d',
  report,
  transactions: [
    {
      invoice_no: 'INV-20261218-XLS1',
      created_at: '2026-12-18T10:00:00.000Z',
      cashier_name: '=HYPERLINK("http://evil")',
      payment_method: 'Tunai',
      status: 'completed',
      subtotal: 20000,
      discount_amount: 0,
      ppn_amount: 2200,
      total_amount: 22200,
      void_reason: '',
    },
  ],
  expenses: [{ created_at: '2026-12-18T11:00:00.000Z', title: '+SUM(1,2) & Es', category: 'Operasional', source: 'Kas Laci', actor_name: 'Akbar', amount: 3000, notes: '' }],
  shifts: [],
});
assert.ok(xlsXml.includes('<Worksheet ss:Name="Ringkasan">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Transaksi">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Pengeluaran">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Shift Kasir">'));
assert.ok(xlsXml.includes('&apos;=HYPERLINK('));
assert.ok(xlsXml.includes('&apos;+SUM(1,2) &amp; Es'));

// 11. Optional stock validation (Mode Resto vs Mode Toko + Tersedia/Habis switch)
const restoMap = new Map([
  ['ayam', { id: 'ayam', name: 'Ayam Dada', stock: 0, trackStock: false, available: true, active: true }],
  ['habis', { id: 'habis', name: 'Sayap', stock: 50, trackStock: false, available: false, active: true }],
  ['botol', { id: 'botol', name: 'Air Mineral', stock: 0, trackStock: true, available: true, active: true }],
]);
assert.equal(validateCartStock([{ id: 'ayam', name: 'Ayam Dada', qty: 5 }], restoMap, { stockEnabled: false }).ok, true);
assert.equal(validateCartStock([{ id: 'botol', name: 'Air Mineral', qty: 2 }], restoMap, { stockEnabled: false }).ok, true);
assert.equal(validateCartStock([{ id: 'habis', name: 'Sayap', qty: 1 }], restoMap, { stockEnabled: false }).ok, false);
assert.equal(validateCartStock([{ id: 'ayam', name: 'Ayam Dada', qty: 3 }], restoMap, { stockEnabled: true }).ok, true);
assert.equal(validateCartStock([{ id: 'botol', name: 'Air Mineral', qty: 1 }], restoMap, { stockEnabled: true }).ok, false);

console.log('ALL CORE CHECKS PASSED (11/11)');
