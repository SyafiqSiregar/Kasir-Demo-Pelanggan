# Roadmap Kasir — Catatan Lanjutan (Fase 3 & 4)

## Status Saat Ini (Selesai)
- **Fase 1 (Pondasi & Core Offline)**: Capacitor Android (`android/`), Vanilla JS/CSS modular (`www/`), font offline lokal, IndexedDB siap sync (`id` UUID, `updated_at`, `sync_status`), Login PIN PBKDF2-SHA256, RBAC Admin/Kasir, Audit Log, halaman Kasir, Menu/Stok, Riwayat & Void.
- **Fase 2 (Operasional Toko & Resto)**:
  - Shift Kasir (Blind Cash Count + selisih kas laci)
  - Struk thermal profesional (58mm/80mm + Code-39 SVG barcode + encoder ESC/POS Bluetooth)
  - Halaman Pengeluaran (Kas Laci / Non-Tunai)
  - Halaman Laporan offline (grafik SVG + Export Excel 4 sheet + Export PDF A4)
  - Halaman Pengaturan (Logo usaha offline, Mode Resto/Stok opsional + switch cepat `Tersedia/Habis`, Printer BT, Akun/PIN, Backup/Restore JSON)

## Rencana Fase 3 — Pantau Jarak Jauh (Google Sheets + Apps Script)
1. **Outbox Auto-Sync Batch (`www/js/sync.js`)**:
   - Semua data tetap simpan lokal dulu (`sync_status: 'pending'`).
   - Auto-sync saat selesai transaksi / tutup shift / interval 2 menit saat online + tombol **Sync Sekarang**.
   - Kirim batch `POST` (`Content-Type: text/plain;charset=utf-8`) agar lolos redirect Apps Script tanpa error CORS.
   - Idempotent via `UUID` (anti-dobel saat retry).
2. **Backend `apps-script/Code.gs` (5 Tab Otomatis di Google Sheets Owner)**:
   - `Dashboard`: rumus otomatis (`SUMIFS`/`COUNTIFS`) omzet hari ini & bulan ini, pengeluaran, estimasi laba, breakdown metode bayar, dan panel alert (Void, Diskon Override, Selisih Shift).
   - `Transaksi`: append-only (void hanya update status & alasan, baris tidak pernah dihapus).
   - `Shift_Kasir`: rekap buka/tutup shift & selisih kas fisik vs ekspektasi.
   - `Pengeluaran`: biaya operasional & sumber dana.
   - `Audit_Log`: jejak aktivitas sensitif.
3. **Keamanan**:
   - Secret Token + HMAC-SHA256 + Timestamp disimpan di `PropertiesService` Apps Script (input sekali oleh Admin di Pengaturan, tidak di-hardcode).
   - File Google Sheets tetap **Private** (hanya akun Google Owner).
   - Tambah CSP `connect-src` khusus ke `https://script.google.com` & `https://script.googleusercontent.com`.
4. **Opsi Alert Otomatis (Dipilih Besok)**:
   - Notif instan untuk Tutup Shift/Selisih Kas, Void, Diskon Besar, & Login Gagal 5x via **Email Gmail** (`MailApp`) dan/atau **Telegram Bot**.

## Rencana Fase 4 — Hardening & Build APK Release
- Audit keamanan menyeluruh + tes di perangkat Android asli (HP & Tablet).
- Setup signing keystore & build APK/AAB release via Android Studio (JDK 17/21).
