// Chunked SecureStore adapter for the Supabase session.
//
// Expo SecureStore rejects/warns on values larger than ~2048 bytes and a
// Supabase session JSON is bigger than that, so a plain setItem could
// silently fail to persist the session. The session then flapped on
// refresh/restart and the login screen blinked. Values are split into
// chunks under a small manifest; plain legacy values still read back.

export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const CHUNK_SIZE = 1800;
const MANIFEST_PREFIX = 'chunked:';

function chunkKey(key: string, index: number): string {
  return `${key}.chunk.${index}`;
}

export function createChunkedSecureStorage(store: KeyValueStore) {
  // Saare kaam ek line mein: token refresh, sign-in aur sign-out
  // ek saath session likh dein to chunks aapas mein ghul kar
  // session kharab kar dete the, aur agle khulne par app khud
  // logout dikhata tha (Varun, 26 Dec 2026). Ek kaam khatm,
  // tabhi dusra shuru.
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function readManifestCount(key: string): Promise<number | null> {
    const raw = await store.getItemAsync(key);
    if (!raw || !raw.startsWith(MANIFEST_PREFIX)) return null;
    const count = Number.parseInt(raw.slice(MANIFEST_PREFIX.length), 10);
    return Number.isFinite(count) && count > 0 ? count : null;
  }

  return {
    getItem(key: string): Promise<string | null> {
      return enqueue(async () => {
        const raw = await store.getItemAsync(key);
        if (!raw) return null;
        if (!raw.startsWith(MANIFEST_PREFIX)) return raw; // legacy plain value
        const count = Number.parseInt(raw.slice(MANIFEST_PREFIX.length), 10);
        if (!Number.isFinite(count) || count <= 0) return null;
        const parts = await Promise.all(
          Array.from({ length: count }, (_, i) => store.getItemAsync(chunkKey(key, i))),
        );
        if (parts.some((part) => part === null)) return null;
        return parts.join('');
      });
    },

    setItem(key: string, value: string): Promise<void> {
      return enqueue(async () => {
        const previousCount = await readManifestCount(key);
        if (value.length <= CHUNK_SIZE) {
          await store.setItemAsync(key, value);
        } else {
          const chunks: string[] = [];
          for (let i = 0; i < value.length; i += CHUNK_SIZE) {
            chunks.push(value.slice(i, i + CHUNK_SIZE));
          }
          await Promise.all(chunks.map((chunk, i) =>
            store.setItemAsync(chunkKey(key, i), chunk)));
          // Manifest last: a crash mid-write never exposes a partial session.
          await store.setItemAsync(key, `${MANIFEST_PREFIX}${chunks.length}`);
        }
        if (previousCount) {
          const kept = value.length <= CHUNK_SIZE ? 0 : Math.ceil(value.length / CHUNK_SIZE);
          for (let i = kept; i < previousCount; i += 1) {
            await store.deleteItemAsync(chunkKey(key, i));
          }
        }
      });
    },

    removeItem(key: string): Promise<void> {
      return enqueue(async () => {
        const count = await readManifestCount(key);
        await store.deleteItemAsync(key);
        if (count) {
          await Promise.all(Array.from({ length: count }, (_, i) =>
            store.deleteItemAsync(chunkKey(key, i))));
        }
      });
    },
  };
}
