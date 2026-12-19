import type { ExportHistoryItem, RecordingSession } from '@/src/types/motion';

const DB_NAME = 'motionforge_preview_db';
const DB_VERSION = 1;
const RECORDINGS_STORE = 'preview_recordings';
const EXPORTS_STORE = 'export_history';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDINGS_STORE)) {
        db.createObjectStore(RECORDINGS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(EXPORTS_STORE)) {
        db.createObjectStore(EXPORTS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB database.'));
    request.onblocked = () =>
      reject(new Error('IndexedDB open request is blocked by another open tab.'));
  });
}

function formatDbError(action: string, error: unknown): Error {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return new Error(`Storage quota exceeded while attempting to ${action}.`);
  }
  if (error instanceof Error) {
    return new Error(`IndexedDB error (${action}): ${error.message}`);
  }
  return new Error(`IndexedDB failed to ${action}.`);
}

export async function loadPreviewRecordingsFromDb(): Promise<RecordingSession[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    return await new Promise<RecordingSession[]>((resolve, reject) => {
      const tx = db!.transaction(RECORDINGS_STORE, 'readonly');
      const store = tx.objectStore(RECORDINGS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as RecordingSession[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Read request failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('load preview recordings', err);
  } finally {
    db?.close();
  }
}

export async function savePreviewRecordingToDb(recording: RecordingSession): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(RECORDINGS_STORE, 'readwrite');
      tx.objectStore(RECORDINGS_STORE).put(recording);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Write transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Write transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('save preview recording', err);
  } finally {
    db?.close();
  }
}

export async function deletePreviewRecordingFromDb(id: string): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(RECORDINGS_STORE, 'readwrite');
      tx.objectStore(RECORDINGS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Delete transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Delete transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('delete preview recording', err);
  } finally {
    db?.close();
  }
}

export async function clearPreviewRecordingsDb(): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction([RECORDINGS_STORE, EXPORTS_STORE], 'readwrite');
      tx.objectStore(RECORDINGS_STORE).clear();
      tx.objectStore(EXPORTS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Clear transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Clear transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('clear local storage', err);
  } finally {
    db?.close();
  }
}

export async function loadExportHistoryFromDb(): Promise<ExportHistoryItem[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    return await new Promise<ExportHistoryItem[]>((resolve, reject) => {
      const tx = db!.transaction(EXPORTS_STORE, 'readonly');
      const req = tx.objectStore(EXPORTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as ExportHistoryItem[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Read request failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('load export history', err);
  } finally {
    db?.close();
  }
}

export async function saveExportHistoryToDb(item: ExportHistoryItem): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(EXPORTS_STORE, 'readwrite');
      tx.objectStore(EXPORTS_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Write transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Write transaction aborted'));
    });
  } catch (err) {
    throw formatDbError('save export history entry', err);
  } finally {
    db?.close();
  }
}
