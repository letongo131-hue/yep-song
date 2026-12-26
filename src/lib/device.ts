// Browser storage holds only the QR token and the device ID. Private windows may refuse it, so memory is the fallback.
const memory = new Map<string, string>();
export const store = {
  get(k: string) { try { return localStorage.getItem(k) ?? memory.get(k) ?? null; } catch { return memory.get(k) ?? null; } },
  set(k: string, v: string) { memory.set(k, v); try { localStorage.setItem(k, v); } catch { /* memory only */ } },
  remove(k: string) { memory.delete(k); try { localStorage.removeItem(k); } catch { /* memory only */ } },
};

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); // plain http on a local network has no randomUUID
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function deviceId(key: string): string {
  const old = store.get(key);
  if (old) return old;
  const id = newId();
  store.set(key, id);
  return id;
}
