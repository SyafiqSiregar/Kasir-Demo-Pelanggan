// Shared UI helpers: consistent 2px SVG icon set, toast stack, native <dialog> modals, Admin PIN prompt.

import { el } from './utils.js';
import { verifyAdminPin } from './auth.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Consistent 2px stroke outline icons (zero emojis, zero innerHTML).
const ICON_PATHS = {
  cart: [
    ['circle', { cx: 9, cy: 20, r: 1 }],
    ['circle', { cx: 19, cy: 20, r: 1 }],
    ['path', { d: 'M2 3h3l2.4 11.4a2 2 0 0 0 2 1.6h9.2a2 2 0 0 0 2-1.6L22 7H6' }],
  ],
  box: [
    ['path', { d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }],
    ['polyline', { points: '3.3 7 12 12 20.7 7' }],
    ['line', { x1: 12, y1: 22, x2: 12, y2: 12 }],
  ],
  receipt: [
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['polyline', { points: '14 2 14 8 20 8' }],
    ['line', { x1: 8, y1: 13, x2: 16, y2: 13 }],
    ['line', { x1: 8, y1: 17, x2: 13, y2: 17 }],
  ],
  shield: [
    ['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }],
  ],
  search: [
    ['circle', { cx: 11, cy: 11, r: 7 }],
    ['line', { x1: 20, y1: 20, x2: 16.2, y2: 16.2 }],
  ],
  plus: [
    ['line', { x1: 12, y1: 5, x2: 12, y2: 19 }],
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
  ],
  minus: [
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
  ],
  trash: [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
  ],
  edit: [
    ['path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
    ['path', { d: 'M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }],
  ],
  sliders: [
    ['line', { x1: 4, y1: 21, x2: 4, y2: 14 }],
    ['line', { x1: 4, y1: 10, x2: 4, y2: 3 }],
    ['line', { x1: 12, y1: 21, x2: 12, y2: 12 }],
    ['line', { x1: 12, y1: 8, x2: 12, y2: 3 }],
    ['line', { x1: 20, y1: 21, x2: 20, y2: 16 }],
    ['line', { x1: 20, y1: 12, x2: 20, y2: 3 }],
    ['line', { x1: 1, y1: 14, x2: 7, y2: 14 }],
    ['line', { x1: 9, y1: 8, x2: 15, y2: 8 }],
    ['line', { x1: 17, y1: 16, x2: 23, y2: 16 }],
  ],
  moon: [
    ['path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }],
  ],
  sun: [
    ['circle', { cx: 12, cy: 12, r: 4 }],
    ['line', { x1: 12, y1: 2, x2: 12, y2: 4 }],
    ['line', { x1: 12, y1: 20, x2: 12, y2: 22 }],
    ['line', { x1: 4.93, y1: 4.93, x2: 6.34, y2: 6.34 }],
    ['line', { x1: 17.66, y1: 17.66, x2: 19.07, y2: 19.07 }],
    ['line', { x1: 2, y1: 12, x2: 4, y2: 12 }],
    ['line', { x1: 20, y1: 12, x2: 22, y2: 12 }],
    ['line', { x1: 4.93, y1: 19.07, x2: 6.34, y2: 17.66 }],
    ['line', { x1: 17.66, y1: 6.34, x2: 19.07, y2: 4.93 }],
  ],
  logout: [
    ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
    ['polyline', { points: '16 17 21 12 16 7' }],
    ['line', { x1: 21, y1: 12, x2: 9, y2: 12 }],
  ],
  chevronLeft: [
    ['polyline', { points: '15 18 9 12 15 6' }],
  ],
  x: [
    ['line', { x1: 18, y1: 6, x2: 6, y2: 18 }],
    ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }],
  ],
  cash: [
    ['rect', { x: 2, y: 6, width: 20, height: 12, rx: 2 }],
    ['circle', { cx: 12, cy: 12, r: 2 }],
    ['line', { x1: 6, y1: 12, x2: 6.01, y2: 12 }],
    ['line', { x1: 18, y1: 12, x2: 18.01, y2: 12 }],
  ],
  qr: [
    ['rect', { x: 3, y: 3, width: 7, height: 7 }],
    ['rect', { x: 14, y: 3, width: 7, height: 7 }],
    ['rect', { x: 3, y: 14, width: 7, height: 7 }],
    ['path', { d: 'M14 14h3v3h-3zM19 19h2v2h-2zM14 19h2v2h-2zM19 14h2v3h-2z' }],
  ],
  card: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
    ['line', { x1: 2, y1: 10, x2: 22, y2: 10 }],
  ],
  printer: [
    ['polyline', { points: '6 9 6 2 18 2 18 9' }],
    ['path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }],
    ['rect', { x: 6, y: 14, width: 12, height: 8 }],
  ],
  check: [
    ['path', { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' }],
    ['polyline', { points: '22 4 12 14.01 9 11.01' }],
  ],
  alert: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['line', { x1: 12, y1: 8, x2: 12, y2: 12 }],
    ['line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }],
  ],
  food: [
    ['path', { d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2' }],
    ['path', { d: 'M7 2v20' }],
    ['path', { d: 'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7' }],
  ],
  drink: [
    ['path', { d: 'M6 2h12l-1.5 18a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2L6 2z' }],
    ['line', { x1: 6.5, y1: 8, x2: 17.5, y2: 8 }],
  ],
  lock: [
    ['rect', { x: 3, y: 11, width: 18, height: 11, rx: 2 }],
    ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
  ],
  ban: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['line', { x1: 4.93, y1: 4.93, x2: 19.07, y2: 19.07 }],
  ],
  copy: [
    ['rect', { x: 9, y: 9, width: 13, height: 13, rx: 2 }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  ],
  chart: [
    ['line', { x1: 18, y1: 20, x2: 18, y2: 10 }],
    ['line', { x1: 12, y1: 20, x2: 12, y2: 4 }],
    ['line', { x1: 6, y1: 20, x2: 6, y2: 14 }],
  ],
  wallet: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
    ['path', { d: 'M16 12h4' }],
  ],
  settings: [
    ['circle', { cx: 12, cy: 12, r: 3 }],
    ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }],
  ],
  bluetooth: [
    ['polyline', { points: '6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5' }],
  ],
  clock: [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['polyline', { points: '12 7 12 12 15 15' }],
  ],
  download: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '7 10 12 15 17 10' }],
    ['line', { x1: 12, y1: 15, x2: 12, y2: 3 }],
  ],
  upload: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '17 8 12 3 7 8' }],
    ['line', { x1: 12, y1: 3, x2: 12, y2: 15 }],
  ],
  users: [
    ['path', { d: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: 9, cy: 7, r: 4 }],
    ['path', { d: 'M23 21v-2a4 4 0 0 0-3-3.87' }],
    ['path', { d: 'M16 3.13a4 4 0 0 1 0 7.75' }],
  ],
  menu: [
    ['line', { x1: 4, y1: 7, x2: 20, y2: 7 }],
    ['line', { x1: 4, y1: 12, x2: 20, y2: 12 }],
    ['line', { x1: 4, y1: 17, x2: 20, y2: 17 }],
  ],
};

