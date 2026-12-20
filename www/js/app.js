// App entry point: DB init, PIN login screen, responsive navigation, theme toggle, clock, Capacitor back-button handler.

import { getMeta, initDB } from './db.js';
import { getActiveUsers, getUser, initIdleMonitor, isAdmin, loginWithPin, logout } from './auth.js';
import { clear, el, formatClockWIB } from './utils.js';
import { openModal, svgIcon, toast } from './ui.js';
import { mountKasir } from './pages/kasir.js';
import { mountStok } from './pages/stok.js';
import { mountRiwayat } from './pages/riwayat.js';
import { mountPengeluaran } from './pages/pengeluaran.js';
import { mountLaporan } from './pages/laporan.js';
import { mountPengaturan } from './pages/pengaturan.js';

let storeTitle = 'Toko Sumber Rezeki';
let storeStockEnabled = false;
let storeLogo = '';

function buildBrandMark(extraClass = '') {
  if (storeLogo) {
    return el(
      'div',
      { class: `brand-icon has-logo ${extraClass}`.trim() },
      el('img', { src: storeLogo, alt: storeTitle, class: 'brand-logo-img' })
    );
  }
  return el('div', { class: `brand-icon ${extraClass}`.trim() }, svgIcon('cart'));
}

function getPageMeta(id) {
  const map = {
    kasir: { title: 'Kasir', sub: storeTitle },
    stok: { title: storeStockEnabled ? 'Barang & Stok' : 'Menu & Produk', sub: storeStockEnabled ? 'Kelola katalog dan jumlah stok' : 'Kelola daftar menu dan status tersedia' },
    riwayat: { title: isAdmin() ? 'Riwayat & Audit' : 'Riwayat Transaksi', sub: 'Daftar transaksi dan keamanan' },
    pengeluaran: { title: 'Pengeluaran', sub: 'Biaya operasional dan kas laci' },
    laporan: { title: 'Laporan', sub: 'Omzet, laba bersih, dan selisih shift' },
    pengaturan: { title: 'Pengaturan', sub: 'Printer thermal, toko, akun, dan backup' },
  };
  return map[id] || map.kasir;
}

let currentPage = 'kasir';
let activeController = null;
let sidebarCollapsed = false;
let clockInterval = null;

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('pos_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#16181D' : '#1E4D7B');
}

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  renderChrome();
}

function getInitials(name) {
  return String(name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
}

async function renderLogin(notice = '') {
  const loginEl = document.getElementById('loginScreen');
  const shellEl = document.getElementById('appShell');
  shellEl.hidden = true;
  loginEl.hidden = false;

  const users = await getActiveUsers();
  let selectedUsername = users.find((u) => u.role === 'kasir')?.username || users[0]?.username || 'kasir';
  let pin = '';

  const errEl = el('div', { class: 'field-error text-center', role: 'alert', hidden: !notice }, notice);
  const pinDots = el(
    'div',
    { class: 'pin-dots', 'aria-label': 'Status PIN' },
    ...Array.from({ length: 6 }, () => el('span', { class: 'pin-dot' }))
  );

  // Hidden-but-accessible PIN input so keyboard & password managers also work cleanly.
  const pinInput = el('input', {
    type: 'password',
    inputmode: 'numeric',
    maxlength: '6',
    autocomplete: 'current-password',
    class: 'input num pin-input',
    placeholder: 'Ketik atau sentuh PIN 6 digit',
    'aria-label': 'Masukkan PIN 6 digit',
  });

  const accountBtns = users.map((u) =>
    el(
      'button',
      {
        type: 'button',
        class: 'account-btn',
        'aria-pressed': String(u.username === selectedUsername),
        dataset: { username: u.username },
        onClick: () => {
          selectedUsername = u.username;
          for (const b of accountBtns) b.setAttribute('aria-pressed', String(b.dataset.username === selectedUsername));
          pin = '';
          syncPinUI();
        },
      },
      el('span', { class: 'account-btn-name' }, u.name),
      el('span', { class: 'account-btn-role' }, u.role === 'admin' ? 'Admin / Pemilik' : 'Kasir')
    )
  );

  function syncPinUI() {
    pinInput.value = pin;
    const dots = pinDots.children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('filled', i < pin.length);
    }
  }

  async function tryLogin() {
    if (pin.length < 4) {
      errEl.textContent = 'Masukkan PIN minimal 4 digit.';
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    try {
      await loginWithPin(selectedUsername, pin);
      pin = '';
      enterApp();
    } catch (err) {
      pin = '';
      syncPinUI();
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Hapus', '0', 'Masuk'];
  const pinPad = el(
    'div',
    { class: 'pin-pad' },
    ...keys.map((k) =>
      el(
        'button',
        {
          type: 'button',
          class: `pin-key num ${k.length > 1 ? 'pin-key-action' : ''}`,
          onClick: () => {
            errEl.hidden = true;
            if (k === 'Hapus') {
              pin = pin.slice(0, -1);
              syncPinUI();
            } else if (k === 'Masuk') {
              tryLogin();
            } else if (pin.length < 6) {
              pin += k;
              syncPinUI();
              if (pin.length === 6) tryLogin();
            }
          },
        },
        k
      )
    )
  );

  pinInput.addEventListener('input', () => {
    pin = pinInput.value.replace(/[^0-9]/g, '').slice(0, 6);
    syncPinUI();
  });
  pinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      tryLogin();
    }
  });

  const card = el(
    'div',
    { class: 'login-card' },
    el(
      'div',
      { class: 'login-brand' },
      buildBrandMark(),
      el('div', null, el('h1', null, storeTitle), el('p', null, 'Sistem Kasir Offline-First'))
    ),
    el('div', { class: 'field' }, el('span', { class: 'field-label' }, 'Pilih Akun'), el('div', { class: 'account-picker' }, ...accountBtns)),
    pinDots,
    pinInput,
    errEl,
    pinPad,
    el('p', { class: 'login-note' }, 'PIN Awal — Kasir: 111111 · Admin: 123456')
  );

  clear(loginEl);
  loginEl.appendChild(card);
}

