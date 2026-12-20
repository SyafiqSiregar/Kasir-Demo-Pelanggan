// Dedicated receipt module: structured visual thermal slip (58mm/80mm), real Code-39 SVG barcode,
// plain-text 32/48-col formatter (for WhatsApp copy & Fase 2 ESC/POS), and print preview modal.

import { clear, el, formatDateTime, formatRupiah } from './utils.js';
import { openModal, svgIcon, toast } from './ui.js';
import { getPrinterStatus, printThermalReceipt } from './printer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Standard Code-39 bar patterns (9 elements: alternating bar/space, 'w' = wide 3u, 'n' = narrow 1u).
const CODE39 = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn',
  'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn',
  'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn',
  'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn',
  'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
};

function createCode39Svg(rawText) {
  const clean = String(rawText || '')
    .toUpperCase()
    .replace(/[^0-9A-Z\-. ]/g, '');
  const encoded = `*${clean}*`;

  const bars = [];
  let x = 0;
  for (let c = 0; c < encoded.length; c++) {
    const pattern = CODE39[encoded[c]];
    if (!pattern) continue;
    for (let i = 0; i < pattern.length; i++) {
      const w = pattern[i] === 'w' ? 3 : 1;
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
    x += 1; // inter-character narrow gap
  }

  const totalW = Math.max(1, x - 1);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${totalW} 36`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'rcp-barcode');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Barcode nomor struk ${clean}`);

  for (const b of bars) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(b.x));
    rect.setAttribute('y', '0');
    rect.setAttribute('width', String(b.w));
    rect.setAttribute('height', '36');
    rect.setAttribute('fill', '#0F172A');
    svg.appendChild(rect);
  }
  return svg;
}

function normalizeStore(storeInput) {
  if (typeof storeInput === 'string') {
    return { name: storeInput || 'Toko Sumber Rezeki', address: 'Jl. Utama No. 1', phone: '', logo: '' };
  }
  return {
    name: storeInput?.name || 'Toko Sumber Rezeki',
    address: storeInput?.address || 'Jl. Utama No. 1',
    phone: storeInput?.phone || '',
    logo: storeInput?.logo || '',
  };
}

