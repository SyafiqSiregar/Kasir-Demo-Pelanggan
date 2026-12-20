// ESC/POS Thermal Printer encoder (58mm / 80mm) + Bluetooth transport (BLE Web Bluetooth / Cordova BluetoothSerial).
// ponytail: Web Bluetooth BLE covers modern thermal printers & Chrome/Android WebView without native Gradle plugin conflicts; add cordova-plugin-bluetooth-serial if using legacy Classic SPP-only printers.

import { formatDateTime, formatRupiah } from './utils.js';

const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Common 58mm/80mm BLE thermal printers (Xprinter, Panda, Eppos, RPP02)
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / Generic ESC/POS BLE
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip ISSC transparent UART
];

let connectedDevice = null;
let writeCharacteristic = null;

function ascii(str) {
  // Replace non-ASCII chars (like ×, —) so thermal printer codepages never print garbled symbols.
  const clean = String(str || '')
    .replace(/×/g, 'x')
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7E\n]/g, ' ');
  return Array.from(clean, (c) => c.charCodeAt(0));
}

function padLR(left, right, width) {
  const l = String(left);
  const r = String(right);
  const gap = Math.max(1, width - l.length - r.length);
  return l.slice(0, Math.max(1, width - r.length - 1)) + ' '.repeat(gap) + r;
}

// Build raw ESC/POS byte stream for 58mm (32 cols) or 80mm (48 cols).
export function buildEscPosReceipt(tx, storeInput = {}, paperSize = '58') {
  const width = paperSize === '80' ? 48 : 32;
  const dash = '-'.repeat(width);
  const dbl = '='.repeat(width);
  const storeName = (typeof storeInput === 'string' ? storeInput : storeInput?.name) || 'TOKO SUMBER REZEKI';
  const storeAddr = typeof storeInput === 'object' ? storeInput?.address || '' : '';
  const storePhone = typeof storeInput === 'object' ? storeInput?.phone || '' : '';

  const bytes = [];
  const push = (...arr) => bytes.push(...arr);
  const line = (text = '') => push(...ascii(text), 0x0a);

  const INIT = [0x1b, 0x40];
  const ALIGN_LEFT = [0x1b, 0x61, 0x00];
  const ALIGN_CENTER = [0x1b, 0x61, 0x01];
  const BOLD_ON = [0x1b, 0x45, 0x01];
  const BOLD_OFF = [0x1b, 0x45, 0x00];
  const SIZE_NORMAL = [0x1d, 0x21, 0x00];
  const SIZE_TALL = [0x1d, 0x21, 0x01];
  const CUT_PARTIAL = [0x1d, 0x56, 0x42, 0x00];

  push(...INIT, ...ALIGN_CENTER, ...BOLD_ON, ...SIZE_TALL);
  line(storeName.toUpperCase());
  push(...SIZE_NORMAL, ...BOLD_OFF);
  if (storeAddr) line(storeAddr);
  if (storePhone) line(`Telp: ${storePhone}`);
  line(tx.status === 'void' ? '*** DIBATALKAN (VOID) ***' : '[ LUNAS ]');

  push(...ALIGN_LEFT);
  line(dash);
  line(padLR('No. Struk', tx.invoice_no, width));
  line(padLR('Tanggal', formatDateTime(tx.created_at), width));
  line(padLR('Kasir', tx.cashier_name, width));
  line(padLR('Metode', tx.payment_method, width));
  line(dash);

  for (const item of tx.items || []) {
    line(item.name);
    line(padLR(` ${item.qty} x ${formatRupiah(item.price)}`, formatRupiah(item.lineTotal), width));
  }

  line(dash);
  line(padLR('Subtotal', formatRupiah(tx.subtotal), width));
  if (tx.discount_amount > 0) line(padLR('Diskon', `-${formatRupiah(tx.discount_amount)}`, width));
  if (tx.ppn_active) line(padLR('PPN 11%', formatRupiah(tx.ppn_amount), width));

  line(dbl);
  push(...BOLD_ON);
  line(padLR('TOTAL', formatRupiah(tx.total_amount), width));
  push(...BOLD_OFF);
  line(dbl);

  line(padLR(`Bayar (${tx.payment_method})`, formatRupiah(tx.paid_amount), width));
  line(padLR('Kembalian', formatRupiah(tx.change_amount), width));

  if (tx.status === 'void') {
    line(dash);
    line(`VOID: ${tx.voided_by || 'Admin'} - ${tx.void_reason || '-'}`);
  }

  line(dash);
  push(...ALIGN_CENTER);
  line('Terima kasih telah berbelanja');
  line('Simpan struk sebagai bukti sah');
  line('');
  line('');
  line('');
  push(...CUT_PARTIAL);

  return new Uint8Array(bytes);
}

