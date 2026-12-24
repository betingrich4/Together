// Server-side TTL cache (module scope). Shared per server instance.
type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();

export async function cached<T>(
  key: string,
  ttlSeconds: number | ((v: T) => number),
  fn: () => Promise<T>,
): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await fn();
  const ttl = typeof ttlSeconds === "function" ? ttlSeconds(value) : ttlSeconds;
  store.set(key, { value, expires: Date.now() + ttl * 1000 });
  if (store.size > 500) {
    const first = store.keys().next().value;
    if (first) store.delete(first);
  }
  return value;
}
