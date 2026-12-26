import { useMemo, useState } from "react";
import { search, type Person } from "../lib/vnSearch";
import type { Directory } from "./directory";

export function Search({ dir, past, onPick }: { dir: Directory | null; past: string[]; onPick: (p: Person) => void }) {
  const [query, setQuery] = useState("");
  const { results, total } = useMemo(() => (dir ? search(dir.index, query) : { results: [], total: 0 }), [dir, query]);
  if (!dir) return <p className="lead" role="status">Đang tải danh sách tên…</p>;
  return (
    <div className="search">
      <label htmlFor="q">Ai đang hát?</label>
      <input id="q" type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gõ tên, không cần dấu"
        autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} enterKeyHint="search" maxLength={60} />
      <ul className="results">
        {results.map((p) => {
          const gone = past.includes(p.id);
          return (
            <li key={p.id}>
              <button disabled={gone} onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); onPick(p); }}>
                <span>{p.name}</span>
                {(p.dept || gone) && <small>{[p.dept, gone && "đã hát"].filter(Boolean).join(", ")}</small>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="weak" role="status">
        {total > results.length ? `Còn ${total - results.length} người nữa, gõ thêm tên nhé`
          : query.trim() && total === 0 ? "Không thấy tên này. Thử gõ tên hoặc họ thôi nhé." : ""}
      </p>
    </div>
  );
}
