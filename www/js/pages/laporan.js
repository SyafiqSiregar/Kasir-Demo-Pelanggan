// Halaman Laporan (khusus Admin): Omzet, Laba Kotor/Bersih, grafik SVG 100% offline, top produk, dan rekap selisih shift.

import { getActiveExpenses, getMeta, getShifts, getTransactions, logAudit } from '../db.js';
import { calculateReport } from '../calc.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatDateTime, formatRupiah } from '../utils.js';
import { svgIcon, toast } from '../ui.js';
import { showShiftRecapModal } from '../shift-ui.js';
import { downloadReportExcel, exportReportPdf, getPeriodLabel } from '../report-export.js?v=3';

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildDailySvgChart(dailySales) {
  if (!dailySales.length) {
    return el(
      'div',
      { class: 'empty-state' },
      svgIcon('chart'),
      el('h3', null, 'Belum ada data grafik'),
      el('p', null, 'Grafik omzet harian muncul otomatis setelah ada transaksi sukses pada periode ini.')
    );
  }

  const maxVal = Math.max(...dailySales.map((d) => d.total), 1);
  const w = 640;
  const h = 210;
  const padL = 16;
  const padR = 16;
  const padT = 26;
  const padB = 34;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const slot = chartW / dailySales.length;
  const barW = Math.min(44, Math.max(14, slot * 0.56));

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('class', 'sales-chart-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Grafik omzet penjualan harian');

  // Baseline + mid guide line
  for (const ratio of [0, 0.5, 1]) {
    const y = padT + chartH * (1 - ratio);
    const gridLine = document.createElementNS(SVG_NS, 'line');
    gridLine.setAttribute('x1', String(padL));
    gridLine.setAttribute('x2', String(w - padR));
    gridLine.setAttribute('y1', String(y));
    gridLine.setAttribute('y2', String(y));
    gridLine.setAttribute('class', 'chart-grid-line');
    svg.appendChild(gridLine);
  }

  dailySales.forEach((d, idx) => {
    const barH = Math.max(4, Math.round((d.total / maxVal) * chartH));
    const cx = padL + slot * idx + slot / 2;
    const x = cx - barW / 2;
    const y = padT + chartH - barH;

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(barW));
    rect.setAttribute('height', String(barH));
    rect.setAttribute('rx', '6');
    rect.setAttribute('class', 'chart-bar');
    svg.appendChild(rect);

    const shortAmt = d.total >= 1000000 ? `${(d.total / 1000000).toFixed(1)}jt` : `${Math.round(d.total / 1000)}rb`;
    const valTxt = document.createElementNS(SVG_NS, 'text');
    valTxt.setAttribute('x', String(cx));
    valTxt.setAttribute('y', String(y - 6));
    valTxt.setAttribute('text-anchor', 'middle');
    valTxt.setAttribute('class', 'chart-val-lbl');
    valTxt.textContent = shortAmt;
    svg.appendChild(valTxt);

    const dayLbl = document.createElementNS(SVG_NS, 'text');
    dayLbl.setAttribute('x', String(cx));
    dayLbl.setAttribute('y', String(h - 10));
    dayLbl.setAttribute('text-anchor', 'middle');
    dayLbl.setAttribute('class', 'chart-axis-lbl');
    dayLbl.textContent = d.date.slice(5); // MM-DD
    svg.appendChild(dayLbl);
  });

  return svg;
}

