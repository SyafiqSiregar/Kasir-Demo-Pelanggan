// Halaman Menu / Barang & Stok: mendukung Mode Resto (stok opsional + switch cepat Tersedia/Habis) & Mode Toko (stok angka).

import { adjustStock, deleteProduct, getActiveProducts, getMeta, saveProduct, toggleProductAvailable } from '../db.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatRupiah, resizeImageFile } from '../utils.js';
import { openModal, svgIcon, toast } from '../ui.js';

const PRODUCT_CATEGORIES = ['Paket', 'Ayam Goreng', 'Makanan', 'Minuman', 'Tambahan', 'Sembako', 'Lainnya'];

export function mountStok(host) {
  let products = [];
  let stockEnabled = false;
  let query = '';

  const admin = isAdmin();
  const searchInput = el('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Cari nama, SKU, atau kategori...',
    'aria-label': 'Cari menu atau produk',
  });
  const addBtn = admin
    ? el('button', { type: 'button', class: 'btn btn-primary', onClick: () => openProductModal(null) }, svgIcon('plus', 'icon-sm'), 'Tambah Menu')
    : el('span', { class: 'badge badge-muted' }, svgIcon('lock', 'icon-sm'), 'Kasir: Hanya Ubah Tersedia/Habis');

  const summaryStrip = el('div', { class: 'summary-strip' });
  const listSurface = el('div', { class: 'list-surface' });

  const page = el(
    'section',
    { class: 'page-scroll', 'aria-label': 'Barang dan stok' },
    el('div', { class: 'toolbar' }, el('div', { class: 'search-wrap' }, svgIcon('search'), searchInput), addBtn),
    summaryStrip,
    listSurface
  );

  clear(host);
  host.appendChild(page);

  function render() {
    const q = query.trim().toLowerCase();
    const filtered = products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );

    const trackedList = products.filter((p) => stockEnabled && p.trackStock !== false);
    const availableCount = products.filter((p) => p.available !== false && (!stockEnabled || p.trackStock === false || p.stock > 0)).length;
    const outCount = products.length - availableCount;
    const lowCount = trackedList.filter((p) => p.stock > 0 && p.stock <= 5).length;
    const totalUnits = trackedList.reduce((a, p) => a + p.stock, 0);

    clear(summaryStrip);
    if (stockEnabled) {
      summaryStrip.append(
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Total Produk Aktif'), el('span', { class: 'val num' }, String(products.length))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Unit Stok Dilacak'), el('span', { class: 'val num' }, totalUnits.toLocaleString('id-ID'))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Stok Menipis (≤5)'), el('span', { class: `val num ${lowCount ? 'text-warning' : ''}` }, String(lowCount))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Habis'), el('span', { class: `val num ${outCount ? 'text-danger' : ''}` }, String(outCount)))
      );
    } else {
      summaryStrip.append(
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Total Menu Aktif'), el('span', { class: 'val num' }, String(products.length))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Tersedia'), el('span', { class: 'val num text-success' }, String(availableCount))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Ditandai Habis'), el('span', { class: `val num ${outCount ? 'text-danger' : ''}` }, String(outCount))),
        el('div', { class: 'stat-tile' }, el('span', { class: 'lbl' }, 'Manajemen Stok'), el('span', { class: 'val' }, 'Mode Resto'))
      );
    }

    clear(listSurface);
    if (!filtered.length) {
      listSurface.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('box'),
          el('h3', null, 'Belum ada data menu'),
          el('p', null, admin ? 'Tambahkan menu pertama untuk mulai berjualan.' : 'Tidak ada menu cocok dengan pencarian.')
        )
      );
      return;
    }

    for (const p of filtered) {
      const tracked = stockEnabled && p.trackStock !== false;
      const isAvailable = p.available !== false;
      const statusBadge = !isAvailable
        ? el('span', { class: 'badge badge-danger' }, 'Habis')
        : !tracked
          ? el('span', { class: 'badge badge-success' }, 'Tersedia')
          : p.stock <= 0
            ? el('span', { class: 'badge badge-danger num' }, 'Stok Habis')
            : p.stock <= 5
              ? el('span', { class: 'badge badge-warning num' }, `Stok ${p.stock}`)
              : el('span', { class: 'badge badge-success num' }, `Stok ${p.stock}`);

      const availBtn = el(
        'button',
        {
          type: 'button',
          class: isAvailable ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm',
          onClick: async () => {
            try {
              const updated = await toggleProductAvailable(p.id, getUser());
              await load();
              toast(`"${updated.name}" ditandai ${updated.available ? 'Tersedia' : 'Habis'}.`, 'success');
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
        isAvailable ? 'Tandai Habis' : 'Aktifkan Lagi'
      );

      const actions = el(
        'div',
        { class: 'data-row-actions' },
        availBtn,
        admin && tracked
          ? el(
              'button',
              { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openAdjustModal(p) },
              svgIcon('sliders', 'icon-sm'),
              'Stok'
            )
          : null,
        admin
          ? el(
              'button',
              { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openProductModal(p) },
              svgIcon('edit', 'icon-sm'),
              'Edit'
            )
          : null,
        admin
          ? el(
              'button',
              {
                type: 'button',
                class: 'btn btn-danger-soft btn-sm',
                'aria-label': `Hapus ${p.name}`,
                onClick: () => confirmDelete(p),
              },
              svgIcon('trash', 'icon-sm')
            )
          : null
      );

      listSurface.appendChild(
        el(
          'div',
          { class: 'data-row' },
          el(
            'div',
            { class: 'data-row-main' },
            el('div', { class: 'data-row-title' }, p.name, el('span', { class: 'badge badge-muted' }, p.category), statusBadge),
            el(
              'div',
              { class: 'data-row-sub num' },
              `${p.sku} · Jual ${formatRupiah(p.price)}${admin ? ` · Modal ${formatRupiah(p.buyPrice || 0)}` : ''}`
            )
          ),
          actions
        )
      );
    }
  }

  function openProductModal(existing) {
    let imgData = existing?.img || '';
    let trackStock = existing ? existing.trackStock !== false : stockEnabled;
    const nameIn = el('input', { type: 'text', class: 'input', value: existing?.name || '', placeholder: 'Contoh: Ayam Goreng Krispi Dada' });
    const skuIn = el('input', { type: 'text', class: 'input num', value: existing?.sku || '', placeholder: 'Contoh: AYM-003' });
    const catIn = el(
      'select',
      { class: 'select' },
      ...PRODUCT_CATEGORIES.map((c) =>
        el('option', { value: c, selected: (existing?.category || 'Ayam Goreng') === c }, c)
      )
    );
    const priceIn = el('input', { type: 'number', min: '0', class: 'input num', value: existing ? String(existing.price) : '' });
    const buyIn = el('input', { type: 'number', min: '0', class: 'input num', value: existing ? String(existing.buyPrice || 0) : '0' });
    const stockIn = el('input', {
      type: 'number',
      min: '0',
      class: 'input num',
      value: existing ? String(existing.stock || 0) : '0',
      disabled: Boolean(existing && existing.trackStock !== false),
    });
    const stockField = el(
      'div',
      { class: 'field', hidden: !trackStock },
      el('label', { class: 'field-label' }, existing && existing.trackStock !== false ? 'Stok Saat Ini (ubah lewat tombol Stok)' : 'Stok Awal'),
      stockIn
    );
    const trackSw = el('button', {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': String(trackStock),
      'aria-label': 'Lacak jumlah stok untuk produk ini',
      onClick: () => {
        trackStock = !trackStock;
        trackSw.setAttribute('aria-checked', String(trackStock));
        stockField.hidden = !trackStock;
      },
    });

    const photoPreview = el('div', { class: 'photo-preview' }, imgData ? el('img', { src: imgData, alt: 'Preview' }) : svgIcon('box'));
    const fileIn = el('input', { type: 'file', accept: 'image/*', class: 'input file-input-compact' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        imgData = await resizeImageFile(f);
        clear(photoPreview);
        photoPreview.appendChild(el('img', { src: imgData, alt: 'Preview' }));
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Produk');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: existing ? 'Edit Produk' : 'Tambah Produk Baru',
      bodyNodes: [
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nama Produk'), nameIn),
        el(
          'div',
          { class: 'form-grid-2' },
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Kode SKU'), skuIn),
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Kategori'), catIn)
        ),
        el(
          'div',
          { class: 'form-grid-2' },
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Harga Jual (Rp)'), priceIn),
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Harga Modal (Rp)'), buyIn)
        ),
        el(
          'div',
          { class: 'settings-row' },
          el('div', null, el('span', { class: 'field-label' }, 'Lacak Jumlah Stok (opsional)'), el('div', { class: 'field-hint' }, 'Matikan untuk menu olahan resto; nyalakan untuk barang kemasan/toko.')),
          trackSw
        ),
        stockField,
        el(
          'div',
          { class: 'field' },
          el('label', { class: 'field-label' }, 'Foto Produk (opsional, dikompres offline)'),
          el('div', { class: 'photo-row' }, photoPreview, fileIn)
        ),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });

    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      saveBtn.disabled = true;
      try {
        await saveProduct(
          {
            id: existing?.id,
            name: nameIn.value,
            sku: skuIn.value,
            category: catIn.value,
            price: priceIn.value,
            buyPrice: buyIn.value,
            trackStock,
            stock: existing && existing.trackStock !== false ? existing.stock : stockIn.value,
            img: imgData,
          },
          getUser()
        );
        close();
        await load();
        toast(existing ? 'Produk diperbarui.' : 'Produk baru ditambahkan.', 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => nameIn.focus(), 40);
  }

  function openAdjustModal(prod) {
    const modeSel = el(
      'select',
      { class: 'select' },
      el('option', { value: 'add' }, 'Tambah Stok (Restok)'),
      el('option', { value: 'sub' }, 'Kurangi Stok (Rusak / Hilang)')
    );
    const qtyIn = el('input', { type: 'number', min: '1', value: '1', class: 'input num' });
    const reasonIn = el('textarea', { class: 'textarea', placeholder: 'Contoh: Belanja supplier / barang kadaluarsa' });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });

    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Penyesuaian');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: `Penyesuaian Stok — ${prod.name}`,
      bodyNodes: [
        el('div', { class: 'badge badge-primary num' }, `Stok saat ini: ${prod.stock}`),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Tipe Penyesuaian'), modeSel),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Jumlah Unit'), qtyIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alasan (dicatat di Audit Log)'), reasonIn),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });

    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      const amt = Math.floor(Number(qtyIn.value) || 0);
      if (amt <= 0) {
        errText.textContent = 'Jumlah unit harus lebih dari 0.';
        errText.hidden = false;
        return;
      }
      const delta = modeSel.value === 'add' ? amt : -amt;
      saveBtn.disabled = true;
      try {
        await adjustStock(prod.id, delta, reasonIn.value, getUser());
        close();
        await load();
        toast('Stok berhasil diperbarui.', 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => qtyIn.focus(), 40);
  }

  function confirmDelete(prod) {
    const yesBtn = el('button', { type: 'button', class: 'btn btn-danger' }, 'Nonaktifkan');
    const noBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
    const { close } = openModal({
      title: 'Nonaktifkan Produk?',
      bodyNodes: [
        el(
          'p',
          null,
          `Produk "${prod.name}" (${prod.sku}) akan disembunyikan dari katalog kasir. Riwayat transaksi lama tetap aman.`
        ),
      ],
      footerNodes: [noBtn, yesBtn],
    });
    noBtn.addEventListener('click', () => close());
    yesBtn.addEventListener('click', async () => {
      try {
        await deleteProduct(prod.id, getUser());
        close();
        await load();
        toast('Produk dinonaktifkan.', 'success');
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
    const [list, meta] = await Promise.all([getActiveProducts(), getMeta('store')]);
    products = list;
    stockEnabled = Boolean(meta?.stockEnabled);
    render();
  }
  load();
  return {};
}
