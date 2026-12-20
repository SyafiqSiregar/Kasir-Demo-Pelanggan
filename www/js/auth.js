// Session management, PBKDF2 PIN auth, RBAC guards, lockout throttling, and idle auto-lock.

import { getAll, logAudit } from './db.js';
import { verifyPinHash } from './utils.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;
const IDLE_LOCK_MS = 10 * 60_000;

let currentUser = null;
let failedAttempts = 0;
let lockedUntil = 0;
let idleTimer = null;
let onLockCallback = null;

export function getUser() {
  return currentUser;
}

export function isAdmin() {
  return currentUser?.role === 'admin';
}

export function getLockoutRemainingSec() {
  const diff = lockedUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export async function getActiveUsers() {
  const users = await getAll('users');
  return users.filter((u) => u.active !== false);
}

export async function loginWithPin(username, pin) {
  const rem = getLockoutRemainingSec();
  if (rem > 0) {
    throw new Error(`Terlalu banyak percobaan salah. Coba lagi dalam ${rem} detik.`);
  }

  const users = await getActiveUsers();
  const user = users.find((u) => u.username === username);
  const ok = user ? await verifyPinHash(pin, user.pin_salt, user.pin_hash) : false;

  if (!ok) {
    failedAttempts += 1;
    await logAudit({
      action: 'LOGIN_FAILED',
      actor: user ? { id: user.id, name: user.name, role: user.role } : null,
      detail: `PIN salah untuk akun "${username}" (percobaan ke-${failedAttempts})`,
    });
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      lockedUntil = Date.now() + LOCKOUT_MS;
      failedAttempts = 0;
      await logAudit({
        action: 'LOGIN_LOCKED',
        actor: null,
        detail: `Login dikunci 30 detik karena gagal berulang (${username})`,
      });
      throw new Error('PIN salah 5x. Akses dikunci 30 detik.');
    }
    throw new Error('PIN salah. Periksa kembali PIN Anda.');
  }

  failedAttempts = 0;
  lockedUntil = 0;
  currentUser = { id: user.id, username: user.username, name: user.name, role: user.role };
  await logAudit({
    action: 'LOGIN_SUCCESS',
    actor: currentUser,
    detail: `Login berhasil sebagai ${currentUser.role}`,
  });
  resetIdleTimer();
  return currentUser;
}

export async function verifyAdminPin(pin) {
  const rem = getLockoutRemainingSec();
  if (rem > 0) {
    throw new Error(`Akses PIN terkunci ${rem} detik.`);
  }
  const admins = (await getActiveUsers()).filter((u) => u.role === 'admin');
  for (const admin of admins) {
    if (await verifyPinHash(pin, admin.pin_salt, admin.pin_hash)) {
      failedAttempts = 0;
      return { id: admin.id, username: admin.username, name: admin.name, role: admin.role };
    }
  }
  failedAttempts += 1;
  await logAudit({
    action: 'ADMIN_PIN_FAILED',
    actor: currentUser,
    detail: `Gagal verifikasi PIN Admin (percobaan ke-${failedAttempts})`,
  });
  if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
    lockedUntil = Date.now() + LOCKOUT_MS;
    failedAttempts = 0;
    throw new Error('PIN Admin salah 5x. Dikunci 30 detik.');
  }
  return null;
}

export async function logout(reason = 'manual') {
  const prev = currentUser;
  currentUser = null;
  clearTimeout(idleTimer);
  if (prev) {
    await logAudit({
      action: 'LOGOUT',
      actor: prev,
      detail: reason === 'idle' ? 'Auto-lock karena tidak aktif' : 'Keluar manual',
    });
  }
  if (onLockCallback) onLockCallback(reason);
}

function resetIdleTimer() {
  clearTimeout(idleTimer);
  if (!currentUser) return;
  idleTimer = setTimeout(() => {
    logout('idle');
  }, IDLE_LOCK_MS);
}

export function initIdleMonitor(onLock) {
  onLockCallback = onLock;
  const bump = () => {
    if (currentUser) resetIdleTimer();
  };
  for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(evt, bump, { passive: true });
  }
}
