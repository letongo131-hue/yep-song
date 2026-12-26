// The silhouette under the water: the mascot's outline when the picture has a transparent background, else a masked figure.
const SIZE = 512;

function neutral(g: CanvasRenderingContext2D) {
  g.fillStyle = "#fff";
  g.save();
  g.translate(256, 0);
  // a folded paper boat worn as a hat
  g.fill(new Path2D("M0 14 L70 112 L-70 112 Z M-150 84 L-72 112 L72 112 L150 84 L104 168 L-104 168 Z"));
  // head, neck and a wide cape
  g.fill(new Path2D(
    "M-66 150 L66 150 C74 204 58 262 26 288 L28 316 C84 330 138 344 160 392 C178 432 184 476 188 520 L-188 520 C-184 476 -178 432 -160 392 C-138 344 -84 330 -28 316 L-26 288 C-58 262 -74 204 -66 150 Z"));
  // microphone and hand
  g.fill(new Path2D("M70 292 a21 21 0 1 1 40 12 l-6 12 34 84 -22 10 -38 -84 z M96 372 c22 -14 52 -4 56 22 l10 90 -58 14 z"));
  g.restore();
}

function finish(g: CanvasRenderingContext2D): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = out.height = SIZE;
  const o = out.getContext("2d")!;
  o.fillStyle = "#000";
  o.fillRect(0, 0, SIZE, SIZE);
  o.drawImage(g.canvas, 0, 0);
  return out;
}
const blank = () => {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  return c.getContext("2d", { willReadFrequently: true })!;
};

export function neutralFigure() { const g = blank(); neutral(g); return finish(g); }

export async function figureFrom(url: string | null): Promise<HTMLCanvasElement> {
  if (!url) return neutralFigure();
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const g = blank();
    const k = Math.min(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const x = (SIZE - w) / 2, y = SIZE - h;
    g.drawImage(img, x, y, w, h);
    const alpha = (px: number, py: number) => g.getImageData(Math.floor(px), Math.floor(py), 1, 1).data[3];
    if (alpha(x + 2, y + 2) > 40 && alpha(x + w - 3, y + 2) > 40) return neutralFigure(); // a photo with a background has no outline
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, SIZE, SIZE);
    return finish(g);
  } catch { return neutralFigure(); }
}
