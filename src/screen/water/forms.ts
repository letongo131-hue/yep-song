type Rgb = [number, number, number];
const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as Rgb;
export type Form = {
  name: string; css: string; flow: number; swell: number;
  deep: Rgb; mid: Rgb; light: Rgb; glint: Rgb; form: [number, number, number, number];
};
const make = (name: string, flow: number, swell: number, form: Form["form"], deep: string, mid: string, light: string, glint: string): Form =>
  ({ name, flow, swell, form, deep: hex(deep), mid: hex(mid), light: hex(light), glint: hex(glint), css: `radial-gradient(circle at 50% 45%, ${mid}, ${deep} 75%)` });

/** The night's own water, before and between the rounds. Every form is sunlit: bright, clear and cheerful. */
export const CALM = make("Sóng", 0.1, 0.35, [0, 0, 0, 0], "#0B86D8", "#2FC4F0", "#F6FFFF", "#FFE9A8");
export const FORMS: Form[] = [
  make("Mưa", 0.1, 0, [1, 0, 0, 0], "#3C96DC", "#7CCBF4", "#FFFFFF", "#E6F7FF"),
  make("Sông", 0.3, 0, [0, 1, 0, 0], "#0DAA98", "#4FDDBB", "#FFF8D2", "#FFD66B"),
  make("Băng", 0.02, 0, [0, 0, 1, 0], "#4DB9E6", "#A2E6F8", "#FFFFFF", "#E2FBFF"),
  make("Sương", 0.06, 0, [0, 0, 0, 1], "#8C93E4", "#E0B4E2", "#FFEFF2", "#FFD0C4"),
  make("Biển", 0.2, 1, [0, 0, 0, 0], "#0A78DC", "#25AEF5", "#EFFCFF", "#FFC861"),
];
export const formOf = (round: number): Form => FORMS[round - 1] ?? CALM;
