// Original sounds made by tools/make-sfx.mjs. A missing or blocked sound never affects the show.
const NAMES = ["drop", "tick", "lock", "reveal", "wave", "win"] as const;
export type Sound = (typeof NAMES)[number];

let ctx: AudioContext | null = null;
const buffers = new Map<Sound, AudioBuffer>();

export function loadSounds() {
  if (ctx || typeof AudioContext === "undefined") return;
  ctx = new AudioContext();
  for (const n of NAMES)
    fetch(`./sfx/${n}.wav`).then((r) => r.arrayBuffer()).then((b) => ctx!.decodeAudioData(b)).then((b) => buffers.set(n, b)).catch(() => {});
}
export const wakeSounds = () => { void ctx?.resume().catch(() => {}); };
export function play(n: Sound, volume = 1) {
  const b = buffers.get(n);
  if (!ctx || !b || ctx.state !== "running") return;
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = b;
  gain.gain.value = volume;
  source.connect(gain).connect(ctx.destination);
  source.start();
}
