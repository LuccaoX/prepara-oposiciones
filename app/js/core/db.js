const DB_NAME = "prepara-oposiciones";
const DB_VERSION = 3;
let dbPromise = null;

export function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
        // Stores of version 1, replaced by "files" (one entry per unit file and hash).
        for (const old of ["oposiciones", "unidades"]) {
          if (db.objectStoreNames.contains(old)) db.deleteObjectStore(old);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Lets a reset in another tab delete the database instead of being blocked.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () =>
        reject(new Error("La aplicación está abierta en otra pestaña. Ciérrala y recarga."));
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("No se pudo guardar en el dispositivo."));
  });
}

export function idbGet(store, key) {
  return run(store, "readonly", (s) => s.get(key));
}

export function idbPut(store, value, key) {
  return run(store, "readwrite", (s) => (key === undefined ? s.put(value) : s.put(value, key)));
}

export function idbDelete(store, key) {
  return run(store, "readwrite", (s) => s.delete(key));
}

export function idbKeys(store) {
  return run(store, "readonly", (s) => s.getAllKeys());
}

/** Reads several keys in one transaction; missing keys give undefined. */
export async function idbGetMany(store, keys) {
  if (!keys.length) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const os = tx.objectStore(store);
    const requests = keys.map((k) => os.get(k));
    tx.oncomplete = () => resolve(requests.map((r) => r.result));
    tx.onerror = () => reject(tx.error);
  });
}

export function kvGet(key) {
  return idbGet("kv", key);
}

export function kvSet(key, value) {
  return idbPut("kv", value, key);
}

export async function deleteDb() {
  if (dbPromise) {
    const db = await dbPromise.catch(() => null);
    if (db) db.close();
    dbPromise = null;
  }
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}