export function svgIcon(name, sizeClass = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', sizeClass ? `icon ${sizeClass}` : 'icon');
  for (const [tag, attrs] of ICON_PATHS[name] || ICON_PATHS.box) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, String(v));
    svg.appendChild(child);
  }
  return svg;
}

export function categoryIconName(category) {
  const c = String(category || '').toLowerCase();
  if (c.includes('makan') || c.includes('ayam') || c.includes('paket') || c.includes('tambah')) return 'food';
  if (c.includes('minum')) return 'drink';
  return 'box';
}

export function toast(message, type = 'info') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'check';
  const node = el(
    'div',
    { class: `toast toast-${type}`, role: 'status' },
    svgIcon(iconName, 'icon-sm'),
    el('span', null, message)
  );
  stack.appendChild(node);
  setTimeout(() => node.remove(), 2800);
}

// Open a native <dialog> modal cleanly and return a close handle.
export function openModal({ title, bodyNodes = [], footerNodes = [], onClose = null }) {
  const dlg = el('dialog', { class: 'modal' });
  const closeBtn = el(
    'button',
    { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': 'Tutup dialog', onClick: () => close() },
    svgIcon('x')
  );
  const head = el('div', { class: 'modal-head' }, el('h3', { class: 'modal-title' }, title), closeBtn);
  const body = el('div', { class: 'modal-body' }, ...bodyNodes);
  dlg.append(head, body);
  if (footerNodes.length) {
    dlg.append(el('div', { class: 'modal-foot' }, ...footerNodes));
  }

  let closed = false;
  function close(result = null) {
    if (closed) return;
    closed = true;
    dlg.close();
    dlg.remove();
    if (onClose) onClose(result);
  }

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close(null);
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) close(null);
  });

  document.body.appendChild(dlg);
  dlg.showModal();
  return { dlg, close };
}

// Reusable Admin PIN approval dialog (used for big discounts & voids).
export function requestAdminApproval({ title = 'Persetujuan PIN Admin', subtitle = '', requireReason = false }) {
  return new Promise((resolve) => {
    const pinInput = el('input', {
      type: 'password',
      inputmode: 'numeric',
      maxlength: '8',
      autocomplete: 'off',
      class: 'input num',
      placeholder: 'Masukkan PIN Admin',
    });
    const reasonInput = requireReason
      ? el('textarea', {
          class: 'textarea',
          placeholder: 'Contoh: Salah input menu / pelanggan batal',
          required: true,
        })
      : null;
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });

    const bodyNodes = [];
    if (subtitle) bodyNodes.push(el('p', { class: 'field-hint' }, subtitle));
    if (reasonInput) {
      bodyNodes.push(el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alasan (wajib dicatat di Audit Log)'), reasonInput));
    }
    bodyNodes.push(el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'PIN Admin'), pinInput, errText));

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const submitBtn = el('button', { type: 'button', class: 'btn btn-primary' }, svgIcon('lock', 'icon-sm'), 'Verifikasi');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title,
      bodyNodes,
      footerNodes: [cancelBtn, submitBtn],
      onClose: () => finish(null),
    });

    cancelBtn.addEventListener('click', () => close(null));

    async function handleVerify() {
      errText.hidden = true;
      const reason = reasonInput ? reasonInput.value.trim() : '';
      if (requireReason && !reason) {
        errText.textContent = 'Alasan wajib diisi.';
        errText.hidden = false;
        reasonInput.focus();
        return;
      }
      const pin = pinInput.value.trim();
      if (!pin) {
        errText.textContent = 'PIN Admin wajib diisi.';
        errText.hidden = false;
        pinInput.focus();
        return;
      }
      submitBtn.disabled = true;
      try {
        const admin = await verifyAdminPin(pin);
        if (!admin) {
          errText.textContent = 'PIN Admin tidak valid.';
          errText.hidden = false;
          pinInput.value = '';
          pinInput.focus();
          return;
        }
        finish({ admin, reason });
        close(true);
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    }

    submitBtn.addEventListener('click', handleVerify);
    pinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleVerify();
      }
    });
    setTimeout(() => (reasonInput || pinInput).focus(), 50);
  });
}
