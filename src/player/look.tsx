import type { ReactNode } from "react";
import left from "../art/ribbon-left.webp";
import right from "../art/ribbon-right.webp";
import azure from "../art/boat-azure.webp";
import royal from "../art/boat-royal.webp";
import aqua from "../art/boat-aqua.webp";
import violet from "../art/boat-violet.webp";
import swell from "../art/swell-a.webp";

export const Silk = () => (
  <div className="silk" aria-hidden="true">
    <i className="rays" />
    <img className="ribbon l" src={left} alt="" /><img className="ribbon r" src={right} alt="" />
    <i className="glint g1" /><i className="glint g2" /><i className="glint g3" /><i className="glint g4" />
    <i className="veil" />
  </div>
);

/** The invitation's silk ribbons frame the page. While the captain is answering they draw back. */
export function Shell({ table, busy = false, children }: { table?: string; busy?: boolean; children: ReactNode }) {
  return (
    <div className={busy ? "app busy" : "app"}>
      <Silk />
      <header className="top">
        {busy ? null : <p className="event">Tiệc Tất Niên TDV 2026</p>}
        {busy ? null : <i className="rule" aria-hidden="true" />}
        {table && <p className="table-name">{table}</p>}
      </header>
      <main>{children}</main>
    </div>
  );
}

export const Notice = ({ title, script = false, children }: { title: string; script?: boolean; children?: ReactNode }) => (
  <section className="notice" role="status"><h1 className={script ? "script" : undefined}>{title}</h1>{children}</section>
);

/** "Bàn 12" as on the invitation: the word in white, the number in ribbon silk. Other names stay in one style. */
export function TableTitle({ name }: { name: string }) {
  const m = /^(.*\S)\s+(\d{1,3})$/.exec(name);
  if (!m || m[1].length > 12) return <h1 className="table-title"><span>{name}</span></h1>;
  return <h1 className="table-title"><span>{m[1]}</span> <b className="ribbon-text">{m[2]}</b></h1>;
}

const BOATS = [azure, royal, aqua, violet];
/** The same boat, with the same sail colour, that races for this table on the big screen. */
export const MyBoat = ({ no }: { no: number }) => (
  <div className="my-boat" aria-hidden="true">
    <div className="rock"><img src={BOATS[no % 4]} alt="" /><b className="num">{no}</b></div>
    <i style={{ backgroundImage: `url(${swell})` }} />
  </div>
);
