// Keeps one device in step with the server: polling always runs, Realtime pokes only make it faster.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Clocked } from "./types";

export type Snapshot<T> = {
  state: T | null;
  online: boolean;        // did the last request succeed
  live: boolean;          // is the Realtime socket joined
  error: string | null;   // refusal from the server, for example NOT_CAPTAIN
  fresh: boolean;         // true until the phase changes for the first time after loading
};

type Options<T> = {
  fetch: (signal: AbortSignal) => Promise<T | { ok: false; error: string }>;
  clock: (state: T) => Clocked;
  interval: (state: T | null, live: boolean) => number;
  realtime?: { client: SupabaseClient; lock: string; channel: (state: T) => string | null };
};

const RETRY = [5000, 10000, 30000];

export class Live<T> {
  private snap: Snapshot<T> = { state: null, online: true, live: false, error: null, fresh: true };
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private pokeTimer?: ReturnType<typeof setTimeout>;
  private inflight: AbortController | null = null;
  private again = false;
  private running = false;
  private lastReply = 0;
  private best = { offset: 0, rtt: Infinity };
  // Realtime
  private topic: string | null = null;
  private channel: RealtimeChannel | null = null;
  private retry?: ReturnType<typeof setTimeout>;
  private tries = 0;
  private releaseLock: (() => void) | null = null;
  private lockRequest: AbortController | null = null;
  private hasLock = false;

  constructor(private o: Options<T>) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.snap;
  /** The server's clock, from the reply that travelled fastest. */
  now = () => Date.now() + this.best.offset;

  start() {
    if (this.running) return;
    this.running = true;
    document.addEventListener("visibilitychange", this.onVisible);
    window.addEventListener("online", this.onOnline);
    window.addEventListener("pageshow", this.onOnline);
    void this.refresh();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    clearTimeout(this.pokeTimer);
    this.inflight?.abort();
    this.inflight = null;
    this.closeSocket();
    document.removeEventListener("visibilitychange", this.onVisible);
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("pageshow", this.onOnline);
  }

  private onVisible = () => { if (document.visibilityState === "visible") this.kick(); };
  private onOnline = () => this.kick();
  /** The network changed: a request stuck on the old one would only time out, so start over. */
  private kick() { this.inflight?.abort(); this.inflight = null; void this.refresh(); }

  refresh = async (): Promise<void> => {
    if (!this.running) return;
    if (this.inflight) { this.again = true; return; }
    clearTimeout(this.timer);
    const me = (this.inflight = new AbortController());
    const sent = Date.now();
    try {
      const reply = await this.o.fetch(me.signal);
      if (this.inflight !== me) return;
      if (isFail(reply)) {
        this.set({ error: reply.error, online: true });
        this.closeSocket();
      } else {
        this.accept(reply, sent);
      }
    } catch (e) {
      if (this.inflight !== me) return;
      this.set({ online: false, error: e instanceof Error && e.message === "NOT_HOST" ? "NOT_HOST" : this.snap.error });
    }
    this.inflight = null;
    if (!this.running) return;
    if (this.again) { this.again = false; void this.refresh(); }
    else this.schedule();
  };

  private schedule() {
    clearTimeout(this.timer);
    if (this.running) this.timer = setTimeout(this.refresh, this.o.interval(this.snap.state, this.snap.live));
  }

  private accept(state: T, sent: number) {
    const c = this.o.clock(state);
    const got = Date.now(), server = Date.parse(c.server_now), rtt = got - sent;
    const offset = server - (sent + rtt / 2);
    // Normally keep the fastest reply. If the two cannot both be right, this device's clock was changed: start again.
    const impossible = Math.abs(offset - this.best.offset) > (rtt + this.best.rtt) / 2 + 250;
    if (rtt <= this.best.rtt || impossible) this.best = { offset, rtt };
    if (server < this.lastReply) { this.set({ online: true }); return; } // an older reply overtaken by a newer one
    this.lastReply = server;
    const prev = this.snap.state;
    const moved = prev !== null && this.o.clock(prev).phase !== c.phase;
    this.set({ state, online: true, error: null, fresh: this.snap.fresh && !moved });
    if (this.o.realtime) this.syncSocket(this.o.realtime.channel(state));
  }

