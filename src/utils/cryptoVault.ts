import { AppState, EncryptedVaultStats } from '../types';

const VAULT_STORAGE_KEY = 'sproutreel_aes256_vault_v1';
const DEVICE_SALT_KEY = 'sproutreel_device_salt_v1';
const BACKUP_FORMAT = 'sproutreel-encrypted-vault-v1';

const IDB_NAME = 'sproutreel_encrypted_vault_db';
const IDB_STORE = 'vault_store';
const IDB_KEY = 'primary_envelope';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  // Chunked conversion avoids call-stack limits for large 1,000+ video encrypted vaults
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

let vaultDbPromise: Promise<IDBDatabase | null> | null = null;
const derivedKeyCache = new Map<string, CryptoKey>();

const TIMER_CACHE_KEY = 'sproutreel_timer_snapshot_v1';

export function saveFastTimerSnapshot(childId: string, usedSecondsToday: number, dateStr: string): void {
  try {
    localStorage.setItem(
      TIMER_CACHE_KEY,
      JSON.stringify({ childId, usedSecondsToday, dateStr })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadFastTimerSnapshot(): {
  childId: string;
  usedSecondsToday: number;
  dateStr: string;
} | null {
  try {
    const raw = localStorage.getItem(TIMER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      childId?: string;
      usedSecondsToday?: number;
      dateStr?: string;
    };
    if (
      typeof parsed.childId === 'string' &&
      typeof parsed.usedSecondsToday === 'number' &&
      typeof parsed.dateStr === 'string'
    ) {
      return {
        childId: parsed.childId,
        usedSecondsToday: parsed.usedSecondsToday,
        dateStr: parsed.dateStr,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (vaultDbPromise) return vaultDbPromise;
  vaultDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        vaultDbPromise = null;
        resolve(null);
      };
    } catch {
      vaultDbPromise = null;
      resolve(null);
    }
  });
  return vaultDbPromise;
}

async function idbGetEnvelope(): Promise<string | null> {
  const db = await openVaultDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSetEnvelope(serialized: string): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(serialized, IDB_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function getOrCreateDeviceMaterial(): { secret: string; salt: Uint8Array; saltB64: string } {
  let storedSalt = localStorage.getItem(DEVICE_SALT_KEY);
  if (!storedSalt) {
    const randomSalt = crypto.getRandomValues(new Uint8Array(16));
    storedSalt = bytesToBase64(randomSalt);
    localStorage.setItem(DEVICE_SALT_KEY, storedSalt);
  }
  const localSeed = `sproutreel-local-sovereign-key:${window.location.origin}:${storedSalt}`;
  return { secret: localSeed, salt: base64ToBytes(storedSalt), saltB64: storedSalt };
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, cacheKey?: string): Promise<CryptoKey> {
  if (cacheKey) {
    const cached = derivedKeyCache.get(cacheKey);
    if (cached) return cached;
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  if (cacheKey) {
    derivedKeyCache.set(cacheKey, key);
  }
  return key;
}

export async function hashPin(pin: string): Promise<string> {
  const data = encoder.encode(`sproutreel-pin-v1:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToBase64(new Uint8Array(digest));
}

export async function verifyPin(pin: string, expectedHash: string): Promise<boolean> {
  const actual = await hashPin(pin);
  return actual === expectedHash;
}

export async function hashRecoveryAnswer(answer: string): Promise<string> {
  const normalized = answer.trim().toLowerCase().replace(/\s+/g, ' ');
  const data = encoder.encode(`sproutreel-recovery-v1:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToBase64(new Uint8Array(digest));
}

export async function verifyRecoveryAnswer(
  answer: string,
  expectedHash: string
): Promise<boolean> {
  const actual = await hashRecoveryAnswer(answer);
  return actual === expectedHash;
}

interface StoredEnvelope {
  v: number;
  alg: string;
  iv: string;
  ct: string;
  updatedAt: string;
}

export async function saveEncryptedState(state: AppState): Promise<EncryptedVaultStats> {
  const { secret, salt, saltB64 } = getOrCreateDeviceMaterial();
  const key = await deriveAesKey(secret, salt, `device:${saltB64}`);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payloadBytes = encoder.encode(JSON.stringify(state));

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    payloadBytes
  );

  const ctBase64 = bytesToBase64(new Uint8Array(encryptedBuffer));
  const updatedAt = new Date().toISOString();
  const envelope: StoredEnvelope = {
    v: 1,
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    ct: ctBase64,
    updatedAt,
  };

  const serialized = JSON.stringify(envelope);

  // Primary encrypted storage: IndexedDB (async, non-blocking, supports thousands of videos without 5MB localStorage limits)
  const savedToIdb = await idbSetEnvelope(serialized);

  // Only mirror to localStorage if IndexedDB is unavailable — avoids blocking the main thread on old Android phones!
  if (savedToIdb) {
    try {
      if (localStorage.getItem(VAULT_STORAGE_KEY)) {
        localStorage.removeItem(VAULT_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  } else {
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, serialized);
    } catch {
      // Fallback cap if IndexedDB is unavailable and localStorage is full
      const trimmedState: AppState = {
        ...state,
        videos: state.videos.filter(
          (v, idx) => idx < 500 || v.downloaded || v.likedByChildIds.length > 0
        ),
      };
      const retryIv = crypto.getRandomValues(new Uint8Array(12));
      const retryBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: retryIv.buffer as ArrayBuffer },
        key,
        encoder.encode(JSON.stringify(trimmedState))
      );
      const retryCt = bytesToBase64(new Uint8Array(retryBuf));
      localStorage.setItem(
        VAULT_STORAGE_KEY,
        JSON.stringify({
          v: 1,
          alg: 'AES-256-GCM',
          iv: bytesToBase64(retryIv),
          ct: retryCt,
          updatedAt,
        })
      );
    }
  }

  return {
    storageKey: savedToIdb ? `${IDB_NAME} (IndexedDB)` : VAULT_STORAGE_KEY,
    algorithm: 'AES-256-GCM (PBKDF2-SHA256)',
    ciphertextBytes: serialized.length,
    ciphertextPreview: `${ctBase64.slice(0, 32)}...${ctBase64.slice(-16)}`,
    lastSavedAt: updatedAt,
  };
}

export async function loadEncryptedState(): Promise<{
  state: AppState | null;
  stats: EncryptedVaultStats | null;
}> {
  const idbRaw = await idbGetEnvelope();
  const lsRaw = localStorage.getItem(VAULT_STORAGE_KEY);
  const raw = idbRaw || lsRaw;
  if (!raw) {
    return { state: null, stats: null };
  }

  try {
    const envelope = JSON.parse(raw) as StoredEnvelope;
    if (!envelope.iv || !envelope.ct) {
      return { state: null, stats: null };
    }
    const { secret, salt, saltB64 } = getOrCreateDeviceMaterial();
    const key = await deriveAesKey(secret, salt, `device:${saltB64}`);
    const iv = base64ToBytes(envelope.iv);
    const ct = base64ToBytes(envelope.ct);

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      ct.buffer as ArrayBuffer
    );

    const parsed = JSON.parse(decoder.decode(decryptedBuffer)) as AppState;
    return {
      state: parsed,
      stats: {
        storageKey: idbRaw ? `${IDB_NAME} (IndexedDB)` : VAULT_STORAGE_KEY,
        algorithm: 'AES-256-GCM (PBKDF2-SHA256)',
        ciphertextBytes: raw.length,
        ciphertextPreview: `${envelope.ct.slice(0, 32)}...${envelope.ct.slice(-16)}`,
        lastSavedAt: envelope.updatedAt,
      },
    };
  } catch {
    return { state: null, stats: null };
  }
}

export async function clearEncryptedVault(): Promise<void> {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  localStorage.removeItem(TIMER_CACHE_KEY);
  derivedKeyCache.clear();
  const db = await openVaultDb();
  if (db) {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(IDB_KEY);
  }
}

interface BackupFileEnvelope {
  format: string;
  algorithm: string;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: string;
}

export async function createEncryptedDriveBackup(
  state: AppState,
  passphrase: string
): Promise<{ filename: string; content: string; sizeBytes: number }> {
  if (passphrase.trim().length < 6) {
    throw new Error('Backup passphrase must be at least 6 characters long.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase.trim(), salt);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    encoder.encode(JSON.stringify(state))
  );

  const envelope: BackupFileEnvelope = {
    format: BACKUP_FORMAT,
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: 100000,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    exportedAt: new Date().toISOString(),
  };

  const content = JSON.stringify(envelope, null, 2);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    filename: `sproutreel-backup-${dateStamp}.sproutvault.json`,
    content,
    sizeBytes: content.length,
  };
}

export async function decryptDriveBackup(
  fileContent: string,
  passphrase: string
): Promise<AppState> {
  let envelope: BackupFileEnvelope;
  try {
    envelope = JSON.parse(fileContent) as BackupFileEnvelope;
  } catch {
    throw new Error('This file is not a valid SproutReel encrypted vault backup.');
  }

  if (envelope.format !== BACKUP_FORMAT || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error('Unsupported backup format. Please choose a .sproutvault.json file.');
  }

  try {
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const ct = base64ToBytes(envelope.ciphertext);
    const key = await deriveAesKey(passphrase.trim(), salt);

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      ct.buffer as ArrayBuffer
    );

    const restored = JSON.parse(decoder.decode(decryptedBuffer)) as AppState;
    if (!restored.profiles || !Array.isArray(restored.channels) || !Array.isArray(restored.videos)) {
      throw new Error('Decrypted backup is missing required profile data.');
    }
    return restored;
  } catch {
    throw new Error('Incorrect backup passphrase or corrupted vault file.');
  }
}
