// Halaman Kasir: katalog offline, keranjang responsif (panel kanan / mobile sheet), diskon + batas kasir, PPN, pembayaran + kembalian + struk.

import { createTransaction, getActiveProducts, getMeta, getOpenShift } from '../db.js';
import { calculateCart, calculatePayment, KASIR_MAX_DISC_PCT, KASIR_MAX_DISC_RP } from '../calc.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatRupiah, parseRupiah } from '../utils.js';
import { categoryIconName, openModal, requestAdminApproval, svgIcon, toast } from '../ui.js';
import { openReceiptModal } from '../receipt.js';
import { openCloseShiftModal, openStartShiftModal } from '../shift-ui.js';

export function mountKasir(host) {
  let products = [];
  let cart = [];
  let currentCategory = 'Semua';
  let searchQuery = '';
  let discountType = '%';
  let discountValue = 0;
  let ppnActive = true;
  let paymentMethod = 'Tunai';
  let sheetOpen = false;
  let storeInfo = { name: 'Toko Sumber Rezeki', address: 'Jl. Utama No. 1', phone: '', stockEnabled: false };
  let activeShift = null;

  const isTracked = (p) => Boolean(storeInfo.stockEnabled) && p.trackStock !== false;

  const shiftBanner = el('div', { class: 'shift-banner' });

  const searchInput = el('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Cari nama atau SKU produk (F2)',
    autocomplete: 'off',
    'aria-label': 'Cari produk',
  });
  const chipRow = el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Filter kategori' });
  const productGrid = el('div', { class: 'product-grid' });
  const catalogSection = el(
    'section',
    { class: 'pos-catalog', 'aria-label': 'Katalog produk' },
    shiftBanner,
    el('div', { class: 'search-wrap' }, svgIcon('search'), searchInput),
    chipRow,
    el('div', { class: 'product-scroll' }, productGrid)
  );

  // Cart Panel (also serves as bottom sheet on mobile)
  const cartCountBadge = el('span', { class: 'badge badge-primary num' }, '0 Item');
  const closeSheetBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-icon mobile-only',
      'aria-label': 'Tutup keranjang',
      onClick: () => setSheet(false),
    },
    svgIcon('x')
  );
  const cartList = el('div', { class: 'cart-list' });

  const subtotalVal = el('span', { class: 'calc-val num' }, 'Rp 0');
  const discTypeSel = el(
    'select',
    { class: 'select', 'aria-label': 'Jenis diskon' },
    el('option', { value: '%' }, '%'),
    el('option', { value: 'Rp' }, 'Rp')
  );
  const discInput = el('input', {
    type: 'number',
    min: '0',
    step: '1',
    value: '0',
    class: 'input num',
    'aria-label': 'Nilai diskon',
  });
  const discHint = el('div', { class: 'field-hint', hidden: true });
  const ppnVal = el('span', { class: 'calc-val num' }, 'Rp 0');
  const ppnSwitch = el('button', {
    type: 'button',
    class: 'switch',
    role: 'switch',
    'aria-checked': 'true',
    'aria-label': 'Aktifkan PPN 11%',
  });
  const totalAmt = el('span', { class: 'amt num' }, 'Rp 0');

  const pmButtons = ['Tunai', 'QRIS', 'Debit'].map((method) => {
    const icon = method === 'Tunai' ? 'cash' : method === 'QRIS' ? 'qr' : 'card';
    return el(
      'button',
      {
        type: 'button',
        class: 'seg-btn',
        'aria-pressed': String(method === paymentMethod),
        dataset: { method },
        onClick: () => {
          paymentMethod = method;
          updatePaymentMethodUI();
        },
      },
      svgIcon(icon, 'icon-sm'),
      method
    );
  });

  const btnClear = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-danger-soft btn-icon',
      'aria-label': 'Kosongkan keranjang',
      title: 'Kosongkan keranjang',
      onClick: () => {
        if (!cart.length) return;
        cart = [];
        discountValue = 0;
        discInput.value = '0';
        setSheet(false);
        renderCart();
        renderProducts();
      },
    },
    svgIcon('trash')
  );
  const btnPay = el(
    'button',
    { type: 'button', class: 'btn btn-primary', disabled: true, onClick: openCheckoutModal },
    'Bayar (F9)'
  );

  const cartPanel = el(
    'aside',
    { class: 'cart-panel', 'aria-label': 'Ringkasan pembayaran' },
    el(
      'div',
      { class: 'cart-head' },
      el('div', { class: 'row-inline' }, el('h3', null, 'Ringkasan'), cartCountBadge),
      closeSheetBtn
    ),
    cartList,
    el(
      'div',
      { class: 'cart-calc' },
      el('div', { class: 'calc-row' }, el('span', { class: 'muted' }, 'Subtotal'), subtotalVal),
      el(
        'div',
        { class: 'calc-row' },
        el('span', { class: 'muted' }, 'Diskon (F7)'),
        el('div', { class: 'disc-inline' }, discTypeSel, discInput)
      ),
      discHint,
      el(
        'div',
        { class: 'calc-row' },
        el('div', { class: 'ppn-row' }, ppnSwitch, el('span', { class: 'muted' }, 'PPN 11%')),
        ppnVal
      )
    ),
    el('div', { class: 'cart-total-box' }, el('span', { class: 'lbl' }, 'Total Bayar'), totalAmt),
    el(
      'div',
      { class: 'cart-pay-wrap' },
      el('div', { class: 'segmented', role: 'group', 'aria-label': 'Metode pembayaran' }, ...pmButtons),
      el('div', { class: 'cart-btn-row' }, btnClear, btnPay)
    )
  );

  const sheetBackdrop = el('div', {
    class: 'cart-sheet-backdrop',
    onClick: () => setSheet(false),
  });

  const mobileBarText = el('span', null, '0 Item');
  const mobileBarTotal = el('span', { class: 'num' }, 'Rp 0');
  const mobileCartBar = el(
    'button',
    {
      type: 'button',
      class: 'mobile-cart-bar',
      hidden: true,
      onClick: () => setSheet(true),
    },
    el('span', { class: 'row-inline' }, svgIcon('cart', 'icon-sm'), mobileBarText),
    mobileBarTotal
  );

  const root = el('div', { class: 'pos-layout' }, catalogSection, sheetBackdrop, cartPanel, mobileCartBar);
  clear(host);
  host.appendChild(root);

  function setSheet(open) {
    sheetOpen = open;
    cartPanel.classList.toggle('sheet-open', open);
    sheetBackdrop.classList.toggle('open', open);
  }

  function updatePaymentMethodUI() {
    for (const btn of pmButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.method === paymentMethod));
    }
  }

  function getCartQty(productId) {
    const found = cart.find((c) => c.id === productId);
    return found ? found.qty : 0;
  }

  function addToCart(product) {
    if (product.available === false) {
      toast(`Menu ${product.name} sedang habis.`, 'error');
      return;
    }
    const tracked = isTracked(product);
    if (tracked && product.stock <= 0) {
      toast(`Stok ${product.name} habis.`, 'error');
      return;
    }
    const existing = cart.find((c) => c.id === product.id);
    if (existing) {
      if (tracked && existing.qty >= product.stock) {
        toast(`Maksimal stok ${product.name} (${product.stock}).`, 'error');
        return;
      }
      existing.qty += 1;
    } else {
      cart.push({ id: product.id, sku: product.sku, name: product.name, price: product.price, qty: 1 });
    }
    renderCart();
    renderProducts();
  }

  function changeQty(productId, delta) {
    const idx = cart.findIndex((c) => c.id === productId);
    if (idx === -1) return;
    const prod = products.find((p) => p.id === productId);
    const nextQty = cart[idx].qty + delta;
    if (nextQty <= 0) {
      cart.splice(idx, 1);
    } else if (prod && isTracked(prod) && nextQty > prod.stock) {
      toast(`Stok ${prod.name} hanya tersisa ${prod.stock}.`, 'error');
      return;
    } else {
      cart[idx].qty = nextQty;
    }
    renderCart();
    renderProducts();
  }

  function renderCategories() {
    const cats = ['Semua', ...new Set(products.map((p) => p.category).filter(Boolean))];
    if (!cats.includes(currentCategory)) currentCategory = 'Semua';
    clear(chipRow);
    for (const cat of cats) {
      chipRow.appendChild(
        el(
          'button',
          {
            type: 'button',
            class: 'chip',
            'aria-pressed': String(cat === currentCategory),
            onClick: () => {
              currentCategory = cat;
              renderCategories();
              renderProducts();
            },
          },
          cat
        )
      );
    }
  }

  function renderProducts() {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      const catOk = currentCategory === 'Semua' || p.category === currentCategory;
      const qOk = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return catOk && qOk;
    });

    clear(productGrid);
    if (!list.length) {
      productGrid.appendChild(
        el(
          'div',
          { class: 'empty-state grid-span-full' },
          svgIcon('search'),
          el('h3', null, 'Produk tidak ditemukan'),
          el('p', null, q ? `Tidak ada produk cocok dengan "${searchQuery}".` : 'Belum ada produk di kategori ini.')
        )
      );
      return;
    }

    for (const p of list) {
      const inCart = getCartQty(p.id);
      const tracked = isTracked(p);
      const out = p.available === false || (tracked && p.stock <= 0);
      const low = !out && tracked && p.stock <= 5;
      const statusText = out ? 'Habis' : tracked ? `Stok: ${p.stock}` : 'Tersedia';
      const thumbContent = p.img
        ? el('img', { src: p.img, alt: p.name, loading: 'lazy' })
        : svgIcon(categoryIconName(p.category), 'icon-lg');

      const card = el(
        'button',
        {
          type: 'button',
          class: 'product-card',
          disabled: out,
          'aria-label': `${p.name}, ${formatRupiah(p.price)}, ${statusText}`,
          onClick: () => addToCart(p),
        },
        el(
          'div',
          { class: 'product-thumb' },
          thumbContent,
          inCart > 0 ? el('span', { class: 'in-cart-pill num' }, String(inCart)) : null,
          el('span', { class: 'cat-tag' }, p.category)
        ),
        el('div', { class: 'product-name' }, p.name),
        el('div', { class: 'product-sku num' }, p.sku),
        el(
          'div',
          { class: 'product-foot' },
          el(
            'div',
            null,
            el('div', { class: 'product-price num' }, formatRupiah(p.price)),
            el('div', { class: `product-stock num ${out ? 'out' : low ? 'low' : ''}` }, statusText)
          ),
          el('span', { class: 'add-pill', 'aria-hidden': 'true' }, svgIcon('plus', 'icon-sm'))
        )
      );
      productGrid.appendChild(card);
    }
  }

  function renderCart() {
    const totals = calculateCart({
      items: cart,
      discountType,
      discountValue,
      ppnActive,
    });

    cartCountBadge.textContent = `${totals.totalQty} Qty`;
    subtotalVal.textContent = formatRupiah(totals.subtotal);
    ppnVal.textContent = formatRupiah(totals.ppnAmount);
    totalAmt.textContent = formatRupiah(totals.total);
    btnPay.disabled = cart.length === 0;
    btnClear.disabled = cart.length === 0;

    if (totals.needsAdminApproval && !isAdmin()) {
      discHint.textContent = `Diskon > ${KASIR_MAX_DISC_PCT}% / ${formatRupiah(KASIR_MAX_DISC_RP)}: perlu PIN Admin saat bayar.`;
      discHint.hidden = false;
    } else {
      discHint.hidden = true;
    }

    mobileCartBar.hidden = cart.length === 0;
    mobileBarText.textContent = `${totals.totalQty} Item — Lihat Keranjang`;
    mobileBarTotal.textContent = formatRupiah(totals.total);

    clear(cartList);
    if (!cart.length) {
      cartList.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('cart'),
          el('h3', null, 'Keranjang kosong'),
          el('p', null, 'Pilih produk dari katalog untuk mulai transaksi.')
        )
      );
      return;
    }

    for (const item of cart) {
      cartList.appendChild(
        el(
          'div',
          { class: 'cart-row' },
          el(
            'div',
            { class: 'cart-row-top' },
            el('div', { class: 'cart-row-name' }, item.name),
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm btn-trash-sm',
                'aria-label': `Hapus ${item.name}`,
                onClick: () => {
                  cart = cart.filter((c) => c.id !== item.id);
                  renderCart();
                  renderProducts();
                },
              },
              svgIcon('trash', 'icon-sm')
            )
          ),
          el(
            'div',
            { class: 'cart-row-mid' },
            el(
              'div',
              null,
              el('div', { class: 'cart-unit num' }, `${formatRupiah(item.price)} x ${item.qty}`),
              el('div', { class: 'cart-line-total num' }, formatRupiah(item.price * item.qty))
            ),
            el(
              'div',
              { class: 'qty-stepper' },
              el(
                'button',
                {
                  type: 'button',
                  class: 'qty-btn',
                  'aria-label': `Kurangi ${item.name}`,
                  onClick: () => changeQty(item.id, -1),
                },
                svgIcon('minus', 'icon-sm')
              ),
              el('span', { class: 'qty-val num' }, String(item.qty)),
              el(
                'button',
                {
                  type: 'button',
                  class: 'qty-btn',
                  'aria-label': `Tambah ${item.name}`,
                  onClick: () => changeQty(item.id, 1),
                },
                svgIcon('plus', 'icon-sm')
              )
            )
          )
        )
      );
    }
  }

  function renderShiftBanner() {
    clear(shiftBanner);
    if (!activeShift) {
      shiftBanner.className = 'shift-banner is-closed';
      shiftBanner.append(
        el(
          'div',
          { class: 'shift-banner-copy' },
          svgIcon('alert', 'icon-sm'),
          el('span', null, 'Shift kasir belum dibuka. Buka shift dulu sebelum transaksi.')
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: () => openStartShiftModal(() => reloadProducts()),
          },
          'Buka Shift'
        )
      );
      return;
    }
    shiftBanner.className = 'shift-banner is-open';
    shiftBanner.append(
      el(
        'div',
        { class: 'shift-banner-copy num' },
        svgIcon('clock', 'icon-sm'),
        el('span', null, `Shift aktif: ${activeShift.cashier_name} · Kas awal ${formatRupiah(activeShift.opening_cash)}`)
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          onClick: () => openCloseShiftModal(() => reloadProducts()),
        },
        'Tutup Shift'
      )
    );
  }

  async function openCheckoutModal() {
    if (!cart.length) return;
    if (!activeShift) {
      toast('Buka shift kasir terlebih dulu sebelum menyelesaikan pembayaran.', 'error');
      openStartShiftModal(() => reloadProducts());
      return;
    }
    const totals = calculateCart({ items: cart, discountType, discountValue, ppnActive });
    let modalMethod = paymentMethod;
    let cashAmount = totals.total;

    const cashInput = el('input', {
      type: 'text',
      inputmode: 'numeric',
      class: 'input num',
      value: formatRupiah(cashAmount),
      placeholder: 'Rp 0',
      'aria-label': 'Jumlah uang diterima',
    });
    const changeBox = el('div', { class: 'change-box ok num' });
    const cashGroup = el('div', { class: 'field' });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });

    const quickValues = [
      { label: 'Uang Pas', val: totals.total },
      { label: 'Rp 50.000', val: 50000 },
      { label: 'Rp 100.000', val: 100000 },
      { label: 'Rp 200.000', val: 200000 },
    ];
    const quickGrid = el(
      'div',
      { class: 'quick-cash-grid' },
      ...quickValues.map((q) =>
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary btn-sm num',
            onClick: () => {
              cashAmount = q.val;
              cashInput.value = formatRupiah(q.val);
              updateChangeUI();
            },
          },
          q.label
        )
      )
    );

    cashGroup.append(
      el('label', { class: 'field-label' }, 'Uang Diterima (Tunai)'),
      cashInput,
      quickGrid,
      changeBox
    );

    const modalPmBtns = ['Tunai', 'QRIS', 'Debit'].map((m) =>
      el(
        'button',
        {
          type: 'button',
          class: 'seg-btn',
          'aria-pressed': String(m === modalMethod),
          dataset: { method: m },
          onClick: () => {
            modalMethod = m;
            paymentMethod = m;
            updatePaymentMethodUI();
            for (const b of modalPmBtns) b.setAttribute('aria-pressed', String(b.dataset.method === m));
            cashGroup.hidden = m !== 'Tunai';
            updateChangeUI();
          },
        },
        m
      )
    );
    cashGroup.hidden = modalMethod !== 'Tunai';

    const savePrintBtn = el('button', { type: 'button', class: 'btn btn-primary' }, svgIcon('printer', 'icon-sm'), 'Simpan & Struk');
    const saveOnlyBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Simpan Saja');

    function updateChangeUI() {
      errText.hidden = true;
      const pay = calculatePayment({ total: totals.total, paymentMethod: modalMethod, paidAmount: cashAmount });
      clear(changeBox);
      if (!pay.ok) {
        changeBox.className = 'change-box short num';
        changeBox.append(el('span', null, 'Kurang'), el('span', null, formatRupiah(pay.shortfall)));
        savePrintBtn.disabled = true;
        saveOnlyBtn.disabled = true;
      } else {
        changeBox.className = 'change-box ok num';
        changeBox.append(el('span', null, 'Kembalian'), el('span', null, formatRupiah(pay.changeAmount)));
        savePrintBtn.disabled = false;
        saveOnlyBtn.disabled = false;
      }
    }

    cashInput.addEventListener('input', () => {
      cashAmount = parseRupiah(cashInput.value);
      cashInput.value = cashAmount ? formatRupiah(cashAmount) : '';
      updateChangeUI();
    });
    updateChangeUI();

    const bodyNodes = [
      el(
        'div',
        { class: 'pay-summary-box' },
        el('span', { class: 'lbl' }, 'Total Pembayaran'),
        el('span', { class: 'val num' }, formatRupiah(totals.total))
      ),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Metode Pembayaran'), el('div', { class: 'segmented' }, ...modalPmBtns)),
      cashGroup,
      totals.needsAdminApproval && !isAdmin()
        ? el('div', { class: 'badge badge-warning' }, 'Diskon di atas batas kasir — akan diminta PIN Admin')
        : null,
      errText,
    ].filter(Boolean);

    const { close } = openModal({
      title: 'Konfirmasi Pembayaran',
      bodyNodes,
      footerNodes: [saveOnlyBtn, savePrintBtn],
    });

    async function finalize(showReceipt) {
      let approvedBy = null;
      if (totals.needsAdminApproval && !isAdmin()) {
        const res = await requestAdminApproval({
          title: 'Persetujuan Diskon Besar',
          subtitle: `Diskon ${formatRupiah(totals.discountAmount)} melebihi batas kasir. Masukkan PIN Admin untuk melanjutkan.`,
        });
        if (!res) return;
        approvedBy = res.admin;
      }

      savePrintBtn.disabled = true;
      saveOnlyBtn.disabled = true;
      try {
        const tx = await createTransaction(
          {
            items: cart,
            discountType,
            discountValue,
            ppnActive,
            paymentMethod: modalMethod,
            paidAmount: cashAmount,
            approvedBy,
            shiftId: activeShift?.id || null,
          },
          getUser()
        );
        close();
        cart = [];
        discountValue = 0;
        discInput.value = '0';
        setSheet(false);
        await reloadProducts();
        toast(`Transaksi ${tx.invoice_no} tersimpan.`, 'success');
        if (showReceipt) openReceiptModal(tx, storeInfo);
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        updateChangeUI();
      }
    }

    saveOnlyBtn.addEventListener('click', () => finalize(false));
    savePrintBtn.addEventListener('click', () => finalize(true));
  }

  // Bind controls
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderProducts();
  });
  discTypeSel.addEventListener('change', () => {
    discountType = discTypeSel.value;
    renderCart();
  });
  discInput.addEventListener('input', () => {
    discountValue = Math.max(0, Number(discInput.value) || 0);
    renderCart();
  });
  ppnSwitch.addEventListener('click', () => {
    ppnActive = !ppnActive;
    ppnSwitch.setAttribute('aria-checked', String(ppnActive));
    renderCart();
  });

  function onKeyDown(e) {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'F2') {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === 'F7') {
      e.preventDefault();
      discInput.focus();
      discInput.select();
    } else if (e.key === 'F9') {
      e.preventDefault();
      openCheckoutModal();
    } else if (e.key === 'Escape' && sheetOpen) {
      setSheet(false);
    }
  }
  window.addEventListener('keydown', onKeyDown);

  async function reloadProducts() {
    products = await getActiveProducts();
    activeShift = await getOpenShift();
    const store = await getMeta('store');
    if (store?.name) {
      storeInfo = store;
      if (cart.length === 0 && typeof store.ppnActive === 'boolean') {
        ppnActive = store.ppnActive;
        ppnSwitch.setAttribute('aria-checked', String(ppnActive));
      }
    }
    renderShiftBanner();
    renderCategories();
    renderProducts();
    renderCart();
  }

  reloadProducts();

  return {
    closeOverlay: () => {
      if (sheetOpen) {
        setSheet(false);
        return true;
      }
      return false;
    },
    destroy: () => window.removeEventListener('keydown', onKeyDown),
  };
}
