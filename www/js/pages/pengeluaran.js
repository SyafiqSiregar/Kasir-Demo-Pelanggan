// Halaman Pengeluaran: catat biaya operasional (Kas Laci otomatis memotong ekspektasi kas shift aktif; Non-Tunai tidak).

import { addExpense, deleteExpense, getActiveExpenses, getOpenShift } from '../db.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatDateTime, formatRupiah, parseRupiah } from '../utils.js';
import { openModal, svgIcon, toast } from '../ui.js';

const EXPENSE_CATEGORIES = ['Belanja Bahan', 'Kemasan / Plastik', 'Listrik & Air', 'Gaji / Upah', 'Operasional', 'Lainnya'];

export function mountPengeluaran(host) {
  let expenses = [];
  let sourceFilter = 'all';
  let query = '';
  const admin = isAdmin();

  const searchInput = el('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Cari keterangan atau kategori pengeluaran...',
    'aria-label': 'Cari pengeluaran',
  });
  const addBtn = el(
    'button',
    { type: 'button', class: 'btn btn-primary', onClick: openAddModal },
    svgIcon('plus', 'icon-sm'),
    'Catat Pengeluaran'
  );
  const filterRow = el(
    'div',
    { class: 'chip-row' },
    ...[
      ['all', 'Semua'],
      ['Kas Laci', 'Kas Laci'],
      ['Non-Tunai', 'Non-Tunai'],
    ].map(([val, lbl]) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          dataset: { source: val },
          onClick: () => {
            sourceFilter = val;
            render();
          },
        },
        lbl
      )
    )
  );
  const summaryStrip = el('div', { class: 'summary-strip' });
  const listSurface = el('div', { class: 'list-surface' });

  const page = el(
    'section',
    { class: 'page-scroll', 'aria-label': 'Pengeluaran operasional' },
    el('div', { class: 'toolbar' }, el('div', { class: 'search-wrap' }, svgIcon('search'), searchInput), addBtn),
    filterRow,
    summaryStrip,
    listSurface
  );

  clear(host);
  host.appendChild(page);

  function render() {
    filterRow.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.source === sourceFilter));
    });

    const totalAll = expenses.reduce((s, e) => s + e.amount, 0);
    const totalDrawer = expenses.filter((e) => e.source === 'Kas Laci').reduce((s, e) => s + e.amount, 0);
    const totalNonCash = totalAll - totalDrawer;

    clear(summaryStrip);
    summaryStrip.append(
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Total Pengeluaran'), el('span', { class: 'val num' }, formatRupiah(totalAll))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Dari Kas Laci'), el('span', { class: 'val num' }, formatRupiah(totalDrawer))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Non-Tunai / Bank'), el('span', { class: 'val num' }, formatRupiah(totalNonCash))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Jumlah Catatan'), el('span', { class: 'val num' }, String(expenses.length)))
    );

    const q = query.trim().toLowerCase();
    const filtered = expenses.filter((e) => {
      if (sourceFilter !== 'all' && e.source !== sourceFilter) return false;
      if (!q) return true;
      return e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || e.actor_name.toLowerCase().includes(q);
    });

    clear(listSurface);
    if (!filtered.length) {
      listSurface.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('wallet'),
          el('h3', null, 'Belum ada pengeluaran'),
          el('p', null, 'Catat biaya operasional seperti belanja bahan, es batu, plastik, atau listrik di sini.')
        )
      );
      return;
    }

    for (const exp of filtered) {
      listSurface.appendChild(
        el(
          'div',
          { class: 'data-row' },
          el(
            'div',
            { class: 'data-row-main' },
            el(
              'div',
              { class: 'data-row-title' },
              exp.title,
              el('span', { class: 'badge badge-muted' }, exp.category),
              el('span', { class: `badge ${exp.source === 'Kas Laci' ? 'badge-warning' : 'badge-primary'}` }, exp.source)
            ),
            el(
              'div',
              { class: 'data-row-sub' },
              `${formatDateTime(exp.created_at)} · Dicatat oleh ${exp.actor_name}${exp.notes ? ` · ${exp.notes}` : ''}`
            )
          ),
          el(
            'div',
            { class: 'data-row-actions' },
            el('strong', { class: 'num text-danger' }, `-${formatRupiah(exp.amount)}`),
            admin
              ? el(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-danger-soft btn-sm',
                    'aria-label': `Hapus pengeluaran ${exp.title}`,
                    onClick: () => confirmDelete(exp),
                  },
                  svgIcon('trash', 'icon-sm')
                )
              : null
          )
        )
      );
    }
  }

  async function openAddModal() {
    const activeShift = await getOpenShift();
    let amount = 0;

    const titleIn = el('input', { type: 'text', class: 'input', placeholder: 'Contoh: Beli es batu & plastik' });
    const catSel = el('select', { class: 'select' }, ...EXPENSE_CATEGORIES.map((c) => el('option', { value: c }, c)));
    const sourceSel = el(
      'select',
      { class: 'select' },
      el('option', { value: 'Kas Laci' }, 'Kas Laci (potong kas shift)'),
      el('option', { value: 'Non-Tunai' }, 'Non-Tunai / Bank')
    );
    const amtIn = el('input', { type: 'text', inputmode: 'numeric', class: 'input num', placeholder: 'Rp 0' });
    amtIn.addEventListener('input', () => {
      amount = parseRupiah(amtIn.value);
      amtIn.value = amount ? formatRupiah(amount) : '';
    });
    const notesIn = el('textarea', { class: 'textarea', placeholder: 'Catatan tambahan (opsional)' });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });

    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Pengeluaran');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: 'Catat Pengeluaran',
      bodyNodes: [
        activeShift
          ? el('div', { class: 'badge badge-primary' }, `Terhubung ke Shift aktif: ${activeShift.cashier_name}`)
          : el('p', { class: 'field-hint' }, 'Tidak ada shift aktif saat ini. Pengeluaran tetap dicatat ke laporan.'),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Keterangan'), titleIn),
        el(
          'div',
          { class: 'form-grid-2' },
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Kategori'), catSel),
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Sumber Dana'), sourceSel)
        ),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nominal (Rp)'), amtIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Catatan'), notesIn),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });

    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      saveBtn.disabled = true;
      try {
        await addExpense(
          {
            title: titleIn.value,
            category: catSel.value,
            amount,
            source: sourceSel.value,
            notes: notesIn.value,
            shiftId: activeShift?.id || null,
          },
          getUser()
        );
        close();
        await load();
        toast('Pengeluaran berhasil dicatat.', 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => titleIn.focus(), 40);
  }

  function confirmDelete(exp) {
    const yesBtn = el('button', { type: 'button', class: 'btn btn-danger' }, 'Hapus');
    const noBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
    const { close } = openModal({
      title: 'Hapus Pengeluaran?',
      bodyNodes: [el('p', null, `Hapus catatan "${exp.title}" sebesar ${formatRupiah(exp.amount)}? Aksi ini tercatat di Audit Log.`)],
      footerNodes: [noBtn, yesBtn],
    });
    noBtn.addEventListener('click', () => close());
    yesBtn.addEventListener('click', async () => {
      try {
        await deleteExpense(exp.id, getUser());
        close();
        await load();
        toast('Pengeluaran dihapus.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    render();
  });

  async function load() {
    expenses = await getActiveExpenses();
    render();
  }
  load();
  return {};
}
