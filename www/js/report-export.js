// Offline Report Export: Formatted multi-sheet Excel (.xls SpreadsheetML XML, formula-injection safe) & A4 Print-to-PDF.
// ponytail: native SpreadsheetML XML + browser/Android Print-to-PDF = 0KB external deps, 4 styled sheets, crisp vector PDF; swap to SheetJS/jsPDF only if .xlsx binary or silent background PDF save needed.

import { clear, el, formatDateTime, formatRupiah } from './utils.js';

const PERIOD_LABELS = {
  today: 'Hari Ini',
  '7d': '7 Hari Terakhir',
  '30d': '30 Hari Terakhir',
  all: 'Semua Periode',
};

export function getPeriodLabel(period) {
  return PERIOD_LABELS[period] || 'Semua Periode';
}

function escapeXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Neutralize Excel formula injection (=, +, -, @, tab, CR) on untrusted text cells.
function safeExcelText(val) {
  const s = String(val ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function xmlCell(val, { type = 'String', style = 'txt', mergeAcross = 0, formula = '' } = {}) {
  const attrs = [];
  if (style) attrs.push(`ss:StyleID="${style}"`);
  if (mergeAcross > 0) attrs.push(`ss:MergeAcross="${mergeAcross}"`);
  if (formula) attrs.push(`ss:Formula="${escapeXml(formula)}"`);
  const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';

  if (type === 'Number') {
    const num = Number.isFinite(Number(val)) ? Math.round(Number(val)) : 0;
    return `<Cell${attrStr}><Data ss:Type="Number">${num}</Data></Cell>`;
  }
  return `<Cell${attrStr}><Data ss:Type="String">${escapeXml(safeExcelText(val))}</Data></Cell>`;
}

function xmlRow(cells, height = 21) {
  return `<Row ss:Height="${height}">${cells.join('')}</Row>`;
}

function xmlTitleBlock(storeName, sheetTitle, subtitle, colCount) {
  const merge = Math.max(0, colCount - 1);
  return [
    xmlRow([xmlCell(`${storeName.toUpperCase()} — ${sheetTitle}`, { style: 'title', mergeAcross: merge })], 30),
    xmlRow([xmlCell(subtitle, { style: 'subtitle', mergeAcross: merge })], 20),
    xmlRow([], 8),
  ].join('');
}

function xmlWorksheet(name, widths, bodyXml, freezeRow = 0) {
  const safeName = escapeXml(String(name).slice(0, 31));
  const colsXml = widths.map((w) => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`).join('');
  const paneXml = freezeRow > 0
    ? `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>${freezeRow}</SplitHorizontal><TopRowBottomPane>${freezeRow}</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>`
    : '';
  return `<Worksheet ss:Name="${safeName}"><Table>${colsXml}${bodyXml}</Table>${paneXml}</Worksheet>`;
}

function makeStyle(id, { align = '', borders = '', font = '', interior = '', format = '' } = {}) {
  // Strict SpreadsheetML XSD order: Alignment -> Borders -> Font -> Interior -> NumberFormat
  return `<Style ss:ID="${id}">${align}${borders}${font}${interior}${format}</Style>`;
}

function buildWorkbookStyles() {
  const bdr = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>';
  const bdrSec = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#154785"/></Borders>';
  const bdrTot = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#154785"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#154785"/></Borders>';
  const rpFmt = '<NumberFormat ss:Format="&quot;Rp &quot;#,##0;-&quot;Rp &quot;#,##0;&quot;Rp 0&quot;"/>';
  const numFmt = '<NumberFormat ss:Format="#,##0"/>';
  const fillAlt = '<Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>';

  return `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/></Style>
    ${makeStyle('title', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#FFFFFF"/>', interior: '<Interior ss:Color="#154785" ss:Pattern="Solid"/>' })}
    ${makeStyle('subtitle', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#334155"/>', interior: '<Interior ss:Color="#EBF3FA" ss:Pattern="Solid"/>' })}
    ${makeStyle('sec', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdrSec, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#154785"/>', interior: '<Interior ss:Color="#E6F0FA" ss:Pattern="Solid"/>' })}
    ${makeStyle('hdr', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>', interior: '<Interior ss:Color="#1E3A5F" ss:Pattern="Solid"/>' })}
    ${makeStyle('hdrL', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>', interior: '<Interior ss:Color="#1E3A5F" ss:Pattern="Solid"/>' })}
    ${makeStyle('txt', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>' })}
    ${makeStyle('txtAlt', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', interior: fillAlt })}
    ${makeStyle('ctr', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>' })}
    ${makeStyle('ctrAlt', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', interior: fillAlt })}
    ${makeStyle('num', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', format: numFmt })}
    ${makeStyle('numAlt', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', interior: fillAlt, format: numFmt })}
    ${makeStyle('rp', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', format: rpFmt })}
    ${makeStyle('rpAlt', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111827"/>', interior: fillAlt, format: rpFmt })}
    ${makeStyle('totLbl', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdrTot, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#154785"/>', interior: '<Interior ss:Color="#EEF3F8" ss:Pattern="Solid"/>' })}
    ${makeStyle('totRp', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdrTot, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#154785"/>', interior: '<Interior ss:Color="#EEF3F8" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpGood', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#15803D"/>', interior: '<Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpBad', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#B91C1C"/>', interior: '<Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpWarn', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#B45309"/>', interior: '<Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('badgeOk', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#15803D"/>', interior: '<Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>' })}
    ${makeStyle('badgeBad', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#B91C1C"/>', interior: '<Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>' })}
    ${makeStyle('badgeWarn', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#B45309"/>', interior: '<Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>' })}
    ${makeStyle('empty', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#64748B"/>' })}
  </Styles>`;
}

// Pure formatted multi-sheet Excel 2003 SpreadsheetML XML builder.
export function buildExcelWorkbookXml({
  storeInfo,
  period,
  report,
  transactions = [],
  expenses = [],
  shifts = [],
  actorName = 'Admin',
  exportedAt = new Date().toISOString(),
}) {
  const storeName = storeInfo?.name || 'Toko Sumber Rezeki';
  const subtitle = `Periode: ${getPeriodLabel(period)}  |  Diekspor: ${formatDateTime(exportedAt)}  |  Oleh: ${actorName}`;

  // --- SHEET 1: RINGKASAN ---
  const finRows = [
    ['Omzet Kotor (Semua Transaksi Sukses)', report.grossSales, 'rp'],
    ['Total Diskon Diberikan', report.totalDiscount, 'rp'],
    ['Total PPN 11%', report.totalPpn, 'rp'],
    ['Estimasi HPP / Harga Modal', report.totalCogs, 'rp'],
    ['Laba Kotor (Omzet ex-PPN - HPP)', report.grossProfit, 'totRp'],
    ['Total Pengeluaran Operasional', report.totalExpenses, 'rpBad'],
    ['Estimasi Laba Bersih', report.netProfit, report.netProfit < 0 ? 'rpBad' : 'rpGood'],
  ];
  const methodRows = [
    ['Transaksi Sukses', report.txCount, 'num'],
    ['Transaksi Dibatalkan (Void)', report.voidCount, 'num'],
    ['Pembayaran Tunai', report.byMethod?.Tunai || 0, 'rp'],
    ['Pembayaran QRIS', report.byMethod?.QRIS || 0, 'rp'],
    ['Pembayaran Debit', report.byMethod?.Debit || 0, 'rp'],
  ];

  const topProdXml = (report.topProducts || []).length
    ? report.topProducts
        .map((p, idx) => {
          const alt = idx % 2 === 1;
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(p.name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(p.qty, { type: 'Number', style: alt ? 'numAlt' : 'num' }),
            xmlCell(p.revenue, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
          ]);
        })
        .join('')
    : xmlRow([xmlCell('Belum ada penjualan produk pada periode ini.', { style: 'empty', mergeAcross: 3 })], 24);

  const summaryBody = [
    xmlTitleBlock(storeName, 'RINGKASAN LAPORAN KEUANGAN', subtitle, 4),
    xmlRow([xmlCell('1. RINGKASAN KEUANGAN', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([xmlCell('Indikator Keuangan', { style: 'hdrL', mergeAcross: 2 }), xmlCell('Nilai', { style: 'hdr' })], 24),
    ...finRows.map(([label, val, st], i) => {
      const alt = i % 2 === 1 && st === 'rp';
      const lblStyle = st === 'totRp' || st === 'rpGood' || st === 'rpBad' ? 'totLbl' : alt ? 'txtAlt' : 'txt';
      return xmlRow([xmlCell(label, { style: lblStyle, mergeAcross: 2 }), xmlCell(val, { type: 'Number', style: alt ? 'rpAlt' : st })], 22);
    }),
    xmlRow([], 10),
    xmlRow([xmlCell('2. TRANSAKSI & METODE PEMBAYARAN', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([xmlCell('Kategori', { style: 'hdrL', mergeAcross: 2 }), xmlCell('Jumlah / Nilai', { style: 'hdr' })], 24),
    ...methodRows.map(([label, val, st], i) => {
      const alt = i % 2 === 1;
      return xmlRow([
        xmlCell(label, { style: alt ? 'txtAlt' : 'txt', mergeAcross: 2 }),
        xmlCell(val, { type: 'Number', style: alt ? `${st}Alt` : st }),
      ]);
    }),
    xmlRow([], 10),
    xmlRow([xmlCell('3. TOP 5 PRODUK TERLARIS', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Nama Produk', { style: 'hdrL' }),
      xmlCell('Qty Terjual', { style: 'hdr' }),
      xmlCell('Total Omzet', { style: 'hdr' }),
    ], 24),
    topProdXml,
  ].join('');

  // --- SHEET 2: TRANSAKSI ---
  const completedTx = transactions.filter((t) => t.status !== 'void');
  const sumTxSub = completedTx.reduce((s, t) => s + (t.subtotal || 0), 0);
  const sumTxDisc = completedTx.reduce((s, t) => s + (t.discount_amount || 0), 0);
  const sumTxPpn = completedTx.reduce((s, t) => s + (t.ppn_amount || 0), 0);
  const sumTxTot = completedTx.reduce((s, t) => s + (t.total_amount || 0), 0);

  const txRowsXml = transactions.length
    ? transactions
        .map((t, idx) => {
          const alt = idx % 2 === 1;
          const isVoid = t.status === 'void';
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(t.invoice_no, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatDateTime(t.created_at), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(t.cashier_name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(t.payment_method, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(isVoid ? 'VOID' : 'SUKSES', { style: isVoid ? 'badgeBad' : 'badgeOk' }),
            xmlCell(t.subtotal || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(t.discount_amount || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(t.ppn_amount || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(t.total_amount || 0, { type: 'Number', style: isVoid ? 'rpBad' : alt ? 'rpAlt' : 'rp' }),
            xmlCell(isVoid ? `Void (${t.voided_by || 'Admin'}): ${t.void_reason || '-'}` : '-', { style: alt ? 'txtAlt' : 'txt' }),
          ]);
        })
        .join('') +
      xmlRow([
        xmlCell('TOTAL TRANSAKSI SUKSES (TIDAK TERMASUK VOID)', { style: 'totLbl', mergeAcross: 5 }),
        xmlCell(sumTxSub, { type: 'Number', style: 'totRp' }),
        xmlCell(sumTxDisc, { type: 'Number', style: 'totRp' }),
        xmlCell(sumTxPpn, { type: 'Number', style: 'totRp' }),
        xmlCell(sumTxTot, { type: 'Number', style: 'totRp' }),
        xmlCell(`${completedTx.length} sukses / ${transactions.length - completedTx.length} void`, { style: 'totLbl' }),
      ], 24)
    : xmlRow([xmlCell('Belum ada transaksi pada periode ini.', { style: 'empty', mergeAcross: 10 })], 26);

  const txBody = [
    xmlTitleBlock(storeName, 'DAFTAR TRANSAKSI', subtitle, 11),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('No. Struk', { style: 'hdr' }),
      xmlCell('Tanggal & Waktu', { style: 'hdr' }),
      xmlCell('Kasir', { style: 'hdrL' }),
      xmlCell('Metode', { style: 'hdr' }),
      xmlCell('Status', { style: 'hdr' }),
      xmlCell('Subtotal', { style: 'hdr' }),
      xmlCell('Diskon', { style: 'hdr' }),
      xmlCell('PPN 11%', { style: 'hdr' }),
      xmlCell('Total Bayar', { style: 'hdr' }),
      xmlCell('Catatan / Alasan Void', { style: 'hdrL' }),
    ], 26),
    txRowsXml,
  ].join('');

  // --- SHEET 3: PENGELUARAN ---
  const sumExp = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const expRowsXml = expenses.length
    ? expenses
        .map((e, idx) => {
          const alt = idx % 2 === 1;
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatDateTime(e.created_at), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.title, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(e.category, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.source, { style: e.source === 'Kas Laci' ? 'badgeWarn' : alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.actor_name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(e.amount || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(e.notes || '-', { style: alt ? 'txtAlt' : 'txt' }),
          ]);
        })
        .join('') +
      xmlRow([
        xmlCell('TOTAL PENGELUARAN', { style: 'totLbl', mergeAcross: 5 }),
        xmlCell(sumExp, { type: 'Number', style: 'totRp', formula: `=SUM(R[-${expenses.length}]C:R[-1]C)` }),
        xmlCell(`${expenses.length} catatan`, { style: 'totLbl' }),
      ], 24)
    : xmlRow([xmlCell('Belum ada pengeluaran pada periode ini.', { style: 'empty', mergeAcross: 7 })], 26);

  const expBody = [
    xmlTitleBlock(storeName, 'DAFTAR PENGELUARAN OPERASIONAL', subtitle, 8),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Tanggal & Waktu', { style: 'hdr' }),
      xmlCell('Keterangan', { style: 'hdrL' }),
      xmlCell('Kategori', { style: 'hdr' }),
      xmlCell('Sumber Dana', { style: 'hdr' }),
      xmlCell('Dicatat Oleh', { style: 'hdrL' }),
      xmlCell('Nominal', { style: 'hdr' }),
      xmlCell('Catatan', { style: 'hdrL' }),
    ], 26),
    expRowsXml,
  ].join('');

  // --- SHEET 4: SHIFT KASIR ---
  const shiftRowsXml = shifts.length
    ? shifts
        .map((s, idx) => {
          const alt = idx % 2 === 1;
          const isOpen = s.status === 'open';
          const varStyle = isOpen
            ? alt ? 'ctrAlt' : 'ctr'
            : s.variance === 0
              ? 'rpGood'
              : s.variance < 0
                ? 'rpBad'
                : 'rpWarn';
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.cashier_name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(isOpen ? 'AKTIF' : 'TUTUP', { style: isOpen ? 'badgeWarn' : 'badgeOk' }),
            xmlCell(formatDateTime(s.opened_at), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.closed_at ? formatDateTime(s.closed_at) : '-', { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.opening_cash || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.cash_sales || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.cash_expenses || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.expected_cash || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            isOpen ? xmlCell('-', { style: alt ? 'ctrAlt' : 'ctr' }) : xmlCell(s.actual_cash ?? 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            isOpen ? xmlCell('-', { style: varStyle }) : xmlCell(s.variance ?? 0, { type: 'Number', style: varStyle }),
            xmlCell(s.notes || '-', { style: alt ? 'txtAlt' : 'txt' }),
          ]);
        })
        .join('')
    : xmlRow([xmlCell('Belum ada riwayat shift kasir pada periode ini.', { style: 'empty', mergeAcross: 11 })], 26);

  const shiftBody = [
    xmlTitleBlock(storeName, 'REKAP SHIFT & SELISIH KAS LACI', subtitle, 12),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Kasir', { style: 'hdrL' }),
      xmlCell('Status', { style: 'hdr' }),
      xmlCell('Waktu Buka', { style: 'hdr' }),
      xmlCell('Waktu Tutup', { style: 'hdr' }),
      xmlCell('Kas Awal', { style: 'hdr' }),
      xmlCell('Jual Tunai', { style: 'hdr' }),
      xmlCell('Biaya Laci', { style: 'hdr' }),
      xmlCell('Ekspektasi', { style: 'hdr' }),
      xmlCell('Uang Fisik', { style: 'hdr' }),
      xmlCell('Selisih', { style: 'hdr' }),
      xmlCell('Catatan', { style: 'hdrL' }),
    ], 26),
    shiftRowsXml,
  ].join('');

  const sheets = [
    xmlWorksheet('Ringkasan', [42, 230, 95, 145], summaryBody, 0),
    xmlWorksheet('Transaksi', [36, 138, 128, 118, 76, 74, 102, 92, 92, 110, 190], txBody, 4),
    xmlWorksheet('Pengeluaran', [36, 128, 190, 118, 92, 118, 110, 180], expBody, 4),
    xmlWorksheet('Shift Kasir', [36, 118, 68, 128, 128, 100, 100, 100, 105, 105, 105, 175], shiftBody, 4),
  ].join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    buildWorkbookStyles(),
    sheets,
    '</Workbook>',
  ].join('\n');
}

export function downloadReportExcel(params) {
  const xml = buildExcelWorkbookXml(params);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan-${params.period || 'all'}-${stamp}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Structured A4 formal report DOM for native Print-to-PDF (Chrome/Edge/Android Print Manager).
export function buildReportPrintSheet({ storeInfo, period, report, transactions, expenses, shifts, actorName = 'Admin' }) {
  const storeName = storeInfo?.name || 'Toko Sumber Rezeki';
  const storeAddr = storeInfo?.address || '';
  const storePhone = storeInfo?.phone || '';

  const makeTable = (headers, rows) =>
    el(
      'table',
      { class: 'rpt-print-table num' },
      el('thead', null, el('tr', null, ...headers.map((h) => el('th', null, h)))),
      el(
        'tbody',
        null,
        ...(rows.length
          ? rows.map((r) => el('tr', null, ...r.map((cell) => el('td', null, cell))))
          : [el('tr', null, el('td', { colspan: String(headers.length), class: 'text-center' }, 'Tidak ada data pada periode ini.'))])
      )
    );

  return el(
    'article',
    { class: 'report-print-sheet' },
    el(
      'header',
      { class: 'rpt-print-head' },
      el(
        'div',
        { class: 'rpt-print-brand' },
        storeInfo?.logo ? el('img', { src: storeInfo.logo, alt: storeName, class: 'rpt-print-logo' }) : null,
        el(
          'div',
          null,
          el('h1', null, storeName),
          storeAddr || storePhone ? el('p', null, [storeAddr, storePhone ? `Telp: ${storePhone}` : ''].filter(Boolean).join(' · ')) : null
        )
      ),
      el(
        'div',
        { class: 'rpt-print-meta num' },
        el('strong', null, `Laporan Keuangan — ${getPeriodLabel(period)}`),
        el('span', null, `Dicetak: ${formatDateTime(new Date().toISOString())}`),
        el('span', null, `Oleh: ${actorName}`)
      )
    ),
    el(
      'section',
      { class: 'rpt-print-kpis num' },
      el('div', { class: 'rpt-kpi' }, el('span', null, `Omzet (${report.txCount} trx)`), el('strong', null, formatRupiah(report.grossSales))),
      el('div', { class: 'rpt-kpi' }, el('span', null, 'Laba Kotor (ex-HPP/PPN)'), el('strong', null, formatRupiah(report.grossProfit))),
      el('div', { class: 'rpt-kpi' }, el('span', null, 'Total Pengeluaran'), el('strong', null, formatRupiah(report.totalExpenses))),
      el('div', { class: 'rpt-kpi' }, el('span', null, 'Estimasi Laba Bersih'), el('strong', null, formatRupiah(report.netProfit)))
    ),
    el(
      'section',
      { class: 'rpt-print-section' },
      el('h2', null, 'Ringkasan Metode Pembayaran & Produk Terlaris'),
      makeTable(
        ['Metode Pembayaran', 'Total', 'Produk Terlaris', 'Terjual / Omzet'],
        [0, 1, 2, 3, 4]
          .filter((i) => i < 3 || report.topProducts[i])
          .map((i) => {
            const methods = ['Tunai', 'QRIS', 'Debit'];
            const m = methods[i] || '';
            const p = report.topProducts[i];
            return [
              m || '-',
              m ? formatRupiah(report.byMethod?.[m] || 0) : '-',
              p ? `${i + 1}. ${p.name}` : '-',
              p ? `${p.qty} pcs (${formatRupiah(p.revenue)})` : '-',
            ];
          })
      )
    ),
    el(
      'section',
      { class: 'rpt-print-section' },
      el('h2', null, 'Riwayat Shift & Selisih Kas Laci'),
      makeTable(
        ['Kasir', 'Waktu', 'Kas Awal', 'Ekspektasi', 'Fisik', 'Selisih'],
        shifts.slice(0, 30).map((s) => [
          s.cashier_name,
          s.status === 'open' ? `${formatDateTime(s.opened_at)} (Aktif)` : `${formatDateTime(s.opened_at)} – ${formatDateTime(s.closed_at)}`,
          formatRupiah(s.opening_cash || 0),
          formatRupiah(s.expected_cash || 0),
          s.actual_cash === null ? '-' : formatRupiah(s.actual_cash),
          s.variance === null ? '-' : s.variance === 0 ? 'PAS' : `${s.variance > 0 ? '+' : ''}${formatRupiah(s.variance)}`,
        ])
      )
    ),
    el(
      'section',
      { class: 'rpt-print-section' },
      el('h2', null, `Daftar Transaksi (${transactions.length})`),
      makeTable(
        ['No. Struk', 'Tanggal', 'Kasir', 'Metode', 'Status', 'Total'],
        transactions.slice(0, 100).map((t) => [
          t.invoice_no,
          formatDateTime(t.created_at),
          t.cashier_name,
          t.payment_method,
          t.status === 'void' ? 'VOID' : 'Sukses',
          formatRupiah(t.total_amount),
        ])
      )
    ),
    el(
      'section',
      { class: 'rpt-print-section' },
      el('h2', null, `Daftar Pengeluaran (${expenses.length})`),
      makeTable(
        ['Tanggal', 'Keterangan', 'Kategori', 'Sumber', 'Nominal'],
        expenses.slice(0, 100).map((e) => [
          formatDateTime(e.created_at),
          e.title,
          e.category,
          e.source,
          formatRupiah(e.amount),
        ])
      )
    )
  );
}

export function exportReportPdf(params) {
  const frame = document.getElementById('printFrame');
  if (!frame) return;
  clear(frame);
  frame.appendChild(buildReportPrintSheet(params));
  window.print();
}
