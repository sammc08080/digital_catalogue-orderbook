// Default size lists for every brand. Each brand can add/remove sizes in Catalogue settings > Sizes.
export const SIZE_GROUPS = [
  {
    name: 'Numbers',
    sizes: ['0', '1', '2', '3', '4', '5', '6', '8', '10', '12', '14', '16', '18', '20', '22', '24', '26', '28', '30', '32', '34', '36', '38'],
  },
  {
    name: 'Standard',
    sizes: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'],
  },
];

export const SIZES = SIZE_GROUPS.flatMap((g) => g.sizes);

export const CUSTOM = 'Custom';

// Default Custom sets for this catalogue (Sizes tab) with default WSP / MRP;
// each new product starts with these: [{ size, wsp, mrp }]
export function brandCustomSets(biz) {
  const g = biz && Array.isArray(biz.size_groups) ? biz.size_groups.find((x) => x.name === CUSTOM) : null;
  if (!g) return [];
  if (Array.isArray(g.sets)) return g.sets.map((x) => ({ size: x.size, pcs: x.pcs || 1, wsp: x.wsp ?? null, mrp: x.mrp ?? null, off: x.off ?? null, base: x.base ?? null, rel: !!x.rel || x.base != null, ...(Array.isArray(x.rates) ? { rates: x.rates } : {}) }));
  return (Array.isArray(g.sizes) ? g.sizes : []).map((size) => ({ size, pcs: 1, wsp: null, mrp: null }));
}

// The brand's own size lists (or the defaults), without the Custom sets
export function brandSizeGroups(biz) {
  const g = biz && Array.isArray(biz.size_groups) && biz.size_groups.length ? biz.size_groups : SIZE_GROUPS;
  return g.filter((x) => x.name !== 'Custom').map((x) => ({ name: x.name, sizes: Array.isArray(x.sizes) ? x.sizes : [] }));
}

export function brandSizes(biz) {
  return brandSizeGroups(biz).flatMap((g) => g.sizes);
}

// Pieces in one size box: normal sizes = 1, a Custom set can hold several (e.g. 18-20-22 = 3)
export function sizePcs(s) {
  if (s && Array.isArray(s.rates) && s.rates.length) return s.rates.length;
  const n = parseInt(s && s.pcs, 10);
  return n >= 1 ? n : 1;
}

// Prices per size: { size, wsp, mrp }. Older saved products used "price" + price_type.
export function sizeWsp(s, p) {
  if (s.wsp != null) return s.wsp;
  if (s.price != null && !(p && p.price_type === 'MRP')) return s.price;
  return null;
}

export function sizeMrp(s, p) {
  if (s.mrp != null) return s.mrp;
  if (s.price != null && p && p.price_type === 'MRP') return s.price;
  return null;
}

// The pieces inside one size box, each with its own rate:
// a set with size rates (S-M-L) -> S, M, L; anything else -> itself (Pcs pieces at one rate)
export function sizeParts(s, p) {
  if (s && Array.isArray(s.rates) && s.rates.length) {
    return s.rates.map((r) => ({ size: r.size, wsp: r.wsp ?? null, mrp: r.mrp ?? null, pcs: 1 }));
  }
  return [{ size: s.size, wsp: sizeWsp(s, p), mrp: sizeMrp(s, p), pcs: sizePcs(s) }];
}

// One set's value on WSP (all its pieces), or null if a rate is missing
export function sizeValue(s, p) {
  const parts = sizeParts(s, p);
  if (parts.some((x) => x.wsp == null)) return null;
  return Math.round(parts.reduce((a, x) => a + Number(x.wsp) * x.pcs, 0) * 100) / 100;
}

// The brand's Custom sets now carry their size rates too

// The catalogue's MRP rule from the Sizes tab: { pct, round, mode: 'mult' | 'end', priority: 'typed' | 'pct' }
export function brandMrpRule(biz) {
  const g = biz && Array.isArray(biz.size_groups) ? biz.size_groups.find((x) => x.name === CUSTOM) : null;
  return (g && g.mrp) || { pct: null, round: null, mode: 'mult', priority: 'typed' };
}

// MRP from WSP + %, then rounded: next multiple of N, or ending in digit N
export function mrpFromRule(wsp, typed, rule) {
  const t = typed == null || typed === '' ? null : Number(typed);
  if (!rule || rule.pct == null || rule.pct === '') return t;
  if (t != null && rule.priority !== 'pct') return t;
  if (wsp == null || wsp === '') return t;
  let v = Math.round(Number(wsp) * (1 + Number(rule.pct) / 100) * 100) / 100;
  const r = rule.round == null || rule.round === '' ? null : Number(rule.round);
  if (r != null && r > 0) {
    if (rule.mode === 'end') {
      const d = Math.round(r) % 10;
      let b = Math.floor(v / 10) * 10 + d;
      if (b < v) b += 10;
      v = b;
    } else {
      v = Math.ceil(Math.round(v * 100) / 100 / r) * r;
    }
  }
  return Math.round(v * 100) / 100;
}

// a product with its MRPs worked out from the catalogue's rule (typed MRPs kept or replaced as set)
export function applyMrpRule(p, rule) {
  if (!rule || rule.pct == null || rule.pct === '') return p;
  return {
    ...p,
    sizes: (p.sizes || []).map((z) => {
      if (Array.isArray(z.rates) && z.rates.length) {
        return { ...z, rates: z.rates.map((r) => ({ ...r, mrp: mrpFromRule(r.wsp, r.mrp, rule) })) };
      }
      return { ...z, mrp: mrpFromRule(sizeWsp(z, p), sizeMrp(z, p), rule) };
    }),
  };
}