function getStartDateForPeriod(period) {
  const now = new Date();
  if (period === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  if (period === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  if (period === '30d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 29);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  return null;
}

export function mountLaporan(host) {
  if (!isAdmin()) {
    clear(host);
    host.appendChild(
      el(
        'section',
        { class: 'page-scroll' },
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('lock'),
          el('h3', null, 'Akses Khusus Admin'),
          el('p', null, 'Laporan omzet, laba bersih, dan selisih shift hanya dapat dilihat oleh akun Admin / Pemilik.')
        )
      )
    );
    return {};
  }

  let transactions = [];
  let expenses = [];
  let shifts = [];
  let storeInfo = { name: 'Toko Sumber Rezeki', address: '', phone: '' };
  let period = '7d';
  let lastView = null;

  const periodRow = el(
    'div',
    { class: 'chip-row', role: 'group', 'aria-label': 'Filter periode laporan' },
    ...[
      ['today', 'Hari Ini'],
      ['7d', '7 Hari'],
      ['30d', '30 Hari'],
      ['all', 'Semua'],
    ].map(([val, label]) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          dataset: { period: val },
          onClick: () => {
            period = val;
            render();
          },
        },
        label
      )
    )
  );

  const excelBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary btn-sm',
      onClick: async () => {
        if (!lastView) return;
        downloadReportExcel(lastView);
        await logAudit({
          action: 'REPORT_EXPORT',
          actor: getUser(),
          detail: `Ekspor laporan Excel (${getPeriodLabel(period)})`,
        });
        toast('Laporan Excel (.xls) berhasil diunduh.', 'success');
      },
    },
    svgIcon('download', 'icon-sm'),
    'Export Excel'
  );

  const pdfBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onClick: async () => {
        if (!lastView) return;
        await logAudit({
          action: 'REPORT_EXPORT',
          actor: getUser(),
          detail: `Ekspor laporan PDF (${getPeriodLabel(period)})`,
        });
        exportReportPdf(lastView);
      },
    },
    svgIcon('printer', 'icon-sm'),
    'Export PDF'
  );

  const reportBar = el(
    'div',
    { class: 'report-toolbar' },
    periodRow,
    el('div', { class: 'data-row-actions' }, excelBtn, pdfBtn)
  );

  const brandHeader = el('div', { class: 'report-brand-strip' });
  const kpiStrip = el('div', { class: 'summary-strip' });
  const chartCard = el('div', { class: 'report-card' });
  const splitGrid = el('div', { class: 'report-grid-2' });
  const shiftsCard = el('div', { class: 'report-card' });

  const page = el(
    'section',
    { class: 'page-scroll', 'aria-label': 'Laporan keuangan dan shift' },
    brandHeader,
    reportBar,
    kpiStrip,
    chartCard,
    splitGrid,
    shiftsCard
  );

  clear(host);
  host.appendChild(page);

  function render() {
    periodRow.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.period === period));
    });

    const startISO = getStartDateForPeriod(period);
    const filteredTx = startISO ? transactions.filter((t) => t.created_at >= startISO) : transactions;
    const filteredExp = startISO ? expenses.filter((e) => e.created_at >= startISO) : expenses;
    const filteredShifts = startISO ? shifts.filter((s) => s.opened_at >= startISO) : shifts;

    const rpt = calculateReport({ transactions: filteredTx, expenses: filteredExp });
    lastView = {
      storeInfo,
      period,
      report: rpt,
      transactions: filteredTx,
      expenses: filteredExp,
      shifts: filteredShifts,
      actorName: getUser()?.name || 'Admin',
    };

    clear(brandHeader);
    brandHeader.append(
      storeInfo.logo
        ? el('div', { class: 'brand-icon has-logo' }, el('img', { src: storeInfo.logo, alt: storeInfo.name, class: 'brand-logo-img' }))
        : el('div', { class: 'brand-icon' }, svgIcon('chart')),
      el(
        'div',
        { class: 'report-brand-copy' },
        el('strong', null, storeInfo.name || 'Toko Sumber Rezeki'),
        el('span', null, `${[storeInfo.address, storeInfo.phone ? `Telp: ${storeInfo.phone}` : ''].filter(Boolean).join(' · ') || 'Ringkasan Laporan Keuangan'} · ${getPeriodLabel(period)}`)
      )
    );

    clear(kpiStrip);
    kpiStrip.append(
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, `Omzet (${rpt.txCount} trx)`), el('span', { class: 'val num' }, formatRupiah(rpt.grossSales))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Laba Kotor (ex-HPP & PPN)'), el('span', { class: 'val num' }, formatRupiah(rpt.grossProfit))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Total Pengeluaran'), el('span', { class: 'val num text-danger' }, formatRupiah(rpt.totalExpenses))),
      el(
        'div',
        { class: 'stat-tile' },
        el('span', { class: 'lbl' }, 'Laba Bersih (est.)'),
        el('span', { class: `val num ${rpt.netProfit < 0 ? 'text-danger' : 'text-success'}` }, formatRupiah(rpt.netProfit))
      )
    );

    clear(chartCard);
    chartCard.append(
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Grafik Omzet Harian'),
        el('span', { class: 'badge badge-muted num' }, `${rpt.voidCount} void · Diskon ${formatRupiah(rpt.totalDiscount)}`)
      ),
      buildDailySvgChart(rpt.dailySales)
    );

    // Payment method breakdown + Top 5 products
    const methodRows = ['Tunai', 'QRIS', 'Debit'].map((m) =>
      el('div', { class: 'data-row' }, el('span', null, m), el('strong', { class: 'num' }, formatRupiah(rpt.byMethod[m] || 0)))
    );
    const methodCard = el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Metode Pembayaran')),
      el('div', { class: 'list-surface' }, ...methodRows)
    );

    const topRows = rpt.topProducts.length
      ? rpt.topProducts.map((p, idx) =>
          el(
            'div',
            { class: 'data-row' },
            el('div', { class: 'data-row-main' }, el('strong', null, `${idx + 1}. ${p.name}`), el('span', { class: 'data-row-sub num' }, `${p.qty} terjual`)),
            el('strong', { class: 'num' }, formatRupiah(p.revenue))
          )
        )
      : [el('div', { class: 'empty-state' }, el('p', null, 'Belum ada penjualan produk pada periode ini.'))];

    const topCard = el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Produk Terlaris')),
      el('div', { class: 'list-surface' }, ...topRows)
    );

    clear(splitGrid);
    splitGrid.append(methodCard, topCard);

    // Shift variance audit table
    const shiftRows = filteredShifts.length
      ? filteredShifts.slice(0, 20).map((s) => {
          const isOpen = s.status === 'open';
          const badgeClass = isOpen
            ? 'badge-primary'
            : s.variance === 0
              ? 'badge-success'
              : s.variance < 0
                ? 'badge-danger'
                : 'badge-warning';
          const badgeLabel = isOpen
            ? 'AKTIF'
            : s.variance === 0
              ? 'PAS'
              : `Selisih ${s.variance > 0 ? '+' : ''}${formatRupiah(s.variance)}`;

          return el(
            'div',
            { class: 'data-row' },
            el(
              'div',
              { class: 'data-row-main' },
              el('div', { class: 'data-row-title' }, s.cashier_name, el('span', { class: `badge ${badgeClass} num` }, badgeLabel)),
              el(
                'div',
                { class: 'data-row-sub num' },
                isOpen
                  ? `Dibuka ${formatDateTime(s.opened_at)} · Kas awal ${formatRupiah(s.opening_cash)}`
                  : `${formatDateTime(s.opened_at)} – ${formatDateTime(s.closed_at)} · Fisik ${formatRupiah(s.actual_cash)} / Ekspektasi ${formatRupiah(s.expected_cash)}`
              )
            ),
            !isOpen
              ? el(
                  'button',
                  { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => showShiftRecapModal(s) },
                  'Detail'
                )
              : null
          );
        })
      : [el('div', { class: 'empty-state' }, el('p', null, 'Belum ada riwayat shift kasir pada periode ini.'))];

    clear(shiftsCard);
    shiftsCard.append(
      el('div', { class: 'report-card-head' }, el('h3', null, 'Riwayat Shift & Selisih Kas Laci')),
      el('div', { class: 'list-surface' }, ...shiftRows)
    );
  }

  async function load() {
    let meta;
    [transactions, expenses, shifts, meta] = await Promise.all([
      getTransactions(),
      getActiveExpenses(),
      getShifts(),
      getMeta('store'),
    ]);
    if (meta?.name) storeInfo = meta;
    render();
  }
  load();
  return {};
}