  private set(p: Partial<Snapshot<T>>) {
    this.snap = { ...this.snap, ...p };
    this.listeners.forEach((f) => f());
  }

  // ---------- Realtime: optional, one socket per device, never retried in a tight loop ----------
  private syncSocket(topic: string | null) {
    if (topic === this.topic) return;
    this.closeSocket();
    if (!topic) return;
    this.topic = topic;
    if (!navigator.locks) { this.hasLock = true; this.join(); return; }
    // A second tab waits here, polling, until the first one closes.
    const request = (this.lockRequest = new AbortController());
    navigator.locks.request(this.o.realtime!.lock, { signal: request.signal }, () => {
      if (this.lockRequest !== request) return;
      this.hasLock = true;
      this.join();
      return new Promise<void>((done) => { this.releaseLock = done; });
    }).catch(() => { /* aborted while waiting */ });
  }

  private join() {
    if (!this.topic || !this.hasLock || !this.running) return;
    const { client } = this.o.realtime!;
    const ch = client.channel(this.topic, { config: { private: true } });
    this.channel = ch;
    ch.on("broadcast", { event: "poke" }, () => {
      clearTimeout(this.pokeTimer);
      this.pokeTimer = setTimeout(this.refresh, Math.random() * 150); // do not all refetch in the same instant
    }).subscribe((status) => {
      if (this.channel !== ch) return;
      if (status === "SUBSCRIBED") {
        this.tries = 0;
        this.set({ live: true });
        void this.refresh(); // whatever changed while joining
        return;
      }
      this.channel = null;
      this.set({ live: false });
      setTimeout(() => void client.removeChannel(ch)); // outside its own callback
      this.retry = setTimeout(() => this.join(), RETRY[Math.min(this.tries++, RETRY.length - 1)]);
      this.schedule(); // poll at the faster rate from now on
    });
  }

  private closeSocket() {
    clearTimeout(this.retry);
    const ch = this.channel;
    this.channel = null;
    this.topic = null;
    this.tries = 0;
    if (ch) void this.o.realtime!.client.removeChannel(ch);
    this.lockRequest?.abort();
    this.lockRequest = null;
    this.releaseLock?.();
    this.releaseLock = null;
    this.hasLock = false;
    if (this.snap.live) this.set({ live: false });
  }
}

const isFail = (x: unknown): x is { ok: false; error: string } =>
  typeof x === "object" && x !== null && (x as { ok?: unknown }).ok === false;

export function useLive<T>(make: () => Live<T>): [Snapshot<T>, Live<T>] {
  const ref = useRef<Live<T> | null>(null);
  const live = (ref.current ??= make());
  useEffect(() => { live.start(); return () => live.stop(); }, [live]);
  return [useSyncExternalStore(live.subscribe, live.get), live];
}

/** Re-renders every `step` ms with the server's time. For display only: the database decides what was on time. */
export function useServerNow(now: () => number, step = 100, on = true): number {
  const [t, setT] = useState(now);
  useEffect(() => {
    setT(now());
    if (!on) return;
    const id = setInterval(() => setT(now()), step);
    return () => clearInterval(id);
  }, [now, step, on]);
  return on ? t : now();
}

export type GuessClock = { stage: "off" | "countdown" | "open" | "over"; left: number; countdown: number };
export function guessClock(c: Clocked, now: number): GuessClock {
  if (c.phase !== "guessing" || !c.starts_at || !c.ends_at) return { stage: "off", left: 0, countdown: 0 };
  const start = Date.parse(c.starts_at), end = Date.parse(c.ends_at);
  const left = Math.max(0, Math.min(end - start, end - now));
  if (now < start) return { stage: "countdown", left, countdown: Math.ceil((start - now) / 1000) };
  return { stage: now >= end ? "over" : "open", left, countdown: 0 };
}
