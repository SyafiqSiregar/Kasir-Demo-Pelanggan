// Halaman Pengaturan: Printer Thermal BT, Info Toko (Admin), Kelola Akun & PIN (Admin), Backup/Restore JSON (Admin).

import {
  createUserAccount,
  exportBackup,
  getAll,
  getMeta,
  importBackup,
  saveStoreSettings,
  toggleUserActive,
  updateUserPin,
} from '../db.js';
import { getUser, isAdmin } from '../auth.js';
import {
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getPrinterStatus,
  isBluetoothSupported,
  printTestPage,
} from '../printer.js';
import { clear, el, resizeImageFile } from '../utils.js';
import { openModal, svgIcon, toast } from '../ui.js';

export function mountPengaturan(host, { onStoreUpdated = null } = {}) {
  const admin = isAdmin();
  let storeInfo = { name: 'Toko Sumber Rezeki', address: 'Jl. Utama No. 1', phone: '', ppnActive: true, stockEnabled: false, logo: '' };
  let users = [];

  const page = el('section', { class: 'page-scroll', 'aria-label': 'Pengaturan aplikasi' });
  clear(host);
  host.appendChild(page);

  function render() {
    clear(page);
    page.appendChild(buildPrinterSection());
    if (admin) {
      page.append(buildStoreSection(), buildUsersSection(), buildBackupSection());
    } else {
      page.appendChild(
        el(
          'div',
          { class: 'report-card' },
          el('div', { class: 'row-inline' }, svgIcon('lock', 'icon-sm'), el('strong', null, 'Pengaturan Lanjutan Khusus Admin')),
          el('p', { class: 'field-hint' }, 'Info toko, manajemen akun kasir/PIN, dan backup database hanya dapat diakses oleh akun Admin.')
        )
      );
    }
  }

  function buildPrinterSection() {
    const status = getPrinterStatus();
    let paperSize = localStorage.getItem('pos_paper_size') === '80' ? '80' : '58';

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
            toast(`Ukuran kertas default diatur ke ${sz}mm.`, 'success');
          },
        },
        `${sz}mm`
      )
    );

    const connectBtn = el(
      'button',
      {
        type: 'button',
        class: status.connected ? 'btn btn-danger-soft btn-sm' : 'btn btn-primary btn-sm',
        onClick: async () => {
          if (status.connected) {
            disconnectBluetoothPrinter();
            toast('Printer Bluetooth diputus.', 'info');
            render();
            return;
          }
          connectBtn.disabled = true;
          try {
            const dev = await connectBluetoothPrinter();
            toast(`Terhubung ke ${dev.name}.`, 'success');
            render();
          } catch (err) {
            toast(err.message, 'error');
            connectBtn.disabled = false;
          }
        },
      },
      svgIcon('bluetooth', 'icon-sm'),
      status.connected ? 'Putuskan' : 'Hubungkan Printer BT'
    );

    const testBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onClick: async () => {
          testBtn.disabled = true;
          try {
            await printTestPage(storeInfo, paperSize);
            toast('Struk percobaan dikirim ke printer.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            testBtn.disabled = false;
          }
        },
      },
      svgIcon('printer', 'icon-sm'),
      'Tes Cetak'
    );

    return el(
      'div',
      { class: 'report-card' },
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Printer Thermal Bluetooth (ESC/POS)'),
        el('span', { class: `badge ${status.connected ? 'badge-success' : 'badge-muted'}` }, status.connected ? `Terhubung: ${status.name}` : 'Belum terhubung')
      ),
      el(
        'p',
        { class: 'field-hint' },
        isBluetoothSupported()
          ? 'Mendukung printer thermal Bluetooth BLE (58mm/80mm) seperti Xprinter, Eppos, Panda, RPP02. Jika tidak terdeteksi, gunakan Cetak Sistem di modal struk.'
          : 'Browser ini tidak mendukung Web Bluetooth. Gunakan Android/Chrome atau tombol Cetak Sistem.'
      ),
      el(
        'div',
        { class: 'settings-row' },
        el('span', { class: 'field-label' }, 'Ukuran Kertas Default'),
        el('div', { class: 'segmented receipt-size-switch' }, ...sizeBtns)
      ),
      el('div', { class: 'data-row-actions' }, connectBtn, testBtn)
    );
  }

  function buildStoreSection() {
    let logoData = storeInfo.logo || '';
    const nameIn = el('input', { type: 'text', class: 'input', value: storeInfo.name || '' });
    const addrIn = el('input', { type: 'text', class: 'input', value: storeInfo.address || '' });
    const phoneIn = el('input', { type: 'tel', class: 'input num', value: storeInfo.phone || '', placeholder: '0812-xxxx-xxxx' });

    const logoPreview = el('div', { class: 'photo-preview' });
    const clearLogoBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-danger-soft btn-sm',
        hidden: !logoData,
        onClick: () => {
          logoData = '';
          renderLogoPreview();
        },
      },
      svgIcon('trash', 'icon-sm'),
      'Hapus'
    );
    function renderLogoPreview() {
      clear(logoPreview);
      logoPreview.appendChild(
        logoData ? el('img', { src: logoData, alt: 'Preview logo usaha' }) : svgIcon('cart')
      );
      clearLogoBtn.hidden = !logoData;
    }
    renderLogoPreview();

    const logoFileIn = el('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
      class: 'input file-input-compact',
      'aria-label': 'Unggah logo usaha',
    });
    logoFileIn.addEventListener('change', async () => {
      const f = logoFileIn.files?.[0];
      logoFileIn.value = '';
      if (!f) return;
      try {
        logoData = await resizeImageFile(f, 256, 0.85, true);
        renderLogoPreview();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    let ppnOn = storeInfo.ppnActive !== false;
    let stockOn = Boolean(storeInfo.stockEnabled);
    const ppnSw = el('button', {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': String(ppnOn),
      'aria-label': 'PPN 11% aktif secara default',
      onClick: () => {
        ppnOn = !ppnOn;
        ppnSw.setAttribute('aria-checked', String(ppnOn));
      },
    });
    const stockSw = el('button', {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': String(stockOn),
      'aria-label': 'Aktifkan manajemen stok mode toko',
      onClick: () => {
        stockOn = !stockOn;
        stockSw.setAttribute('aria-checked', String(stockOn));
      },
    });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm' }, 'Simpan Info Toko');

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      try {
        storeInfo = await saveStoreSettings(
          { name: nameIn.value, address: addrIn.value, phone: phoneIn.value, ppnActive: ppnOn, stockEnabled: stockOn, logo: logoData },
          getUser()
        );
        toast('Informasi toko & logo diperbarui.', 'success');
        if (onStoreUpdated) onStoreUpdated(storeInfo);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Informasi Toko & Mode Operasional')),
      el(
        'div',
        { class: 'field' },
        el('label', { class: 'field-label' }, 'Logo Usaha (tampil di Sidebar, Struk Kasir, & Laporan)'),
        el('div', { class: 'photo-row' }, logoPreview, logoFileIn, clearLogoBtn),
        el('div', { class: 'field-hint' }, 'Format PNG/JPG/WebP, disarankan persegi (1:1). Otomatis dikompres offline.')
      ),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nama Usaha / Toko'), nameIn),
      el(
        'div',
        { class: 'form-grid-2' },
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alamat'), addrIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'No. Telepon'), phoneIn)
      ),
      el('div', { class: 'settings-row' }, el('span', { class: 'field-label' }, 'Aktifkan PPN 11% default di Kasir'), ppnSw),
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          null,
          el('span', { class: 'field-label' }, 'Aktifkan Manajemen Stok (Mode Toko)'),
          el('div', { class: 'field-hint' }, 'Matikan untuk Mode Resto agar menu olahan bebas transaksi tanpa hitung angka stok.')
        ),
        stockSw
      ),
      el('div', { class: 'data-row-actions' }, saveBtn)
    );
  }

  function buildUsersSection() {
    const addUserBtn = el(
      'button',
      { type: 'button', class: 'btn btn-primary btn-sm', onClick: openAddUserModal },
      svgIcon('plus', 'icon-sm'),
      'Tambah Akun'
    );

    const rows = users.map((u) => {
      const isSelf = u.id === getUser()?.id;
      const active = u.active !== false;
      return el(
        'div',
        { class: 'data-row' },
        el(
          'div',
          { class: 'data-row-main' },
          el(
            'div',
            { class: 'data-row-title' },
            u.name,
            el('span', { class: `badge ${u.role === 'admin' ? 'badge-primary' : 'badge-muted'}` }, u.role),
            !active ? el('span', { class: 'badge badge-danger' }, 'Nonaktif') : null
          ),
          el('div', { class: 'data-row-sub' }, `@${u.username}${isSelf ? ' · Sedang login' : ''}`)
        ),
        el(
          'div',
          { class: 'data-row-actions' },
          el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openResetPinModal(u) }, svgIcon('lock', 'icon-sm'), 'Ubah PIN'),
          !isSelf
            ? el(
                'button',
                {
                  type: 'button',
                  class: active ? 'btn btn-danger-soft btn-sm' : 'btn btn-secondary btn-sm',
                  onClick: async () => {
                    try {
                      await toggleUserActive(u.id, getUser());
                      await load();
                      toast(`Status akun ${u.name} diperbarui.`, 'success');
                    } catch (err) {
                      toast(err.message, 'error');
                    }
                  },
                },
                active ? 'Nonaktifkan' : 'Aktifkan'
              )
            : null
        )
      );
    });

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Akun Kasir & Keamanan PIN'), addUserBtn),
      el('p', { class: 'field-hint' }, 'Disarankan segera ubah PIN awal (Admin 123456 / Kasir 111111) sebelum dipakai operasional harian.'),
      el('div', { class: 'list-surface' }, ...rows)
    );
  }

  function buildBackupSection() {
    const exportBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        onClick: async () => {
          try {
            const payload = await exportBackup(getUser());
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            a.href = url;
            a.download = `backup-sumber-rezeki-${stamp}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast('File backup JSON berhasil diunduh.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      },
      svgIcon('download', 'icon-sm'),
      'Unduh Backup (.json)'
    );

    const fileIn = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fileIn.addEventListener('change', async () => {
      const file = fileIn.files?.[0];
      fileIn.value = '';
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        confirmRestore(parsed);
      } catch {
        toast('File backup bukan JSON yang valid.', 'error');
      }
    });

    const importBtn = el(
      'button',
      { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => fileIn.click() },
      svgIcon('upload', 'icon-sm'),
      'Pulihkan Backup'
    );

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Backup & Restore Data Lokal')),
      el('p', { class: 'field-hint' }, 'Simpan salinan rutin seluruh produk, transaksi, shift, pengeluaran, dan audit log sebelum ganti HP atau reset perangkat.'),
      el('div', { class: 'data-row-actions' }, exportBtn, importBtn, fileIn)
    );
  }

  function openAddUserModal() {
    const nameIn = el('input', { type: 'text', class: 'input', placeholder: 'Contoh: Budi Santoso' });
    const unameIn = el('input', { type: 'text', class: 'input', placeholder: 'Contoh: budi' });
    const roleSel = el(
      'select',
      { class: 'select' },
      el('option', { value: 'kasir' }, 'Kasir'),
      el('option', { value: 'admin' }, 'Admin / Pemilik')
    );
    const pinIn = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', class: 'input num', placeholder: '4–6 digit angka' });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Buat Akun');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: 'Tambah Akun Baru',
      bodyNodes: [
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nama Lengkap'), nameIn),
        el(
          'div',
          { class: 'form-grid-2' },
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Username'), unameIn),
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Role'), roleSel)
        ),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'PIN (4–6 digit)'), pinIn),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });
    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      saveBtn.disabled = true;
      try {
        await createUserAccount({ username: unameIn.value, name: nameIn.value, role: roleSel.value, pin: pinIn.value }, getUser());
        close();
        await load();
        toast('Akun baru berhasil dibuat.', 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => nameIn.focus(), 40);
  }

  function openResetPinModal(user) {
    const pinIn = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', class: 'input num', placeholder: 'PIN baru (4–6 digit)' });
    const confirmIn = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', class: 'input num', placeholder: 'Ulangi PIN baru' });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan PIN');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: `Ubah PIN — ${user.name}`,
      bodyNodes: [
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'PIN Baru'), pinIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Konfirmasi PIN Baru'), confirmIn),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });
    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      if (pinIn.value !== confirmIn.value) {
        errText.textContent = 'Konfirmasi PIN tidak cocok.';
        errText.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await updateUserPin(user.id, pinIn.value, getUser());
        close();
        toast(`PIN untuk ${user.name} berhasil diubah.`, 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => pinIn.focus(), 40);
  }

  function confirmRestore(payload) {
    const yesBtn = el('button', { type: 'button', class: 'btn btn-danger' }, 'Ya, Timpa & Pulihkan');
    const noBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
    const { close } = openModal({
      title: 'Pulihkan Database dari Backup?',
      bodyNodes: [
        el(
          'p',
          null,
          `Seluruh data lokal saat ini akan diganti dengan isi backup tanggal ${payload.exportedAt || '-'} (${payload.data?.products?.length || 0} produk, ${payload.data?.transactions?.length || 0} transaksi).`
        ),
      ],
      footerNodes: [noBtn, yesBtn],
    });
    noBtn.addEventListener('click', () => close());
    yesBtn.addEventListener('click', async () => {
      yesBtn.disabled = true;
      try {
        await importBackup(payload, getUser());
        close();
        await load();
        toast('Backup berhasil dipulihkan.', 'success');
      } catch (err) {
        toast(err.message, 'error');
        yesBtn.disabled = false;
      }
    });
  }

  async function load() {
    const meta = await getMeta('store');
    if (meta?.name) storeInfo = meta;
    if (admin) users = await getAll('users');
    render();
  }
  load();
  return {};
}