export function getPrinterStatus() {
  if (connectedDevice?.gatt?.connected && writeCharacteristic) {
    return { connected: true, name: connectedDevice.name || 'Printer Bluetooth' };
  }
  return { connected: false, name: localStorage.getItem('pos_printer_name') || '' };
}

export function isBluetoothSupported() {
  return Boolean(globalThis.navigator?.bluetooth || globalThis.bluetoothSerial);
}

export async function connectBluetoothPrinter() {
  if (!globalThis.navigator?.bluetooth) {
    throw new Error('Bluetooth BLE tidak tersedia di browser ini. Gunakan Chrome/Android atau Cetak Sistem.');
  }
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICES,
  });
  const server = await device.gatt.connect();

  let foundChar = null;
  for (const svcUuid of BLE_PRINTER_SERVICES) {
    try {
      const svc = await server.getPrimaryService(svcUuid);
      const chars = await svc.getCharacteristics();
      foundChar = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write);
      if (foundChar) break;
    } catch {
      // Service not present on this printer model, try next UUID.
    }
  }
  if (!foundChar) {
    device.gatt.disconnect();
    throw new Error('Karakteristik tulis ESC/POS tidak ditemukan pada perangkat Bluetooth ini.');
  }

  connectedDevice = device;
  writeCharacteristic = foundChar;
  localStorage.setItem('pos_printer_name', device.name || 'Printer Thermal');
  device.addEventListener('gattserverdisconnected', () => {
    writeCharacteristic = null;
  });
  return { name: device.name || 'Printer Thermal' };
}

export function disconnectBluetoothPrinter() {
  if (connectedDevice?.gatt?.connected) connectedDevice.gatt.disconnect();
  connectedDevice = null;
  writeCharacteristic = null;
}

// Write ESC/POS bytes in 100-byte BLE MTU-safe chunks.
export async function sendEscPosBytes(bytes) {
  if (!writeCharacteristic) {
    throw new Error('Printer Bluetooth belum terhubung. Hubungkan di Pengaturan atau tekan Cetak Thermal.');
  }
  const chunkSize = 100;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.slice(i, i + chunkSize);
    if (writeCharacteristic.properties.writeWithoutResponse) {
      await writeCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await writeCharacteristic.writeValue(chunk);
    }
  }
}

export async function printThermalReceipt(tx, storeInfo, paperSize = '58') {
  if (!writeCharacteristic) {
    await connectBluetoothPrinter();
  }
  const bytes = buildEscPosReceipt(tx, storeInfo, paperSize);
  await sendEscPosBytes(bytes);
}

export async function printTestPage(storeInfo, paperSize = '58') {
  const sampleTx = {
    invoice_no: 'TEST-PRINT-001',
    status: 'completed',
    created_at: new Date().toISOString(),
    cashier_name: 'Tes Printer',
    payment_method: 'Tunai',
    subtotal: 10000,
    discount_amount: 0,
    ppn_active: false,
    ppn_amount: 0,
    total_amount: 10000,
    paid_amount: 10000,
    change_amount: 0,
    items: [{ name: 'Tes Cetak Thermal ESC/POS', qty: 1, price: 10000, lineTotal: 10000 }],
  };
  await printThermalReceipt(sampleTx, storeInfo, paperSize);
}
