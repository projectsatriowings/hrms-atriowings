export type OfflineSyncState = "pending" | "failed";

export type OfflineVisitAction =
  | {
      id: string;
      kind: "create";
      clientSyncId: string;
      customerId: string;
      customerName?: string;
      notes?: string;
      status: OfflineSyncState;
      lastError?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "start";
      visitId: string;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      gpsExceptionReason?: string;
      status: OfflineSyncState;
      lastError?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "photo";
      visitId: string;
      fileName: string;
      mimeType: string;
      blob: Blob;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      status: OfflineSyncState;
      lastError?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "end";
      visitId: string;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      gpsExceptionReason?: string;
      notes?: string;
      interactionSummary?: string;
      status: OfflineSyncState;
      lastError?: string;
      createdAt: string;
    };

const DB_NAME = "attenza-field-visits-db";
const STORE_NAME = "queue";
const LEGACY_LS_KEY = "attenza-pending-field-visits";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listOfflineActions(): Promise<OfflineVisitAction[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  const db = await openDb();
  const items = await new Promise<OfflineVisitAction[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as OfflineVisitAction[]) ?? []);
    req.onerror = () => reject(req.error);
  });

  // Migrate any legacy localStorage items seamlessly
  try {
    const raw = window.localStorage.getItem(LEGACY_LS_KEY);
    if (raw) {
      const legacy = JSON.parse(raw) as Array<{
        clientSyncId: string;
        customerId: string;
        notes?: string;
        createdAt: string;
      }>;
      for (const item of legacy) {
        const action: OfflineVisitAction = {
          id: item.clientSyncId,
          kind: "create",
          clientSyncId: item.clientSyncId,
          customerId: item.customerId,
          notes: item.notes,
          status: "pending",
          createdAt: item.createdAt,
        };
        await enqueueOfflineAction(action);
        items.push(action);
      }
      window.localStorage.removeItem(LEGACY_LS_KEY);
    }
  } catch {
    /* ignore */
  }

  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function enqueueOfflineAction(action: OfflineVisitAction): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    throw new Error("Offline storage (IndexedDB) is not supported in this browser");
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(action);
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      const err = tx.error;
      if (err && err.name === "QuotaExceededError") {
        reject(new Error("Device offline storage is full. Please free space or sync existing items."));
      } else {
        reject(err ?? new Error("Failed to save offline record"));
      }
    };
  });
}

export async function removeOfflineAction(id: string): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
