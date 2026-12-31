import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildIndex, search } from "../lib/vnSearch";
import type { Employee } from "./api";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}>
      <h2>{title}</h2>{children}
    </dialog>
  );
}

export type Ask = { title: string; body: ReactNode; yes: string; danger?: boolean; run: () => Promise<unknown> | void };
export function Confirm({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={ask.title} onClose={onClose}>
      <div className="body">{ask.body}</div>
      <div className="row end">
        <button autoFocus onClick={onClose}>Quay lại</button>
        <button className={ask.danger ? "danger" : "main"} disabled={busy} onClick={async () => { setBusy(true); await ask.run(); onClose(); }}>{ask.yes}</button>
      </div>
    </Dialog>
  );
}

export function PersonPicker({ people, value, onPick, label }: { people: Employee[]; value: string; onPick: (id: string) => void; label: string }) {
  const [q, setQ] = useState("");
  const index = useMemo(() => buildIndex(people), [people]);
  const found = useMemo(() => search(index, q, 6), [index, q]);
  const chosen = people.find((p) => p.id === value);
  return (
    <div className="picker">
      <label>{label}<input value={q} onChange={(e) => setQ(e.target.value)} placeholder={chosen ? `${chosen.name} (${chosen.dept})` : "Gõ tên, không cần dấu"} autoComplete="off" spellCheck={false} /></label>
      {q && <ul>{found.results.map((p) => <li key={p.id}><button type="button" onClick={() => { onPick(p.id); setQ(""); }}>{p.name} <small>{p.dept}</small></button></li>)}
        {found.total === 0 && <li className="hint">Không thấy tên này.</li>}</ul>}
    </div>
  );
}

export function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  return h;
}
/** Folder the app is served from, for example https://name.github.io/yep-song/ */
/** The copy for rehearsing, served from /thu/. Its QR codes must never be printed. */
export const rehearsal = () => /\/thu\/[^/]*$/.test(location.pathname);
export const site = () => new URL("./", location.href.split("#")[0]).href;