// Structured DOM builder for both on-screen preview and thermal @media print.
export function buildReceiptSheet(tx, storeInput, paperSize = '58') {
  const store = normalizeStore(storeInput);
  const isVoid = tx.status === 'void';
  const totalQty = tx.items.reduce((sum, i) => sum + i.qty, 0);

  const metaRows = [
    ['No. Struk', tx.invoice_no],
    ['Tanggal', formatDateTime(tx.created_at)],
    ['Kasir', tx.cashier_name],
    ['Metode', tx.payment_method],
  ];

  const discLabel =
    tx.discount_type === '%' && tx.discount_value > 0
      ? `Diskon (${tx.discount_value}%)`
      : 'Diskon';

  const summaryRows = [
    el('div', { class: 'rcp-sum-row' }, el('span', null, 'Subtotal'), el('span', { class: 'val' }, formatRupiah(tx.subtotal))),
  ];
  if (tx.discount_amount > 0) {
    summaryRows.push(
      el(
        'div',
        { class: 'rcp-sum-row is-discount' },
        el('span', null, tx.discount_approved_by ? `${discLabel} · Acc ${tx.discount_approved_by}` : discLabel),
        el('span', { class: 'val' }, `-${formatRupiah(tx.discount_amount)}`)
      )
    );
  }
  if (tx.ppn_active) {
    summaryRows.push(
      el('div', { class: 'rcp-sum-row' }, el('span', null, 'PPN 11%'), el('span', { class: 'val' }, formatRupiah(tx.ppn_amount)))
    );
  }

  return el(
    'article',
    { class: `receipt-sheet ${paperSize === '80' ? 'size-80' : ''}`, 'aria-label': `Struk ${tx.invoice_no}` },
    el(
      'header',
      { class: 'rcp-header' },
      store.logo
        ? el('div', { class: 'rcp-logo has-logo' }, el('img', { src: store.logo, alt: store.name, class: 'rcp-logo-img' }))
        : el('div', { class: 'rcp-logo' }, svgIcon('cart', 'icon-sm')),
      el('h4', { class: 'rcp-store-name' }, store.name),
      store.address ? el('div', { class: 'rcp-store-meta' }, store.address) : null,
      store.phone ? el('div', { class: 'rcp-store-meta' }, `Telp: ${store.phone}`) : null,
      el(
        'span',
        { class: `rcp-stamp ${isVoid ? 'is-void' : ''}` },
        svgIcon(isVoid ? 'ban' : 'check', 'icon-sm'),
        isVoid ? 'Dibatalkan (Void)' : 'Lunas'
      )
    ),
    el('hr', { class: 'rcp-rule' }),
    el(
      'div',
      { class: 'rcp-meta' },
      ...metaRows.map(([k, v]) =>
        el('div', { class: 'rcp-meta-row' }, el('span', { class: 'rcp-meta-k' }, k), el('span', { class: 'rcp-meta-v' }, v))
      )
    ),
    el('hr', { class: 'rcp-rule' }),
    el(
      'div',
      { class: 'rcp-items' },
      ...tx.items.map((item) =>
        el(
          'div',
          { class: 'rcp-item' },
          el('div', { class: 'rcp-item-name' }, item.name),
          el(
            'div',
            { class: 'rcp-item-detail' },
            el('span', { class: 'rcp-item-qty' }, `${item.qty} × ${formatRupiah(item.price)}`),
            el('span', { class: 'rcp-item-sub' }, formatRupiah(item.lineTotal))
          )
        )
      ),
      el('div', { class: 'rcp-item-count' }, `${tx.items.length} jenis · ${totalQty} item`)
    ),
    el('hr', { class: 'rcp-rule' }),
    el('div', { class: 'rcp-totals' }, ...summaryRows),
    el(
      'div',
      { class: 'rcp-grand' },
      el('span', { class: 'rcp-grand-lbl' }, 'Total'),
      el('span', { class: 'rcp-grand-val' }, formatRupiah(tx.total_amount))
    ),
    el(
      'div',
      { class: 'rcp-pay-block' },
      el(
        'div',
        { class: 'rcp-sum-row' },
        el('span', null, `Dibayar (${tx.payment_method})`),
        el('span', { class: 'val' }, formatRupiah(tx.paid_amount))
      ),
      el(
        'div',
        { class: 'rcp-sum-row rcp-change-row' },
        el('span', null, 'Kembalian'),
        el('span', { class: 'val' }, formatRupiah(tx.change_amount))
      )
    ),
    isVoid
      ? el(
          'div',
          { class: 'rcp-void-box' },
          el('strong', null, `Transaksi Dibatalkan oleh ${tx.voided_by || 'Admin'}`),
          `Alasan: ${tx.void_reason || '-'}`
        )
      : null,
    el('hr', { class: 'rcp-rule' }),
    el(
      'footer',
      { class: 'rcp-footer' },
      el(
        'div',
        { class: 'rcp-barcode-wrap' },
        createCode39Svg(tx.invoice_no),
        el('span', { class: 'rcp-barcode-text' }, tx.invoice_no)
      ),
      el('div', { class: 'rcp-thanks' }, 'Terima kasih telah berbelanja'),
      el('p', { class: 'rcp-policy' }, 'Simpan struk ini sebagai bukti pembayaran yang sah.')
    )
  );
}

