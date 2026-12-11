// Custom sets with a rate for each size inside the set:
//   Set "S-M-L"  ->  S: WSP 568, M: WSP 598, L: WSP 628 (MRP optional)
// With "Use base rate": one Base WSP for the product, and each size gets ± ₹ from it
//   (Base 598: S -30 = 568, M 0 = 598, L +30 = 628). Base can be left empty to type WSP directly,
//   or (in defaults) to be filled on each product.
// 1 set = one piece of each size; the set value is the sizes' WSPs added up.
// Saved as { size, custom: true, rates: [{ size, wsp, mrp, off }], base, rel, pcs, wsp (per-piece average), mrp: null }

const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
const str = (v) => (v == null ? '' : String(v));
const r2 = (n) => Math.round(n * 100) / 100;

// a saved set in the older form (Pcs + one rate, or Base ± ₹) -> rate rows that give the same amount
function oldToRates(x) {
  const pcs = Math.max(1, parseInt(x.pcs, 10) || 1);
  let wsp = num(x.wsp);
  if (wsp == null && num(x.base) != null) wsp = num(x.base) + (num(x.off) || 0);
  const parts = String(x.size || '').split(/\s*[-,/]\s*/).filter(Boolean);
  const names = pcs === 1 ? [String(x.size || '')] : parts.length === pcs ? parts : Array.from({ length: pcs }, (_, i) => `Pc ${i + 1}`);
  return names.map((size) => ({ size, wsp: str(wsp), mrp: str(num(x.mrp)), off: str(num(x.off)) }));
}

// saved list -> editor: { useBase, base, sets: [{ name, rates: [{ size, wsp, mrp, off }] }] }
export function setsToEditor(list) {
  const arr = (Array.isArray(list) ? list : []).filter((x) => x && x.size);
  const useBase = arr.some((x) => x.rel || num(x.base) != null);
  const withBase = arr.find((x) => num(x.base) != null);
  return {
    useBase,
    base: withBase ? str(num(withBase.base)) : '',
    sets: arr.map((x) => ({
      name: String(x.size),
      rates: Array.isArray(x.rates) && x.rates.length
        ? x.rates.map((r) => ({ size: str(r.size), wsp: str(r.wsp), mrp: str(r.mrp), off: str(r.off) }))
        : oldToRates(x),
    })),
  };
}

export function emptyRate() {
  return { size: '', wsp: '', mrp: '', off: '' };
}

export function emptySet() {
  return { name: '', rates: [emptyRate()] };
}

// does this editor work out WSP from Base ± ₹ ?  (defaults always do when ticked; a product only once Base is filled)
export function usesPattern(ed, defaults) {
  return !!ed.useBase && (defaults || num(ed.base) != null);
}

// WSP of one size row
export function rowWsp(ed, r, defaults) {
  if (usesPattern(ed, defaults)) {
    const b = num(ed.base);
    if (b == null) return null; // defaults without Base: filled on each product
    return r2(b + (num(r.off) || 0));
  }
  return num(r.wsp);
}

// the set's value on WSP (null if any size has no WSP)
export function setValue(ed, rates, defaults) {
  const w = rates.map((r) => rowWsp(ed, r, defaults));
  return w.length && w.every((v) => v != null) ? r2(w.reduce((a, b) => a + b, 0)) : null;
}

// editor -> what gets saved
export function setsFromEditor(ed, defaults) {
  const pattern = usesPattern(ed, defaults);
  const base = ed.useBase ? num(ed.base) : null;
  return ed.sets
    .map((s) => ({ name: String(s.name).trim(), rates: s.rates.filter((r) => String(r.size).trim()) }))
    .filter((s) => s.name)
    .map((s) => {
      const rates = s.rates.map((r) => ({
        size: String(r.size).trim(),
        wsp: rowWsp(ed, r, defaults),
        mrp: num(r.mrp),
        off: ed.useBase ? (num(r.off) == null ? (pattern ? 0 : null) : num(r.off)) : null,
      }));
      const pcs = rates.length || 1;
      const all = rates.every((r) => r.wsp != null);
      const total = rates.reduce((a, r) => a + (r.wsp || 0), 0);
      return { size: s.name, rates, pcs, wsp: all ? r2(total / pcs) : null, mrp: null, base, rel: !!ed.useBase };
    });
}

export function checkRateSets(ed, needWsp, defaults) {
  const pattern = usesPattern(ed, defaults);
  if (ed.useBase && ed.base !== '' && (num(ed.base) == null || num(ed.base) < 0)) return 'Enter a valid Base WSP';
  const seen = new Set();
  for (const s of ed.sets) {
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
      if (pattern) {
        if (r.off !== '' && num(r.off) == null) return `Enter a valid ± ₹ for ${z} in ${name}`;
        const w = rowWsp(ed, r, defaults);
        if (w != null && w < 0) return `WSP for ${z} in ${name} comes out below ₹0`;
      } else {
        if (needWsp && num(r.wsp) == null) return `Enter the WSP for ${z} in ${name}`;
        if (r.wsp !== '' && (num(r.wsp) == null || num(r.wsp) < 0)) return `Enter a valid WSP for ${z} in ${name}`;
      }
      if (r.mrp !== '' && (num(r.mrp) == null || num(r.mrp) < 0)) return `Enter a valid MRP for ${z} in ${name}`;
    }
  }
  return '';
}
