// Custom sets with a rate for each size inside the set:
//   Set "S-M-L"  ->  S: WSP 598 (MRP optional), M: WSP 598, L: WSP 598
// 1 set = one piece of each size; the set value is the sizes' WSPs added up.
// Saved as { size: 'S-M-L', custom: true, rates: [{ size, wsp, mrp }], pcs, wsp (per-piece average), mrp: null }

const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
const str = (v) => (v == null ? '' : String(v));

// a saved set in the older form (Pcs + one rate, or Base ± ₹) -> rate rows that give the same amount
function oldToRates(x) {
  const pcs = Math.max(1, parseInt(x.pcs, 10) || 1);
  let wsp = num(x.wsp);
  if (wsp == null && num(x.base) != null) wsp = num(x.base) + (num(x.off) || 0);
  const parts = String(x.size || '').split(/\s*[-,/]\s*/).filter(Boolean);
  const names = pcs === 1 ? [String(x.size || '')] : parts.length === pcs ? parts : Array.from({ length: pcs }, (_, i) => `Pc ${i + 1}`);
  return names.map((size) => ({ size, wsp: str(wsp), mrp: str(num(x.mrp)) }));
}

// saved list -> editor rows: [{ name, rates: [{ size, wsp, mrp }] }]
export function setsToEditor(list) {
  return (Array.isArray(list) ? list : []).filter((x) => x && x.size).map((x) => ({
    name: String(x.size),
    rates: Array.isArray(x.rates) && x.rates.length
      ? x.rates.map((r) => ({ size: str(r.size), wsp: str(r.wsp), mrp: str(r.mrp) }))
      : oldToRates(x),
  }));
}

export function emptyRate() {
  return { size: '', wsp: '', mrp: '' };
}

export function emptySet() {
  return { name: '', rates: [emptyRate()] };
}

// the set's value on WSP (null if any size has no WSP)
export function setValue(rates) {
  const w = rates.map((r) => num(r.wsp));
  return w.length && w.every((v) => v != null) ? Math.round(w.reduce((a, b) => a + b, 0) * 100) / 100 : null;
}

// editor rows -> what gets saved
export function setsFromEditor(sets) {
  return sets
    .map((s) => ({ name: String(s.name).trim(), rates: s.rates.filter((r) => String(r.size).trim()) }))
    .filter((s) => s.name)
    .map((s) => {
      const rates = s.rates.map((r) => ({ size: String(r.size).trim(), wsp: num(r.wsp), mrp: num(r.mrp) }));
      const value = setValue(rates);
      const pcs = rates.length || 1;
      return { size: s.name, rates, pcs, wsp: value == null ? null : Math.round((value / pcs) * 100) / 100, mrp: null };
    });
}

export function checkRateSets(sets, needWsp) {
  const seen = new Set();
  for (const s of sets) {
    const name = String(s.name).trim();
    const filled = s.rates.filter((r) => String(r.size).trim());
    if (!name) {
      if (filled.length) return 'Enter a name for every set (e.g. S-M-L)';
      continue;
    }
    if (seen.has(name.toUpperCase())) return `"${name}" is listed twice`;
    seen.add(name.toUpperCase());
    if (!filled.length) return `Add at least one size rate for ${name}`;
    const sizes = new Set();
    for (const r of filled) {
      const z = String(r.size).trim();
      if (sizes.has(z.toUpperCase())) return `Size ${z} is listed twice in ${name}`;
      sizes.add(z.toUpperCase());
      if (needWsp && num(r.wsp) == null) return `Enter the WSP for ${z} in ${name}`;
      if (r.wsp !== '' && (num(r.wsp) == null || num(r.wsp) < 0)) return `Enter a valid WSP for ${z} in ${name}`;
      if (r.mrp !== '' && (num(r.mrp) == null || num(r.mrp) < 0)) return `Enter a valid MRP for ${z} in ${name}`;
    }
  }
  return '';
}