function renderChrome() {
  const user = getUser();
  if (!user) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';

  // Left Sidebar (Tablet/Desktop)
  const sidebar = document.getElementById('sidebar');
  sidebar.classList.toggle('collapsed', sidebarCollapsed);
  clear(sidebar);

  const navItems = [
    { id: 'kasir', label: 'Kasir', icon: 'cart' },
    { id: 'stok', label: storeStockEnabled ? 'Barang & Stok' : 'Menu & Produk', icon: 'box' },
    { id: 'riwayat', label: isAdmin() ? 'Riwayat & Audit' : 'Riwayat', icon: 'receipt' },
    { id: 'pengeluaran', label: 'Pengeluaran', icon: 'wallet' },
    isAdmin() ? { id: 'laporan', label: 'Laporan', icon: 'chart' } : null,
    { id: 'pengaturan', label: 'Pengaturan', icon: 'settings' },
  ].filter(Boolean);

  sidebar.append(
    el(
      'div',
      { class: 'brand-row' },
      el(
        'div',
        { class: 'brand-mark' },
        buildBrandMark(),
        el('div', { class: 'brand-copy' }, el('h1', null, storeTitle), el('p', null, 'POS Offline'))
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon',
          'aria-label': sidebarCollapsed ? 'Lebarkan menu' : 'Ciutkan menu',
          onClick: () => {
            sidebarCollapsed = !sidebarCollapsed;
            renderChrome();
          },
        },
        svgIcon('chevronLeft', 'icon-sm')
      )
    ),
    el(
      'div',
      { class: 'nav-list' },
      ...navItems.map((item) =>
        el(
          'button',
          {
            type: 'button',
            class: 'nav-btn',
            'aria-current': item.id === currentPage ? 'page' : null,
            onClick: () => navigate(item.id),
          },
          svgIcon(item.icon),
          el('span', { class: 'nav-label' }, item.label)
        )
      )
    ),
    el(
      'div',
      { class: 'sidebar-foot' },
      el(
        'button',
        { type: 'button', class: 'nav-btn', onClick: toggleTheme },
        svgIcon(dark ? 'sun' : 'moon'),
        el('span', { class: 'nav-label' }, dark ? 'Mode Terang' : 'Mode Gelap')
      ),
      el(
        'button',
        { type: 'button', class: 'nav-btn nav-danger', onClick: () => logout('manual') },
        svgIcon('logout'),
        el('span', { class: 'nav-label' }, 'Kunci / Keluar')
      )
    )
  );

  // Topbar
  const topbar = document.getElementById('topbar');
  const meta = getPageMeta(currentPage);
  const clockNode = el('span', { id: 'clockVal', class: 'num' }, formatClockWIB());
  clear(topbar);
  topbar.append(
    el(
      'div',
      { class: 'topbar-brand-group' },
      storeLogo ? buildBrandMark('mobile-only topbar-logo') : null,
      el('div', { class: 'topbar-title-group' }, el('h2', null, meta.title), el('p', null, meta.sub))
    ),
    el(
      'div',
      { class: 'topbar-meta' },
      el('div', { class: 'meta-pill desktop-only' }, el('span', { class: 'dot' }), clockNode),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon mobile-only',
          'aria-label': dark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap',
          onClick: toggleTheme,
        },
        svgIcon(dark ? 'sun' : 'moon')
      ),
      el(
        'div',
        { class: 'user-chip', title: `${user.name} (${user.role})` },
        el('div', { class: 'user-avatar' }, getInitials(user.name)),
        el('div', { class: 'user-chip-info' }, el('span', { class: 'user-chip-name' }, user.name), el('span', { class: 'user-chip-role' }, user.role))
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon mobile-only',
          'aria-label': 'Keluar',
          onClick: () => logout('manual'),
        },
        svgIcon('logout')
      )
    )
  );

  // Mobile Bottom Nav (max 5 spacious tabs; secondary pages open cleanly via "Lainnya")
  const bottomNav = document.getElementById('bottomNav');
  clear(bottomNav);
  const mobilePrimary = [
    { id: 'kasir', label: 'Kasir', icon: 'cart' },
    { id: 'stok', label: storeStockEnabled ? 'Stok' : 'Menu', icon: 'box' },
    { id: 'riwayat', label: 'Riwayat', icon: 'receipt' },
    isAdmin()
      ? { id: 'laporan', label: 'Laporan', icon: 'chart' }
      : { id: 'pengeluaran', label: 'Biaya', icon: 'wallet' },
  ];
  for (const item of mobilePrimary) {
    bottomNav.appendChild(
      el(
        'button',
        {
          type: 'button',
          class: 'bottom-nav-btn',
          'aria-current': item.id === currentPage ? 'page' : null,
          onClick: () => navigate(item.id),
        },
        svgIcon(item.icon, 'icon-sm'),
        el('span', null, item.label)
      )
    );
  }
  const moreActive = !mobilePrimary.some((m) => m.id === currentPage);
  bottomNav.appendChild(
    el(
      'button',
      {
        type: 'button',
        class: 'bottom-nav-btn',
        'aria-current': moreActive ? 'page' : null,
        onClick: openMobileMoreMenu,
      },
      svgIcon('menu', 'icon-sm'),
      el('span', null, 'Lainnya')
    )
  );
}

