// CMYK (0-100 %) <-> screen colour. Screens show RGB, so this is the closest on-screen match.
const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));

export function cmykToHex(c, m, y, k) {
  const C = clamp(c) / 100;
  const M = clamp(m) / 100;
  const Y = clamp(y) / 100;
  const K = clamp(k) / 100;
  const to = (v) => Math.round(255 * (1 - v) * (1 - K)).toString(16).padStart(2, '0');
  return '#' + to(C) + to(M) + to(Y);
}

export function cmykLabel(c, m, y, k) {
  return `C${clamp(c)} M${clamp(m)} Y${clamp(y)} K${clamp(k)}`;
}

// screen colour -> CMYK (0-100 %), used when the colour picker is used.
// Like design software, it uses all four inks: light colours get little or no black (K),
// dark colours get more, so C, M and Y are not forced to 0.
export function hexToCmyk(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return { c: '0', m: '0', y: '0', k: '0' };
  const c0 = 1 - parseInt(m[1], 16) / 255;
  const m0 = 1 - parseInt(m[2], 16) / 255;
  const y0 = 1 - parseInt(m[3], 16) / 255;
  const full = Math.min(c0, m0, y0); // the most black that could be used
  if (full >= 0.999) return { c: '0', m: '0', y: '0', k: '100' };
  const k = full * full; // black grows with darkness
  const f = (v) => String(Math.max(0, Math.min(100, Math.round(((v - k) / (1 - k)) * 100))));
  return { c: f(c0), m: f(m0), y: f(y0), k: String(Math.round(k * 100)) };
}

// HSL (hue 0-360, sat 0-100, light 0-100) -> #rrggbb
export function hslToHex(h, s, l) {
  const S = s / 100;
  const L = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return '#' + to(f(0)) + to(f(8)) + to(f(4));
}

export function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return { h: 0, s: 0, l: 50 };
  const r = parseInt(m[1], 16) / 255;
  const g = parseInt(m[2], 16) / 255;
  const b = parseInt(m[3], 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}
