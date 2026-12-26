import { useEffect, useRef, useState } from "react";
import { Mesh, Program, Renderer, Texture, Triangle } from "ogl";
import { fragment, vertex } from "./shader";
import type { Form } from "./forms";
import { figureFrom, neutralFigure } from "./figure";

export type WaterSettings = { form: Form; clarity: number; part: number; night: number; figure: number; still: boolean };
type Ripple = { x: number; y: number; born: number; strength: number };

export class WaterEngine {
  private target: WaterSettings | null = null;
  private now: { clarity: number; part: number; night: number; figure: number; flow: number; swell: number; colours: number[]; form: number[] } | null = null;
  private ripples: Ripple[] = [];
  private sweepFrom = -1;
  private raf = 0;
  private last = 0;
  private travel = 0;
  private scale = 0.6;
  private frames: number[] = [];
  private renderer: Renderer;
  private mesh: Mesh;
  private program: Program;
  private texture: Texture;
  private observer: ResizeObserver;

  constructor(private box: HTMLElement, lost: () => void) {
    this.renderer = new Renderer({ dpr: 1, alpha: false, antialias: false, depth: false, webgl: 2, powerPreference: "high-performance" });
    const { gl } = this.renderer;
    if (!this.renderer.isWebgl2) throw new Error("WebGL 2 missing");
    this.texture = new Texture(gl, { image: neutralFigure(), generateMipmaps: true, minFilter: gl.LINEAR_MIPMAP_LINEAR });
    const v3 = () => ({ value: [0, 0, 0] }), f = (value = 0) => ({ value });
    this.program = new Program(gl, {
      vertex, fragment, depthTest: false,
      uniforms: {
        uRes: { value: [1, 1] }, uTime: f(), uTravel: f(), uClarity: f(), uPart: f(), uNight: f(), uFigure: f(), uSweep: f(), uSwell: f(),
        uDeep: v3(), uMid: v3(), uLight: v3(), uGlint: v3(), uForm: { value: [0, 0, 0, 0] },
        uRipples: { value: Array.from({ length: 12 }, () => [0, 0, 0, 0]) }, uMask: { value: this.texture },
      },
    });
    if (!gl.getProgramParameter(this.program.program, gl.LINK_STATUS)) throw new Error("shader failed");
    this.mesh = new Mesh(gl, { geometry: new Triangle(gl), program: this.program });
    gl.canvas.addEventListener("webglcontextlost", lost);
    box.appendChild(gl.canvas);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(box);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  set(s: WaterSettings) { this.target = s; }
  async figure(url: string | null) { const c = await figureFrom(url); this.texture.image = c; this.texture.needsUpdate = true; }
  /** x, y in screen heights from the centre, y up */
  drop(x: number, y: number, strength = 1) {
    this.ripples.push({ x, y, born: performance.now(), strength });
    if (this.ripples.length > 12) this.ripples.shift();
  }
  sweep() { this.sweepFrom = performance.now(); }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.renderer.gl.canvas.remove();
    this.renderer.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private resize() {
    const w = Math.max(1, Math.round(this.box.clientWidth * this.scale)), h = Math.max(1, Math.round(this.box.clientHeight * this.scale));
    this.renderer.setSize(w, h);
    Object.assign(this.renderer.gl.canvas.style, { width: "100%", height: "100%", display: "block" });
    this.program.uniforms.uRes.value = [w, h];
  }

  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const raw = this.last ? t - this.last : 16;
    this.last = t;
    const dt = Math.min(raw, 100) / 1000;
    if (raw < 500) this.measure(raw);
    const s = this.target;
    if (!s) return;
    const goal = {
      clarity: s.clarity, part: s.part, night: s.night, figure: s.figure,
      flow: s.still ? 0.008 : s.form.flow, swell: s.still ? s.form.swell * 0.25 : s.form.swell,
      colours: [s.form.deep, s.form.mid, s.form.light, s.form.glint].flat(),
      form: s.still ? [0, s.form.form[1], s.form.form[2], s.form.form[3]] : s.form.form,
    };
    if (!this.now) this.now = { ...goal, colours: [...goal.colours], form: [...goal.form] };
    const n = this.now;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const slow = ease(1.6), quick = ease(2.6);
    for (const k of ["clarity", "night", "figure", "flow", "swell"] as const) n[k] += (goal[k] - n[k]) * slow;
    n.part += (goal.part - n.part) * quick;
    n.colours.forEach((c, i) => { n.colours[i] = c + (goal.colours[i] - c) * slow; });
    n.form.forEach((c, i) => { n.form[i] = c + (goal.form[i] - c) * slow; });
    this.travel += n.flow * dt;

    const u = this.program.uniforms;
    u.uTime.value = (t / 1000) % 3600;
    u.uTravel.value = this.travel;
    u.uClarity.value = n.clarity; u.uPart.value = n.part; u.uNight.value = n.night; u.uFigure.value = n.figure; u.uSwell.value = n.swell;
    u.uDeep.value = n.colours.slice(0, 3); u.uMid.value = n.colours.slice(3, 6); u.uLight.value = n.colours.slice(6, 9); u.uGlint.value = n.colours.slice(9, 12);
    u.uForm.value = n.form;
    this.ripples = this.ripples.filter((r) => t - r.born < 3200);
    u.uRipples.value = Array.from({ length: 12 }, (_, i) => {
      const r = this.ripples[i];
      return r ? [r.x, r.y, Math.max(0, t - r.born) / 1000, r.strength] : [0, 0, 0, 0];
    });
    const sweep = this.sweepFrom < 0 ? 0 : (t - this.sweepFrom) / 2600;
    u.uSweep.value = sweep > 1 ? 0 : sweep;
    this.renderer.render({ scene: this.mesh });
  };

  /** Draw fewer pixels if this laptop cannot keep up. */
  private measure(ms: number) {
    this.frames.push(ms);
    if (this.frames.length < 90) return;
    const mean = this.frames.reduce((a, b) => a + b) / this.frames.length;
    this.frames = [];
    const next = mean <= 20 ? this.scale : this.scale > 0.4 ? 0.4 : mean > 40 ? 0.25 : this.scale;
    if (next < this.scale) { this.scale = next; this.resize(); }
  }
}

export function Water({ settings, mascot, engine }: { settings: WaterSettings; mascot: string | null; engine: { current: WaterEngine | null } }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    try { engine.current = new WaterEngine(box.current!, () => setFailed(true)); } catch { setFailed(true); }
    return () => { engine.current?.destroy(); engine.current = null; };
  }, [engine, failed]);
  useEffect(() => { engine.current?.set(settings); });
  useEffect(() => { void engine.current?.figure(mascot); }, [mascot, engine]);
  return <div className="water" ref={box} style={{ background: settings.form.css }} />;
}