function openMobileMoreMenu() {
  const closeBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Tutup');
  const items = [
    { id: 'pengeluaran', label: 'Pengeluaran Operasional', icon: 'wallet' },
    isAdmin() ? { id: 'laporan', label: 'Laporan Keuangan & Shift', icon: 'chart' } : null,
    { id: 'pengaturan', label: 'Pengaturan & Printer', icon: 'settings' },
  ].filter(Boolean);

  const { close } = openModal({
    title: 'Menu Lainnya',
    bodyNodes: [
      el(
        'div',
        { class: 'menu-sheet-list' },
        ...items.map((it) =>
          el(
            'button',
            {
              type: 'button',
              class: 'nav-btn',
              'aria-current': it.id === currentPage ? 'page' : null,
              onClick: () => {
                close();
                navigate(it.id);
              },
            },
            svgIcon(it.icon),
            el('span', null, it.label)
          )
        )
      ),
    ],
    footerNodes: [closeBtn],
  });
  closeBtn.addEventListener('click', () => close());
}

function navigate(pageId) {
  if (activeController?.destroy) activeController.destroy();
  activeController = null;
  currentPage = pageId;
  renderChrome();

  const host = document.getElementById('pageHost');
  if (pageId === 'kasir') activeController = mountKasir(host);
  else if (pageId === 'stok') activeController = mountStok(host);
  else if (pageId === 'riwayat') activeController = mountRiwayat(host);
  else if (pageId === 'pengeluaran') activeController = mountPengeluaran(host);
  else if (pageId === 'laporan') activeController = mountLaporan(host);
  else if (pageId === 'pengaturan') {
    activeController = mountPengaturan(host, {
      onStoreUpdated: (s) => {
        storeTitle = s.name || storeTitle;
        storeStockEnabled = Boolean(s.stockEnabled);
        storeLogo = s.logo || '';
        renderChrome();
      },
    });
  }
}

function enterApp() {
  document.getElementById('loginScreen').hidden = true;
  document.getElementById('appShell').hidden = false;
  navigate('kasir');
  toast(`Selamat bertugas, ${getUser().name}.`, 'success');
}

function setupAndroidBackButton() {
  // Capacitor injects window.Capacitor.Plugins.App at runtime on Android (zero bundler required).
  const capApp = globalThis.Capacitor?.Plugins?.App;
  if (!capApp?.addListener) return;
  capApp.addListener('backButton', () => {
    const openDialog = document.querySelector('dialog[open]');
    if (openDialog) {
      openDialog.close();
      openDialog.remove();
      return;
    }
    if (activeController?.closeOverlay?.()) return;
    if (currentPage !== 'kasir') {
      navigate('kasir');
      return;
    }
    toast('Tekan Kunci / Keluar untuk mengakhiri sesi.', 'info');
  });
}

async function boot() {
  const savedTheme = localStorage.getItem('pos_theme') || 'light';
  applyTheme(savedTheme);

  try {
    await initDB();
    const store = await getMeta('store');
    if (store?.name) storeTitle = store.name;
    storeStockEnabled = Boolean(store?.stockEnabled);
    storeLogo = store?.logo || '';
  } catch (err) {
    toast(`Gagal inisialisasi DB: ${err.message}`, 'error');
    return;
  }

  initIdleMonitor((reason) => {
    if (activeController?.destroy) activeController.destroy();
    activeController = null;
    renderLogin(reason === 'idle' ? 'Sesi dikunci otomatis karena tidak aktif.' : '');
  });

  setupAndroidBackButton();

  clearInterval(clockInterval);
  clockInterval = setInterval(() => {
    const node = document.getElementById('clockVal');
    if (node) node.textContent = formatClockWIB();
  }, 1000);

  await renderLogin();
}

window.addEventListener('DOMContentLoaded', boot);
