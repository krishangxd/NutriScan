import { createSafeId } from './types';

const DB_NAME = 'nutriscan_local_media';
const STORE_NAME = 'photos';
const DB_VERSION = 1;

// In-memory cache so thumbnails stay instant across screen transitions
const memoryPhotoCache = new Map<string, string>();

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export interface ILocalPhotoStorageService {
  savePhoto(dataUrl: string): Promise<string>;
  getPhoto(photoId: string): Promise<string | null>;
  deletePhoto(photoId: string): Promise<void>;
  clearAllPhotos(): Promise<void>;
}

class IndexedDbPhotoStorageService implements ILocalPhotoStorageService {
  async savePhoto(dataUrl: string): Promise<string> {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return '';
    }
    const photoId = createSafeId('img');
    memoryPhotoCache.set(photoId, dataUrl);

    const database = await openMediaDb();
    if (!database) return photoId;

    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(dataUrl, photoId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return photoId;
  }

  async getPhoto(photoId: string): Promise<string | null> {
    if (!photoId) return null;
    if (memoryPhotoCache.has(photoId)) {
      return memoryPhotoCache.get(photoId) || null;
    }

    const database = await openMediaDb();
    if (!database) return null;

    return new Promise<string | null>((resolve) => {
      try {
        const tx = database.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(photoId);
        req.onsuccess = () => {
          const val = typeof req.result === 'string' ? req.result : null;
          if (val) {
            memoryPhotoCache.set(photoId, val);
          }
          resolve(val);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async deletePhoto(photoId: string): Promise<void> {
    if (!photoId) return;
    memoryPhotoCache.delete(photoId);
    const database = await openMediaDb();
    if (!database) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(photoId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clearAllPhotos(): Promise<void> {
    memoryPhotoCache.clear();
    const database = await openMediaDb();
    if (!database) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export const localPhotoStorage: ILocalPhotoStorageService =
  new IndexedDbPhotoStorageService();
