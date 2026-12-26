type Rgb = [number, number, number];
const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as Rgb;
export type Form = {
  name: string; css: string; flow: number; swell: number;
  deep: Rgb; mid: Rgb; light: Rgb; glint: Rgb; form: [number, number, number, number];
};
const make = (name: string, flow: number, swell: number, form: Form["form"], deep: string, mid: string, light: string, glint: string): Form =>
  ({ name, flow, swell, form, deep: hex(deep), mid: hex(mid), light: hex(light), glint: hex(glint), css: `radial-gradient(circle at 50% 45%, ${mid}, ${deep} 75%)` });

/** The night's own water, before and between the rounds. */
export const CALM = make("Sóng", 0.1, 0.35, [0, 0, 0, 0], "#04141F", "#0E4A62", "#BFEFEA", "#13708A");
export const FORMS: Form[] = [
  make("Mưa", 0.1, 0, [1, 0, 0, 0], "#101E2B", "#3F5B73", "#D5DFE8", "#8FA6BA"),
  make("Sông", 0.3, 0, [0, 1, 0, 0], "#04231F", "#157062", "#E5CF97", "#C79A4B"),
  make("Băng", 0.02, 0, [0, 0, 1, 0], "#08303F", "#2F7E95", "#F2FDFF", "#BDEBF5"),
  make("Sương", 0.06, 0, [0, 0, 0, 1], "#211C2D", "#665C78", "#E9C9CF", "#B98F9F"),
  make("Biển", 0.2, 1, [0, 0, 0, 0], "#030D1E", "#0F3A63", "#A9D3E6", "#FF9F45"),
];
export const formOf = (round: number): Form => FORMS[round - 1] ?? CALM;
