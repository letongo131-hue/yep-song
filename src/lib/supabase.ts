import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const local = import.meta.env.DEV ? "http://localhost:54329" : "";
const url: string = import.meta.env.VITE_SUPABASE_URL || local;
const key: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || (local && "local");
export const configured = Boolean(url && key);

/** Players and the audience screen never sign in, even in a browser where the host is signed in. */
export const anonClient = () =>
  createClient(url || "http://localhost", key || "missing", { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

export const hostClient = () =>
  createClient(url || "http://localhost", key || "missing", { auth: { storageKey: "yep-song-host", detectSessionInUrl: false } });

/** Calls one public function. Throws on network trouble and on errors raised by the database. */
export async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  const timeout = new AbortController();
  const stop = () => timeout.abort();
  const timer = setTimeout(stop, 6000);
  signal?.addEventListener("abort", stop);
  try {
    const { data, error } = await client.rpc(fn, args).abortSignal(timeout.signal);
    if (error) throw new Error(error.message);
    return data as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
