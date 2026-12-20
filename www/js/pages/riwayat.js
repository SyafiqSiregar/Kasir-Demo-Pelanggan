// Halaman Riwayat Transaksi (Void wajib PIN Admin + alasan -> stok balik) & tab Audit Log khusus Admin.

import { getAuditLogs, getMeta, getTransactions, voidTransaction } from '../db.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatDateTime, formatRupiah } from '../utils.js';
import { requestAdminApproval, svgIcon, toast } from '../ui.js';
import { openReceiptModal } from '../receipt.js';

export function mountRiwayat(host, initialTab = 'tx') {
  let transactions = [];
  let audits = [];
  let storeInfo = { name: 'Toko Sumber Rezeki', address: 'Jl. Utama No. 1', phone: '' };
  let activeTab = initialTab === 'audit' && isAdmin() ? 'audit' : 'tx';
  let statusFilter = 'all';
  let query = '';

  const searchInput = el('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Cari nomor struk, kasir, atau produk...',
    'aria-label': 'Cari riwayat',
  });

  const tabBar = isAdmin()
    ? el(
        'div',
        { class: 'segmented tab-narrow' },
        el('button', { type: 'button', class: 'seg-btn', dataset: { tab: 'tx' } }, 'Transaksi'),
        el('button', { type: 'button', class: 'seg-btn', dataset: { tab: 'audit' } }, svgIcon('shield', 'icon-sm'), 'Audit Log')
      )
    : null;

  const filterRow = el(
    'div',
    { class: 'chip-row' },
    ...[
      ['all', 'Semua'],
      ['completed', 'Sukses'],
      ['void', 'Dibatalkan (Void)'],
    ].map(([val, label]) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          dataset: { status: val },
          onClick: () => {
            statusFilter = val;
            render();
          },
        },
        label
      )
    )
  );

  const summaryStrip = el('div', { class: 'summary-strip' });
  const listSurface = el('div', { class: 'list-surface' });

  const page = el(
    'section',
    { class: 'page-scroll', 'aria-label': 'Riwayat transaksi' },
    tabBar,
    el('div', { class: 'toolbar' }, el('div', { class: 'search-wrap' }, svgIcon('search'), searchInput)),
    filterRow,
    summaryStrip,
    listSurface
  );

  clear(host);
  host.appendChild(page);

  if (tabBar) {
    tabBar.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        render();
      });
    });
  }

  function render() {
    if (tabBar) {
      tabBar.querySelectorAll('button').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.tab === activeTab));
      });
    }
    filterRow.hidden = activeTab !== 'tx';
    summaryStrip.hidden = activeTab !== 'tx';

    if (activeTab === 'audit') {
      renderAudit();
      return;
    }

    filterRow.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.status === statusFilter));
    });

    const completed = transactions.filter((t) => t.status === 'completed');
    const voided = transactions.filter((t) => t.status === 'void');
    const gross = completed.reduce((acc, t) => acc + t.total_amount, 0);
    const pendingSync = transactions.filter((t) => t.sync_status === 'pending').length;

    clear(summaryStrip);
    summaryStrip.append(
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Omzet Sukses'), el('span', { class: 'val num' }, formatRupiah(gross))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Transaksi Sukses'), el('span', { class: 'val num' }, String(completed.length))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Void / Batal'), el('span', { class: `val num ${voided.length ? 'text-danger' : ''}` }, String(voided.length))),
      el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Antrean Sync'), el('span', { class: 'val num' }, String(pendingSync)))
    );

    const q = query.trim().toLowerCase();
    const filtered = transactions.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.invoice_no.toLowerCase().includes(q) ||
        t.cashier_name.toLowerCase().includes(q) ||
        t.payment_method.toLowerCase().includes(q) ||
        t.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });

    clear(listSurface);
    if (!filtered.length) {
      listSurface.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('receipt'),
          el('h3', null, 'Belum ada transaksi'),
          el('p', null, 'Transaksi yang diselesaikan di halaman Kasir akan muncul di sini.')
        )
      );
      return;
    }

    for (const tx of filtered) {
      const isVoid = tx.status === 'void';
      const itemSummary = tx.items.map((i) => `${i.name} x${i.qty}`).join(', ');
      listSurface.appendChild(
        el(
          'div',
          { class: 'data-row' },
          el(
            'div',
            { class: 'data-row-main' },
            el(
              'div',
              { class: 'data-row-title num' },
              tx.invoice_no,
              el('span', { class: `badge ${isVoid ? 'badge-danger' : 'badge-success'}` }, isVoid ? 'VOID' : tx.payment_method),
              el('span', { class: 'badge badge-primary num' }, formatRupiah(tx.total_amount))
            ),
            el(
              'div',
              { class: 'data-row-sub' },
              `${formatDateTime(tx.created_at)} · Kasir: ${tx.cashier_name} · ${itemSummary}`
            ),
            isVoid
              ? el('div', { class: 'field-error' }, `Dibatalkan oleh ${tx.voided_by}: ${tx.void_reason}`)
              : null
          ),
          el(
            'div',
            { class: 'data-row-actions' },
            el(
              'button',
              { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openReceiptModal(tx, storeInfo) },
              svgIcon('printer', 'icon-sm'),
              'Struk'
            ),
            !isVoid
              ? el(
                  'button',
                  { type: 'button', class: 'btn btn-danger-soft btn-sm', onClick: () => handleVoid(tx) },
                  svgIcon('ban', 'icon-sm'),
                  'Void'
                )
              : null
          )
        )
      );
    }
  }

  function renderAudit() {
    const q = query.trim().toLowerCase();
    const filtered = audits.filter(
      (a) =>
        !q ||
        a.action.toLowerCase().includes(q) ||
        a.actor_name.toLowerCase().includes(q) ||
        a.detail.toLowerCase().includes(q)
    );

    clear(listSurface);
    if (!filtered.length) {
      listSurface.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('shield'),
          el('h3', null, 'Audit log kosong'),
          el('p', null, 'Semua aktivitas sensitif (login, void, edit harga/stok, diskon besar) dicatat di sini.')
        )
      );
      return;
    }

    for (const log of filtered) {
      const warn = ['LOGIN_FAILED', 'LOGIN_LOCKED', 'ADMIN_PIN_FAILED', 'TX_VOID', 'DISCOUNT_OVERRIDE', 'PRODUCT_DELETE'].includes(log.action);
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
              el('span', { class: `badge ${warn ? 'badge-warning' : 'badge-muted'}` }, log.action),
              el('span', null, `${log.actor_name} (${log.actor_role})`)
            ),
            el('div', { class: 'data-row-sub' }, `${formatDateTime(log.created_at)} · ${log.detail}`)
          )
        )
      );
    }
  }

  async function handleVoid(tx) {
    const approval = await requestAdminApproval({
      title: `Void Transaksi ${tx.invoice_no}`,
      subtitle: `Total ${formatRupiah(tx.total_amount)}. Stok semua item akan dikembalikan otomatis dan dicatat di Audit Log.`,
      requireReason: true,
    });
    if (!approval) return;

    try {
      await voidTransaction(tx.id, approval.reason, approval.admin, getUser());
      await load();
      toast(`Transaksi ${tx.invoice_no} dibatalkan & stok dikembalikan.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    render();
  });

  async function load() {
    transactions = await getTransactions();
    if (isAdmin()) audits = await getAuditLogs(200);
    const store = await getMeta('store');
    if (store?.name) storeInfo = store;
    render();
  }
  load();
  return {};
}
