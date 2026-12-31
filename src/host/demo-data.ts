// Made-up names for the demo, tests and practice games. No real employee appears here.
const HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Đặng", "Bùi", "Đỗ", "Võ", "Ngô"];
const DEM = ["Văn", "Thị", "Đức", "Minh", "Thanh", "Ngọc", "Hữu", "Trần", "Thuỳ", "Quốc"];
const TEN = ["Thiện", "Thiên", "Đào", "Hằng", "Hoà", "Bình", "Linh", "Tuấn", "Phương", "Quỳnh", "Dũng", "Yến", "Khánh", "Lễ", "Mỹ", "Sơn", "Trang", "Uyên", "Việt", "Ánh"];
const DEPT = ["Kế toán", "Kinh doanh", "Nhân sự", "Kho vận", "Kỹ thuật", "Marketing"];
export function fakeEmployees(count: number) {
  const out: { name: string; dept: string }[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < count; i++) {
    const name = `${HO[(i * 7) % 10]} ${DEM[(i * 3 + Math.floor(i / 10)) % 10]} ${TEN[(i * 11 + Math.floor(i / 7)) % 20]}`;
    const dept = DEPT[(i + Math.floor(i / 6)) % 6];
    if (seen.has(name + dept)) continue;
    seen.add(name + dept);
    out.push({ name, dept });
  }
  return out;
}
export const MASCOTS = ["Cá Chép Mưa", "Rái Cá Sông", "Gấu Băng", "Hạc Sương", "Sứa Đèn Lồng"];
export const HINTS = [
  ["Luôn mang theo ô, kể cả ngày nắng", "Từng thi hát ở hội diễn năm trước"], ["Đi làm bằng xe đạp", "Quê ở miền sông nước"],
  ["Thích phòng họp thật lạnh", "Uống cà phê đá vào mùa đông"], ["Người đến văn phòng sớm nhất", "Hay viết thơ tặng đồng nghiệp"],
  ["Bơi mỗi sáng cuối tuần", "Có một chú mèo tên Sóng"],
];

/** Demo people carry this mark in their department, so the console can always tell them from real staff. */
const MARK = " (demo)";
export const demoPeople = () => fakeEmployees(300).map((p) => ({ name: p.name, dept: p.dept + MARK }));
export const isDemo = (people: { dept: string }[]) => people.length > 0 && people.every((p) => p.dept.endsWith(MARK));
export const demoTables = () => Array.from({ length: 54 }, (_, i) => ({ table_no: i + 1, name: `Bàn ${i + 1}`, competing: i < 52 }));
/** Five rounds. The singers have names nobody else has, so searching for them is quick. */
export function demoRounds<P extends { id: string; name: string }>(people: P[]) {
  const alone = people.filter((p) => people.filter((x) => x.name === p.name).length === 1).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  return MASCOTS.map((mascot, i) => ({ round: i + 1, mascot, singer: alone[(i + 1) * 31 % alone.length].id, hint1: HINTS[i][0], hint2: HINTS[i][1] }));
}
