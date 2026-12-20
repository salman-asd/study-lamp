import { auth } from "@/lib/firebase";
import { createBlobClient, createIndexedDbBlobStore, type BlobClient, type RemoteResponse } from "@/lib/blobClient";
import { withWebLock } from "@/lib/offline/locks";

let client: BlobClient | null = null;
let clientUid: string | null = null;
let listenersAttached = false;

async function request(method: "GET" | "PUT" | "DELETE", kind: string, key: string, body?: string): Promise<RemoteResponse> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { status: 401, body: {} };
  const response = await fetch(`/api/blobs/${kind}/${key}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body,
  });
  let parsed: unknown = {};
  try { parsed = await response.json(); } catch { /* empty body */ }
  return { status: response.status, body: parsed };
}

/** Per-user singleton (IndexedDB "study-lamp-blobs"). A different signed-in user gets a fresh client. */
export function getBlobClient(uid: string): BlobClient {
  if (!client || clientUid !== uid) {
    client = createBlobClient({ uid, local: createIndexedDbBlobStore(), request });
    clientUid = uid;
    if (typeof window !== "undefined" && !listenersAttached) {
      listenersAttached = true;
      window.addEventListener("pagehide", () => { void client?.flushAll(); });
      window.addEventListener("online", () => { void client?.flushAll(); });
      window.document.addEventListener("visibilitychange", () => {
        if (window.document.visibilityState === "hidden" || window.document.visibilityState === "visible") {
          void client?.flushAll();
        }
      });
    }
  }
  return client;
}

export async function flushLocalBlobs(): Promise<void> {
  if (!client) return;
  const active = client;
  await withWebLock("sl-flush", () => active.flushAll());
}

export async function countDirtyBlobs(): Promise<number> {
  try {
    const store = createIndexedDbBlobStore();
    return (await store.countDirty?.()) ?? 0;
  } catch {
    return 0;
  }
}

/** Call on sign-out: drops every local blob copy. */
export async function clearLocalBlobs(): Promise<void> {
  const active = client;
  client = null; clientUid = null;
  if (active) await active.clearLocal();
  else await createIndexedDbBlobStore().clearAll();
}

/** Best-effort remote delete (trashes the Drive file and drops the pointer). Never throws. */
export async function deleteRemoteBlob(kind: string, key: string): Promise<void> {
  try { await request("DELETE", kind, key); } catch { /* the pointer cleanup in P6 / document delete covers leftovers */ }
}
