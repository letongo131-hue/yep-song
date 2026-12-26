import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, search, strip } from "../src/lib/vnSearch.ts";

const names = ["Nguyễn Trần Thiện", "Nguyễn Trần Thiên", "Nguyễn Thị Thiện", "Trần Thiện Nguyên",
  "Đặng Thị Đào", "Lê Hoà", "Lê Hòa Bình", "Phạm Thị Thanh Hằng"];
const idx = buildIndex(names.map((name, i) => ({ id: String(i), name })));
const find = (q: string) => search(idx, q).results.map((p) => p.name);
const both = ["Nguyễn Trần Thiên", "Nguyễn Trần Thiện"];

test("no accents, mixed accents and capitals all suggest both people", () => {
  for (const q of ["nguyen tran thien", "nguyễn tran thiên", "NGUYEN TRAN THIEN", "nguyen  trần thiện ", "ng tr thie"])
    assert.deepEqual([...find(q).slice(0, 2)].sort(), [...both].sort(), q);
});
test("the closest accents come first", () => {
  assert.equal(find("nguyễn tran thiên")[0], "Nguyễn Trần Thiên");
  assert.equal(find("nguyen tran thiện")[0], "Nguyễn Trần Thiện");
});
test("đ equals d", () => { assert.deepEqual(find("dang thi dao"), ["Đặng Thị Đào"]); assert.equal(strip("Đỗ"), "do"); });
test("both tone positions match", () => assert.equal(find("lê hòa").length, 2));
test("decomposed text from macOS or iOS matches", () => assert.equal(find("Đặng Thị Đào".normalize("NFD"))[0], "Đặng Thị Đào"));
test("given name first and no spaces both work", () => {
  assert.ok(find("thien tran nguyen").includes("Nguyễn Trần Thiện"));
  assert.deepEqual(find("nguyentranthien").sort(), [...both].sort());
});
test("empty or unknown gives nothing", () => { assert.deepEqual(find("  "), []); assert.deepEqual(find("xyz"), []); });
