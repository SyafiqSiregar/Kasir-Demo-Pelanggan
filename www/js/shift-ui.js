// Shift Kasir workflow: Buka Shift (kas awal) & Tutup Shift (Blind Cash Count -> anti-kecurangan).

import { closeShift, getOpenShift, openShift } from './db.js';
import { getUser } from './auth.js';
import { el, formatDateTime, formatRupiah, parseRupiah } from './utils.js';
import { openModal, svgIcon, toast } from './ui.js';

export function openStartShiftModal(onChanged) {
  let amount = 0;
  const input = el('input', {
    type: 'text',
    inputmode: 'numeric',
    class: 'input num',
    placeholder: 'Contoh: Rp 200.000',
    value: 'Rp 0',
    'aria-label': 'Modal kas awal laci',
  });
  input.addEventListener('input', () => {
    amount = parseRupiah(input.value);
    input.value = amount ? formatRupiah(amount) : '';
  });

  const quick = [0, 100000, 200000, 500000].map((v) =>
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-sm num',
        onClick: () => {
          amount = v;
          input.value = formatRupiah(v);
        },
      },
      v === 0 ? 'Rp 0' : formatRupiah(v)
    )
  );

  const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const submitBtn = el('button', { type: 'button', class: 'btn btn-primary' }, svgIcon('clock', 'icon-sm'), 'Buka Shift');

  const { close } = openModal({
    title: 'Buka Shift Kasir',
    bodyNodes: [
      el('p', { class: 'field-hint' }, 'Hitung uang modal awal di laci kasir sebelum mulai melayani transaksi.'),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Kas Awal Laci'), input, el('div', { class: 'quick-cash-grid' }, ...quick)),
      errText,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener('click', () => close());
  submitBtn.addEventListener('click', async () => {
    errText.hidden = true;
    submitBtn.disabled = true;
    try {
      const shift = await openShift(amount, getUser());
      close();
      toast(`Shift dibuka (kas awal ${formatRupiah(shift.opening_cash)}).`, 'success');
      if (onChanged) onChanged(shift);
    } catch (err) {
      errText.textContent = err.message;
      errText.hidden = false;
      submitBtn.disabled = false;
    }
  });
  setTimeout(() => input.focus(), 40);
}

export async function openCloseShiftModal(onChanged) {
  const shift = await getOpenShift();
  if (!shift) {
    toast('Tidak ada shift aktif.', 'error');
    return;
  }

  let actual = 0;
  const actualIn = el('input', {
    type: 'text',
    inputmode: 'numeric',
    class: 'input num',
    placeholder: 'Masukkan total uang fisik di laci',
    'aria-label': 'Total uang fisik laci',
  });
  actualIn.addEventListener('input', () => {
    actual = parseRupiah(actualIn.value);
    actualIn.value = actual ? formatRupiah(actual) : '';
  });

  const notesIn = el('textarea', {
    class: 'textarea',
    placeholder: 'Catatan shift (opsional, misal pecahan kecil atau alasan selisih)',
  });
  const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const submitBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Tutup & Rekap Shift');

  const { close } = openModal({
    title: 'Tutup Shift (Blind Cash Count)',
    bodyNodes: [
      el('div', { class: 'badge badge-primary' }, `Kasir: ${shift.cashier_name} · Dibuka ${formatDateTime(shift.opened_at)}`),
      el('p', { class: 'field-hint' }, 'Hitung seluruh uang tunai fisik di laci terlebih dulu. Ekspektasi sistem baru ditampilkan setelah shift ditutup agar hasil objektif.'),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Total Uang Fisik di Laci (Rp)'), actualIn),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Catatan'), notesIn),
      errText,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener('click', () => close());
  submitBtn.addEventListener('click', async () => {
    errText.hidden = true;
    if (!actualIn.value.trim()) {
      errText.textContent = 'Masukkan nominal uang fisik hasil hitung laci (isi 0 jika kosong).';
      errText.hidden = false;
      actualIn.focus();
      return;
    }
    submitBtn.disabled = true;
    try {
      const closed = await closeShift(shift.id, actual, notesIn.value, getUser());
      close();
      showShiftRecapModal(closed);
      if (onChanged) onChanged(null);
    } catch (err) {
      errText.textContent = err.message;
      errText.hidden = false;
      submitBtn.disabled = false;
    }
  });
  setTimeout(() => actualIn.focus(), 40);
}

export function showShiftRecapModal(shift) {
  const varianceClass = shift.variance === 0 ? 'badge-success' : shift.variance < 0 ? 'badge-danger' : 'badge-warning';
  const varianceText =
    shift.variance === 0
      ? 'PAS (Rp 0)'
      : `${shift.variance > 0 ? 'Lebih +' : 'Kurang '}${formatRupiah(shift.variance)}`;

  const rows = [
    ['Kasir', shift.cashier_name],
    ['Waktu', `${formatDateTime(shift.opened_at)} – ${formatDateTime(shift.closed_at)}`],
    ['Transaksi Sukses / Void', `${shift.tx_count} sukses · ${shift.void_count} void`],
    ['Kas Awal Laci', formatRupiah(shift.opening_cash)],
    ['Penjualan Tunai', formatRupiah(shift.cash_sales)],
    ['Penjualan Non-Tunai (QRIS/Debit)', formatRupiah(shift.non_cash_sales)],
    ['Pengeluaran Kas Laci', `-${formatRupiah(shift.cash_expenses)}`],
    ['Ekspektasi Kas Laci', formatRupiah(shift.expected_cash)],
    ['Uang Fisik Disetor', formatRupiah(shift.actual_cash)],
  ];

  const closeBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Selesai');
  const { close } = openModal({
    title: 'Rekap Penutupan Shift',
    bodyNodes: [
      el('div', { class: 'row-inline' }, el('span', { class: 'field-label' }, 'Status Selisih:'), el('span', { class: `badge ${varianceClass} num` }, varianceText)),
      el(
        'div',
        { class: 'list-surface' },
        ...rows.map(([k, v]) =>
          el('div', { class: 'data-row' }, el('span', { class: 'data-row-sub' }, k), el('strong', { class: 'num' }, v))
        )
      ),
      shift.notes ? el('p', { class: 'field-hint' }, `Catatan: ${shift.notes}`) : null,
    ].filter(Boolean),
    footerNodes: [closeBtn],
  });
  closeBtn.addEventListener('click', () => close());
}
