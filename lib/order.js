import { sizePcs, sizeParts, sizeValue } from './sizes';
import { agentLine } from './client';
import { gstPercent, round2 } from './gst';

// Quantity for one product: 1 article x colours x sizes, then x sets
export function lineQty(p, s) {
  if (!s || !s.on) return { pcs: 0, amount: null, formula: '' };
  const colourCount = (p.colours || []).length ? s.colours.length : 1;
  const sizes = (p.sizes || []).filter((z) => s.sizes.includes(z.size));
  const sets = Math.max(0, parseInt(s.sets, 10) || 0);
  // a Custom set like "18-20-22" can hold several pieces (Pcs)
  const sizePieces = sizes.reduce((a, z) => a + sizePcs(z), 0);
  const perSet = colourCount * sizePieces;
  const pcs = perSet * sets;
  let amount = null;
  const values = sizes.map((z) => sizeValue(z, p));
  if (sizes.length && values.every((v) => v != null)) {
    amount = values.reduce((a, v) => a + v, 0) * colourCount * sets;
  }
  const formula = (p.colours || []).length
    ? `1 × ${colourCount} = ${colourCount}, ${colourCount} × ${sizePieces} = ${perSet} pcs × ${sets} set${sets === 1 ? '' : 's'} = ${pcs} pcs`
    : `1 × ${sizePieces} = ${perSet} pcs × ${sets} set${sets === 1 ? '' : 's'} = ${pcs} pcs`;
  return { pcs, amount, formula, colourCount, sizes, sets, perSet };
}

// Checks every ticked product before the PDF is made
export function checkOrder(products, sel) {
  const lines = products.filter((p) => sel[p.id] && sel[p.id].on && p.in_stock);
  if (!lines.length) return { error: 'Tick at least one product image to order.' };
  for (const p of lines) {
    const s = sel[p.id];
    if ((p.colours || []).length && !s.colours.length) return { error: `Select a colour for ${p.art_no}` };
    if (!s.sizes.length) return { error: `Select a size for ${p.art_no}` };
    if (!(parseInt(s.sets, 10) >= 1)) return { error: `Enter the number of sets for ${p.art_no}` };
  }
  return { lines };
}

// Short order summary for the brand's WhatsApp chat (the PDF is shared separately)
export function orderText(brand, customer, lines, categories, sel, showMrp) {
  const rs = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const out = [`*ORDER FORM - ${brand.name}*`];
  if (brand.gst_number) out.push(`Company GST: ${brand.gst_number}`);
  out.push('', `Buyer: ${customer.name}`);
  if (String(customer.contact_person || '').trim()) out.push(`Contact person: ${customer.contact_person.trim()}`);
  out.push(`Contact: ${customer.phone}`);
  if (String(customer.gst || '').trim()) out.push(`GST: ${customer.gst.trim()}`);
  if (String(customer.address || '').trim()) out.push(`Address: ${customer.address.trim()}`);
  if (String(customer.note || '').trim()) out.push(`Note: ${customer.note.trim()}`);
  if (customer.agent && customer.agent.name) out.push(`*${agentLine(customer.agent)}*`);
  out.push('');
  const rep = orderRows(lines, sel, categories, brand.gst_slabs);
  const colourNo = {};
  for (const r of rep.rows) {
    let colour = '';
    if (r.colour) {
      const key = r.art + '|' + r.colour.value;
      if (!colourNo[key]) colourNo[key] = Object.keys(colourNo).filter((k) => k.startsWith(r.art + '|')).length + 1;
      colour = ` | ${r.colour.name ? r.colour.name : 'Colour ' + colourNo[key]}`;
    }
    out.push(`${r.sr}. ${r.art}${colour} | ${r.size}`);
    out.push(r.rate != null
      ? `   Qty ${r.qty} x ${rs(r.rate)} = ${rs(r.amount)} + GST ${r.gstPct}% ${rs(r.gst)} = ${rs(r.total)}`
      : `   Qty ${r.qty} (no WSP)`);
    if (showMrp && r.mrpText) out.push(`   MRP ${r.mrpText}`);
  }
  out.push('');
  out.push(`Total qty: ${rep.totalQty}`);
  out.push(`Taxable value: ${rs(rep.taxable)}`);
  out.push(`GST: ${rs(rep.totalGst)}`);
  out.push(`*Grand total: ${rs(rep.grandTotal)}*`);
  out.push('(Order PDF shared separately)');
  return out.join('\n');
}

