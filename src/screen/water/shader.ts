export const vertex = /* glsl */ `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`;

// One body of water seen from above. Each round only changes the settings.
export const fragment = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;     // seconds, for things that never stop
uniform float uTravel;   // distance the water has flowed: changing the speed never makes it jump
uniform float uClarity, uPart, uNight, uFigure, uSweep, uSwell;
uniform vec3 uDeep, uMid, uLight, uGlint;
uniform vec4 uForm;      // rain, river, ice, mist
uniform vec4 uRipples[12]; // x, y, age, strength
uniform sampler2D uMask;
out vec4 outColor;

float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { float n = hash(p); return vec2(n, hash(p + n + 7.1)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = turn * p * 2.03 + 3.7; a *= 0.5; } return s; }

float surface(vec2 p) {
  vec2 q = mix(p * 2.4, vec2(p.x * 1.1, p.y * 4.4), uForm.y);
  q.x -= uTravel * (0.5 + uForm.y);
  vec2 warp = vec2(noise(q * 0.9 + uTravel * 0.35), noise(q * 0.9 + 9.2 - uTravel * 0.28));
  float h = fbm(q + warp * 1.7 + vec2(0.0, uTravel * 0.22));
  h += uSwell * 0.32 * sin(p.y * 7.0 + p.x * 2.2 + warp.x * 3.0 - uTravel * 2.4);
  return h;
}
vec2 ring(vec2 d, float age, float speed, float tight) {
  float r = length(d) + 1e-4, x = r - age * speed;
  return d / r * sin(x * tight) * exp(-abs(x) * tight * 0.32);
}
vec2 rain(vec2 p, float scale, float seed) {
  vec2 g = p * scale, id = floor(g), s = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = id + vec2(x, y); float n = hash(c + seed), t = uTime * 0.55 + n * 9.0, k = floor(t), age = fract(t);
    vec2 at = c + 0.15 + 0.7 * hash2(c + k * 3.1 + seed);
    s += ring(g - at, age, 0.75, 26.0) * (1.0 - age) * (1.0 - age);
  }
  return s;
}
// Distance to the nearest crack in the ice
float cracks(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 best = vec2(8.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = hash2(i + g); float d = length(g + o - f);
    if (d < best.x) best = vec2(d, best.x); else if (d < best.y) best.y = d;
  }
  return best.y - best.x;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec2 screen = p;

  // The water opens in the middle and is pushed to both sides.
  float edge = 1e3;
  if (uPart > 0.001) {
    float w = uPart * (0.66 + 0.10 * p.y) + (noise(vec2(p.y * 5.0, uTime * 0.5)) - 0.5) * 0.13 * uPart + (noise(vec2(p.y * 17.0, uTime)) - 0.5) * 0.03;
    edge = abs(p.x) - w;
    p.x -= sign(p.x) * w * 0.55;
  }

  float e = 0.004;
  float h = surface(p);
  vec2 slope = vec2(surface(p + vec2(e, 0.0)) - h, surface(p + vec2(0.0, e)) - h) / e * 0.16;
  for (int i = 0; i < 12; i++) {
    vec4 r = uRipples[i];
    if (r.w > 0.0) slope += ring(screen - r.xy, r.z, 0.26, 62.0) * exp(-r.z * 1.7) * r.w;
  }
  if (uForm.x > 0.01) slope += uForm.x * (rain(p, 5.0, 1.0) * 0.55 + rain(p, 9.0, 4.0) * 0.28);

  float light = 0.0;
  vec2 q = p * 3.1 + slope * 0.35 - uTravel * 0.12;
  float a = noise(q * 1.7 + uTravel * 0.5), b = noise(q * 2.3 - uTravel * 0.42 + 4.0);
  light = pow(1.0 - abs(a - b), 9.0);                                   // caustic net

  float lift = smoothstep(0.25, 0.85, h);
  vec3 col = mix(uDeep, uMid, lift * 0.75 + 0.12 * (screen.y + 0.5));
  col += uLight * light * (0.16 + 0.16 * lift) * (1.0 - 0.7 * uForm.w);

  // The singer below the surface
  if (uFigure > 0.001) {
    vec2 m = vec2(screen.x, screen.y + 0.02) / 0.94 + 0.5 + slope * mix(0.085, 0.022, uClarity);
    float lod = mix(5.0, 1.2, smoothstep(0.1, 0.6, uClarity));
    float body = (m.x > 0.0 && m.x < 1.0 && m.y < 1.0) ? textureLod(uMask, vec2(m.x, max(m.y, 0.02)), lod).r : 0.0;
    float halo = exp(-dot(screen * vec2(1.5, 1.15), screen * vec2(1.5, 1.15)) * 5.0);
    col += mix(uMid, uLight, 0.45) * halo * (0.22 + 0.55 * uClarity) * uFigure;
    col = mix(col, mix(vec3(0.03, 0.15, 0.40), uDeep * uDeep, 0.35), body * uFigure * mix(0.52, 0.97, smoothstep(0.1, 0.6, uClarity)));
  }

  vec3 n = normalize(vec3(-slope, 0.55));
  float shine = pow(max(dot(n, normalize(vec3(0.25, 0.55, 0.8))), 0.0), 46.0);
  col += uLight * shine * 0.42;
  col += uGlint * pow(max(dot(n, normalize(vec3(-0.45, 0.2, 0.8))), 0.0), 70.0) * 0.55;

  if (uForm.z > 0.01) {                                                  // ice
    vec2 c = p * 2.1 + (vec2(noise(p * 6.0), noise(p * 6.0 + 5.0)) - 0.5) * 0.35;
    float big = cracks(c), fine = cracks(c * 2.7 + 11.0);
    float frost = fbm(p * 7.0);
    vec3 ice = mix(col, uLight, 0.04 + 0.18 * smoothstep(0.35, 0.8, frost));
    ice += uLight * (smoothstep(0.045, 0.0, big) * 0.55 + smoothstep(0.03, 0.0, fine) * 0.16 * frost);
    col = mix(col, ice, uForm.z);
  }
  if (uForm.w > 0.01) {                                                  // mist
    float fog = fbm(vec2(screen.x * 1.5 - uTime * 0.045, screen.y * 2.8 + uTime * 0.012) + fbm(screen * 2.0 + uTime * 0.03));
    float clear = 1.0 - 0.75 * uFigure * uClarity * exp(-dot(screen, screen) * 7.0);
    col = mix(col, mix(uMid, uLight, 0.55), smoothstep(0.34, 0.86, fog) * 0.62 * uForm.w * clear);
  }

  if (uSweep > 0.0 && uSweep < 1.0) {                                    // one wave crossing the wall
    float x = screen.x - mix(-1.5, 1.6, uSweep) + 0.12 * sin(screen.y * 4.0) + (h - 0.5) * 0.16;
    float body = exp(-x * x * 9.0), crest = smoothstep(0.10, 0.0, abs(x - 0.16));
    col = mix(col, mix(uMid, uLight, 0.35), body * 0.75);
    col += uLight * crest * (0.35 + 0.65 * fbm(screen * 14.0 + uTime));
  }

  col *= mix(1.0, 0.86, uNight);

  if (edge < 0.2) {
    float inside = smoothstep(0.012, -0.012, edge);
    float grain = fbm(vec2(screen.x * 3.0, screen.y * 9.0) + noise(screen * 4.0));   // warm sand in full sun
    vec3 bed = mix(vec3(0.90, 0.68, 0.38), vec3(1.0, 0.93, 0.74), smoothstep(0.25, 0.75, grain));
    bed += vec3(0.07) * sin((screen.y + 0.03 * sin(screen.x * 7.0) + 0.05 * noise(screen * 5.0)) * 62.0);   // ripple marks
    bed += vec3(0.10, 0.09, 0.05) * exp(-dot(screen, screen) * 4.0);
    bed = mix(bed, uMid, 0.35 * smoothstep(-0.10, 0.0, edge));
    col = mix(col, bed, inside);
    float foam = exp(-abs(edge) * 34.0) * (0.08 + 0.9 * fbm(vec2(edge * 20.0, screen.y * 12.0 - uTime * 1.6)));
    col += uLight * foam * smoothstep(0.0, 0.15, uPart) * 0.9;
  }
  col *= 1.0 - 0.07 * dot(screen, screen);
  outColor = vec4(pow(max(col, 0.0), vec3(0.92)), 1.0);
}`;
