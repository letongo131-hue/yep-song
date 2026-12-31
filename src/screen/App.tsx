// Audience screen: display only. No buttons, links or errors, and nothing here can change the game.
import { lazy, Suspense, useEffect, useState } from "react";
import { Live, useLive } from "../lib/live";
import { anonClient, rpc } from "../lib/supabase";
import { deviceId, store } from "../lib/device";
import { isUuid } from "../lib/format";
import type { Fail, ScreenState } from "../lib/types";
import { Stage } from "./Stage";
import { TestPage } from "./TestPage";
import { loadSounds, wakeSounds } from "./sound";

const Demo = lazy(() => import("./Demo"));
const KEY = "yep-song-screen-key", DEVICE = "yep-song-screen-device";
const client = anonClient();

/** Reads #/key, #/key/test or #/demo/scene, keeps the key and takes it out of the address bar. */
function route(): { page: "show" | "test" | "demo"; scene: string } {
  const [first = "", second = ""] = location.hash.replace(/^#\/?/, "").split("/");
  if (first === "demo") return { page: "demo", scene: second };
  if (isUuid(first)) {
    store.set(KEY, first);
    history.replaceState(null, "", `${location.pathname}#/${second === "test" ? "test" : ""}`);
    return { page: second === "test" ? "test" : "show", scene: "" };
  }
  return { page: first === "test" ? "test" : "show", scene: "" };
}

export function App() {
  const [at, setAt] = useState(route);
  useEffect(() => {
    loadSounds();
    const change = () => { const next = route(); setAt(next); };
    // Fallback when the browser was not started in kiosk mode: any key gives full screen and sound.
    const key = () => { wakeSounds(); if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => {}); };
    window.addEventListener("hashchange", change);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("hashchange", change); window.removeEventListener("keydown", key); };
  }, []);
  if (at.page === "test") return <TestPage />;
  if (at.page === "demo") return <Suspense fallback={null}><Demo key={at.scene} scene={at.scene} /></Suspense>;
  return <Show />;
}

function Show() {
  const [snap, live] = useLive(() => new Live<ScreenState>({
    fetch: (signal) => rpc<ScreenState | Fail>(client, "get_screen_state", { p_key: store.get(KEY), p_device: deviceId(DEVICE) }, signal),
    clock: (s) => s,
    interval: (s) => (s?.loto?.phase === "playing" || s?.loto?.phase === "won" ? 500 : 1000),
    realtime: { client, lock: "yep-song-screen", channel: (s) => s.channel },
  }));
  return <Stage view={snap.state} now={live.now} fresh={snap.fresh} online={snap.online && !snap.error} sound />;
}
