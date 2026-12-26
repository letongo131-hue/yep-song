// Made-up names for tests and practice games. No real employee appears here.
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
