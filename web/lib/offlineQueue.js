import { apiRequest } from "./api";

const DB_NAME = "buildos_offline";
const STORE_NAME = "update_queue";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "client_uuid" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function makeClientUuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `upd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function enqueueOfflineUpdate(projectId, note, files, clientUuid = makeClientUuid()) {
  const photos = [];
  for (const f of files || []) {
    photos.push({
      name: f.name || "photo.jpg",
      type: f.type || "image/jpeg",
      blob: f,
    });
  }
  const item = {
    client_uuid: clientUuid,
    project_id: Number(projectId),
    note: note || "",
    photos,
    created_at: new Date().toISOString(),
  };
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listQueuedUpdates(projectId) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const all = req.result || [];
        resolve(
          projectId
            ? all.filter((x) => Number(x.project_id) === Number(projectId))
            : all
        );
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeQueuedUpdate(clientUuid) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(clientUuid);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncQueuedUpdates(projectId) {
  const items = await listQueuedUpdates(projectId);
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const fd = new FormData();
      fd.append("note", item.note || "");
      fd.append("client_uuid", item.client_uuid);
      for (const p of item.photos || []) {
        fd.append("photos", p.blob, p.name || "photo.jpg");
      }
      await apiRequest(`/projects/${item.project_id}/updates`, {
        method: "POST",
        body: fd,
        isFormData: true,
      });
      await removeQueuedUpdate(item.client_uuid);
      synced += 1;
    } catch (err) {
      // Remove permanently invalid 4xx payloads (other than 401/408/429) so queue doesn't stall
      if (err.status && err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status)) {
        await removeQueuedUpdate(item.client_uuid);
      }
      failed += 1;
    }
  }
  return { synced, failed, remaining: (await listQueuedUpdates(projectId)).length };
}