// Consolidated report: sizes of the same article + colour + rate clubbed into one row, with GST
export function orderRows(lines, sel, categories, slabs) {
  const rows = [];
  let totalQty = 0;
  let taxable = 0;
  let totalGst = 0;
  let allPriced = true;
  for (const p of lines) {
    const s = sel[p.id];
    const q = lineQty(p, s);
    const colours = (p.colours || []).length
      ? p.colours.map((c, i) => ({ c, i })).filter((x) => s.colours.includes(x.i)).map((x) => x.c)
      : [null];
    const c = (categories || []).find((x) => x.id === p.category_id);
    for (const col of colours) {
      // group this colour's sizes by rate, keeping size order
      const groups = [];
      // a set with size rates is split into its sizes, so each piece gets its own rate (and GST)
      for (const z of q.sizes) {
        for (const part of sizeParts(z, p)) {
          const rate = part.wsp;
          let g = groups.find((x) => x.rate === (rate == null ? null : Number(rate)));
          if (!g) { g = { rate: rate == null ? null : Number(rate), sizes: [], pieces: 0, mrps: [] }; groups.push(g); }
          g.sizes.push(part.pcs > 1 ? `${part.size} (${part.pcs} pcs)` : part.size);
          g.pieces += part.pcs;
          if (part.mrp != null) g.mrps.push({ size: part.size, mrp: Number(part.mrp) });
        }
      }
      for (const g of groups) {
        const qty = g.pieces * q.sets;
        const amount = g.rate == null ? null : round2(g.rate * qty);
        const gstPct = gstPercent(g.rate, slabs);
        const gst = amount == null ? null : round2((amount * gstPct) / 100);
        const total = amount == null ? null : round2(amount + gst);
        totalQty += qty;
        if (amount == null) allPriced = false;
        else { taxable += amount; totalGst += gst; }
        rows.push({
          sr: rows.length + 1, art: p.art_no, category: c ? c.name : '', colour: col,
          sizes: g.sizes, size: g.sizes.join(', '), qty, rate: g.rate, amount, gstPct, gst, total,
          mrps: g.mrps, mrpText: mrpText(g.mrps),
        });
      }
    }
  }
  taxable = round2(taxable);
  totalGst = round2(totalGst);
  return { rows, totalQty, taxable, totalGst, grandTotal: round2(taxable + totalGst), totalAmt: taxable, allPriced };
}

// "Rs. 999" when every size has the same MRP, else "S 899, M 999"
export function mrpText(mrps) {
  if (!mrps || !mrps.length) return '';
  const f = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return mrps.every((x) => x.mrp === mrps[0].mrp) ? f(mrps[0].mrp) : mrps.map((x) => `${x.size} ${f(x.mrp)}`).join(', ');
}

// MRP table for the order (Show MRP ticked): one row per article + size that has an MRP
export function mrpList(rows) {
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    for (const m of r.mrps || []) {
      const key = r.art + '|' + m.size;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ art: r.art, size: m.size, mrp: m.mrp });
    }
  }
  return out;
}

// Order / Estimate PDF rows: one row per article. The size box shows one set's sizes with WSP (and MRP);
// Qty, GST and Total cover all chosen colours x sets. GST is worked out per piece by the brand's GST slabs.
export function estimateRows(lines, sel, categories, slabs) {
  const rows = [];
  let totalQty = 0;
  let taxable = 0;
  let totalGst = 0;
  let allPriced = true;
  for (const p of lines) {
    const s = sel[p.id];
    const q = lineQty(p, s);
    const colours = (p.colours || []).length
      ? p.colours.map((c, i) => ({ c, i })).filter((x) => s.colours.includes(x.i))
        .map((x) => ({ ...x.c, name: String(x.c.name || '').trim() || `Colour ${x.i + 1}` }))
      : [];
    const cat = (categories || []).find((x) => x.id === p.category_id);
    const parts = [];
    for (const z of q.sizes) for (const part of sizeParts(z, p)) parts.push(part);
    const times = (colours.length || 1) * q.sets;
    const priced = parts.length > 0 && parts.every((x) => x.wsp != null);
    let amount = null;
    let gst = null;
    const pcts = [];
    if (priced) {
      let a = 0;
      let g = 0;
      for (const x of parts) {
        const v = Number(x.wsp) * x.pcs;
        const pct = Number(gstPercent(Number(x.wsp), slabs)) || 0;
        if (!pcts.includes(pct)) pcts.push(pct);
        a += v;
        g += (v * pct) / 100;
      }
      amount = round2(a * times);
      gst = round2(g * times);
    }
    const total = amount == null ? null : round2(amount + gst);
    totalQty += q.pcs;
    if (amount == null) allPriced = false;
    else { taxable += amount; totalGst += gst; }
    rows.push({
      sr: rows.length + 1, art: p.art_no, category: cat ? cat.name : '', colours,
      parts, sets: q.sets, qty: q.pcs, amount, gst, gstPcts: pcts, total,
      hasMrp: parts.some((x) => x.mrp != null),
    });
  }
  taxable = round2(taxable);
  totalGst = round2(totalGst);
  return { rows, totalQty, taxable, totalGst, grandTotal: round2(taxable + totalGst), allPriced };
}
