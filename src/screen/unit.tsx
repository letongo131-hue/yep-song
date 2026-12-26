import { createContext, useContext, useEffect, useRef, useState, type RefObject } from "react";

/** One unit is 1/100 of the picture's height. The picture is a centred 16:9 area, so it is 177.8 units wide. */
export const WIDTH = 177.78;
const Unit = createContext(10);
export const UnitProvider = Unit.Provider;
export const useUnit = () => useContext(Unit);

export function useMeasuredUnit(box: RefObject<HTMLElement | null>) {
  const [u, setU] = useState(10);
  useEffect(() => {
    const el = box.current!;
    const read = () => setU(Math.min(el.clientHeight / 100, el.clientWidth / WIDTH) || 10);
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, [box]);
  return u;
}

/** Moves through a sequence at the given times. A page loaded halfway goes straight to the end. */
export function useBeat(times: number[], skip: boolean): number {
  const [beat, setBeat] = useState(skip ? times.length : 0);
  const plan = useRef(times);
  useEffect(() => {
    if (skip) return;
    const ids = plan.current.map((t, i) => setTimeout(() => setBeat(i + 1), t * 1000));
    return () => ids.forEach(clearTimeout);
  }, [skip]);
  return beat;
}

export function useCountUp(target: number, ms = 900, from = target): number {
  const [value, setValue] = useState(from);
  const shown = useRef(from);
  useEffect(() => {
    const start = performance.now(), base = shown.current;
    if (base === target) return;
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, t - start) / ms), e = 1 - (1 - k) ** 3;
      shown.current = Math.round(base + (target - base) * e);
      setValue(shown.current);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target, ms]);
  return value;
}

/** Font size in units that keeps a name inside the given width. */
export const fit = (text: string, width: number, max: number, min = 4.6) => Math.max(min, Math.min(max, width / (Math.max(text.length, 1) * 0.6)));