// Plain-text 58mm (32 cols) / 80mm (48 cols) formatter for ESC/POS Bluetooth & WhatsApp copy.
export function formatReceiptText(tx, storeInput = 'Toko Sumber Rezeki', paperSize = '58') {
  const store = normalizeStore(storeInput);
  const width = paperSize === '80' ? 48 : 32;
  const dash = '-'.repeat(width);
  const dbl = '='.repeat(width);
  const center = (s) => {
    const str = String(s).slice(0, width);
    const pad = Math.max(0, Math.floor((width - str.length) / 2));
    return ' '.repeat(pad) + str;
  };
  const lr = (left, right) => {
    const l = String(left);
    const r = String(right);
    const gap = Math.max(1, width - l.length - r.length);
    return l.slice(0, Math.max(1, width - r.length - 1)) + ' '.repeat(gap) + r;
  };

  const rows = [
    center(store.name.toUpperCase()),
    store.address ? center(store.address) : null,
    store.phone ? center(`Telp: ${store.phone}`) : null,
    tx.status === 'void' ? center('[ TRANSAKSI DIBATALKAN ]') : center('[ LUNAS ]'),
    dash,
    lr('No. Struk', tx.invoice_no),
    lr('Tanggal', formatDateTime(tx.created_at)),
    lr('Kasir', tx.cashier_name),
    lr('Metode', tx.payment_method),
    dash,
  ].filter(Boolean);

  for (const item of tx.items) {
    rows.push(item.name);
    rows.push(lr(` ${item.qty} x ${formatRupiah(item.price)}`, formatRupiah(item.lineTotal)));
  }

  rows.push(dash);
  rows.push(lr('Subtotal', formatRupiah(tx.subtotal)));
  if (tx.discount_amount > 0) rows.push(lr('Diskon', `-${formatRupiah(tx.discount_amount)}`));
  if (tx.ppn_active) rows.push(lr('PPN 11%', formatRupiah(tx.ppn_amount)));
  rows.push(dbl);
  rows.push(lr('TOTAL', formatRupiah(tx.total_amount)));
  rows.push(dbl);
  rows.push(lr(`Bayar (${tx.payment_method})`, formatRupiah(tx.paid_amount)));
  rows.push(lr('Kembalian', formatRupiah(tx.change_amount)));
  if (tx.status === 'void') {
    rows.push(dash);
    rows.push(`VOID oleh ${tx.voided_by || 'Admin'}: ${tx.void_reason || '-'}`);
  }
  rows.push(dash);
  rows.push(center('Terima kasih telah berbelanja'));
  return rows.join('\n');
}

export function openReceiptModal(tx, storeInput = 'Toko Sumber Rezeki') {
  let paperSize = localStorage.getItem('pos_paper_size') === '80' ? '80' : '58';
  const stage = el('div', { class: 'receipt-stage' });

  const sizeBtns = ['58', '80'].map((sz) =>
    el(
      'button',
      {
        type: 'button',
        class: 'seg-btn num',
        'aria-pressed': String(sz === paperSize),
        dataset: { size: sz },
        onClick: () => {
          paperSize = sz;
          localStorage.setItem('pos_paper_size', sz);
          for (const b of sizeBtns) b.setAttribute('aria-pressed', String(b.dataset.size === sz));
          renderSheet();
        },
      },
      `${sz}mm`
    )
  );

  function renderSheet() {
    clear(stage);
    stage.appendChild(buildReceiptSheet(tx, storeInput, paperSize));
  }
  renderSheet();

  const closeBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Tutup');
  const copyBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary',
      onClick: async () => {
        const text = formatReceiptText(tx, storeInput, paperSize);
        try {
          await navigator.clipboard.writeText(text);
          toast('Teks struk disalin ke clipboard.', 'success');
        } catch {
          toast('Gagal menyalin teks struk.', 'error');
        }
      },
    },
    svgIcon('copy', 'icon-sm'),
    'Salin'
  );
  const btBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary',
      onClick: async () => {
        btBtn.disabled = true;
        try {
          await printThermalReceipt(tx, storeInput, paperSize);
          toast('Struk dikirim ke printer thermal Bluetooth.', 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          btBtn.disabled = false;
        }
      },
    },
    svgIcon('bluetooth', 'icon-sm'),
    getPrinterStatus().connected ? 'Thermal BT' : 'Cetak BT'
  );
  const printBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary rcp-print-primary',
      onClick: () => {
        const frame = document.getElementById('printFrame');
        if (frame) {
          clear(frame);
          frame.appendChild(buildReceiptSheet(tx, storeInput, paperSize));
        }
        window.print();
      },
    },
    svgIcon('printer', 'icon-sm'),
    'Cetak'
  );

  const controls = el(
    'div',
    { class: 'receipt-controls' },
    el('span', { class: 'receipt-controls-label' }, 'Ukuran Kertas Thermal'),
    el('div', { class: 'segmented receipt-size-switch', role: 'group', 'aria-label': 'Pilih ukuran kertas struk' }, ...sizeBtns)
  );

  const { dlg, close } = openModal({
    title: 'Struk Pembayaran',
    bodyNodes: [controls, stage],
    footerNodes: [closeBtn, copyBtn, btBtn, printBtn],
  });
  const foot = dlg.querySelector('.modal-foot');
  if (foot) foot.classList.add('receipt-modal-foot');

  closeBtn.addEventListener('click', () => close());
}
