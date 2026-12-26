import { useEffect, useState } from "react";

/** For the LED operator: the circle must look round and all four corner marks must be visible. */
export function TestPage() {
  const [size, setSize] = useState("");
  useEffect(() => {
    const read = () => {
      const r = devicePixelRatio, w = Math.round(innerWidth * r), h = Math.round(innerHeight * r);
      setSize(`${w} × ${h} px, tỉ lệ ${(w / h).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}:1`);
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return (
    <div className="stage test">
      <i className="corner a" /><i className="corner b" /><i className="corner c" /><i className="corner d" />
      <div className="frame"><div className="safe" /><div className="circle">
        <h1>Ễ Ậ Ỡ Ứ</h1><p className="num">{size}</p><p>Hình này phải tròn</p><p className="small">Chữ nhỏ nhất:<br />Nguyễn Trần Thiện</p>
      </div></div>
    </div>
  );
}
