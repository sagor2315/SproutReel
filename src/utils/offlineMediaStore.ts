/**
 * Lightweight IndexedDB binary Blob store for real offline video files (.mp4/.webm/.mov)
 * and cached thumbnails. Kept completely separate from the encrypted JSON vault so
 * large videos NEVER slow down app startup, timer ticks, or vault encryption on old phones.
 */

const DB_NAME = 'sproutreel_offline_media_db';
const DB_VERSION = 1;
const VIDEO_STORE = 'video_blobs';
const ART_STORE = 'artwork_blobs';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VIDEO_STORE)) {
          db.createObjectStore(VIDEO_STORE);
        }
        if (!db.objectStoreNames.contains(ART_STORE)) {
          db.createObjectStore(ART_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveOfflineVideoBlob(videoId: string, blob: Blob): Promise<number> {
  const db = await openMediaDb();
  if (!db) {
    throw new Error('Offline storage is unavailable on this device.');
  }
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(VIDEO_STORE, 'readwrite');
      tx.objectStore(VIDEO_STORE).put(blob, videoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error('Could not save video offline. Storage may be full.'));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to write offline video.'));
    }
  });
  return Math.max(0.1, Number((blob.size / (1024 * 1024)).toFixed(1)));
}

export async function getOfflineVideoBlob(videoId: string): Promise<Blob | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VIDEO_STORE, 'readonly');
      const req = tx.objectStore(VIDEO_STORE).get(videoId);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteOfflineVideoBlob(videoId: string): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([VIDEO_STORE, ART_STORE], 'readwrite');
      tx.objectStore(VIDEO_STORE).delete(videoId);
      tx.objectStore(ART_STORE).delete(videoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveOfflineArtworkBlob(videoId: string, blob: Blob): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ART_STORE, 'readwrite');
      tx.objectStore(ART_STORE).put(blob, videoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheThumbnailOffline(videoId: string, url: string): Promise<void> {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return;
    const blob = await res.blob();
    if (blob.size > 0 && blob.size < 2_500_000) {
      await saveOfflineArtworkBlob(videoId, blob);
    }
  } catch {
    // Non-fatal: online artwork still falls back safely
  }
}

export async function getOfflineArtworkBlob(videoId: string): Promise<Blob | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ART_STORE, 'readonly');
      const req = tx.objectStore(ART_STORE).get(videoId);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function isDirectVideoFileUrl(url: string): boolean {
  try {
    const clean = url.split('?')[0].toLowerCase();
    return clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov') || clean.endsWith('.m4v');
  } catch {
    return false;
  }
}

/**
 * Generates a lightweight JPEG poster thumbnail from a local MP4/WebM File
 * so offline video cards render crisply without needing any server or network.
 */
export async function generateVideoPosterBlob(file: Blob): Promise<{
  posterBlob: Blob | null;
  durationSeconds: number;
}> {
  if (typeof document === 'undefined') {
    return { posterBlob: null, durationSeconds: 45 };
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;

    const finish = (posterBlob: Blob | null, durationSeconds: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
      resolve({ posterBlob, durationSeconds });
    };

    const timeout = window.setTimeout(() => finish(null, 45), 4000);

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : 45;
      try {
        video.currentTime = Math.min(0.6, Math.max(0.1, dur * 0.1));
      } catch {
        window.clearTimeout(timeout);
        finish(null, dur);
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : 45;
      try {
        const rawW = video.videoWidth || 320;
        const rawH = video.videoHeight || 240;
        const scale = Math.min(1, 480 / rawW, 640 / rawH);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(120, Math.round(rawW * scale));
        canvas.height = Math.max(120, Math.round(rawH * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null, dur);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => finish(blob, dur),
          'image/jpeg',
          0.78
        );
      } catch {
        finish(null, dur);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      finish(null, 45);
    };

    video.src = url;
  });
}

export async function clearAllOfflineMedia(): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([VIDEO_STORE, ART_STORE], 'readwrite');
      tx.objectStore(VIDEO_STORE).clear();
      tx.objectStore(ART_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
