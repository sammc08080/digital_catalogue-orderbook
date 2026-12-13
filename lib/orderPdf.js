import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { lineQty, estimateRows } from './order';
import { slabText } from './gst';
import { sizeWsp, sizePcs, sizeValue } from './sizes';
import { productTitle } from '../components/ProductCard';
import { agentLine } from './client';

const BROWN = rgb(0.357, 0.275, 0.212);
const SOFT = rgb(0.54, 0.45, 0.38);
const LINE = rgb(0.92, 0.87, 0.81);

// PDF standard fonts can't print every symbol, so swap the few we use
function clean(t) {
  return String(t == null ? '' : t)
    .replace(/₹/g, 'Rs.')
    .replace(/×/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

function money(n) {
  return 'Rs. ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

// Any image (link or data) -> JPEG bytes, shrunk for a small PDF
async function jpegBytes(src, max = 400) {
  try {
    let url = src;
    let revoke = null;
    if (!src.startsWith('data:')) {
      const r = await fetch(src);
      const blob = await r.blob();
      url = URL.createObjectURL(blob);
      revoke = url;
    }
    const img = await loadImg(url);
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (revoke) URL.revokeObjectURL(revoke);
    const b64 = c.toDataURL('image/jpeg', 0.8).split(',')[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch (e) {
    return null;
  }
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function wrap(text, font, size, width) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(t, size) > width && line) {
        out.push(line);
        line = word;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

// mode 'full' = product pictures + summary table, 'report' = summary table only
export async function buildOrderPdf({ brand, customer, products, categories, sel, mode = 'full', showMrp = false }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28;
  const H = 841.89;
  const M = 36;
  let page = doc.addPage([W, H]);
  let y = H - M;

  const text = (t, x, size = 10, f = font, color = BROWN) => page.drawText(clean(t), { x, y, size, font: f, color });
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const need = (h) => { if (y - h < M) newPage(); };

  // ---- ORDER / ESTIMATE: brand box, title, billing + order info ----
  const BOX = W - 2 * M;
  const BORD = rgb(0.6, 0.52, 0.45);
  const rect = (x, yTop, w, h) => page.drawRectangle({ x, y: yTop - h, width: w, height: h, borderColor: BORD, borderWidth: 0.8 });
  const centerIn = (t, size, f, x0, w, color = BROWN) => {
    const str = clean(t);
    page.drawText(str, { x: x0 + (w - f.widthOfTextAtSize(str, size)) / 2, y, size, font: f, color });
  };
  const d = new Date();
  const dateStr = d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ', ' +
    d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  // title at the very top
  const tTop = y;
  y -= 20; centerIn('ORDER / ESTIMATE', 15, bold, M, BOX);
  const tw = bold.widthOfTextAtSize('ORDER / ESTIMATE', 15);
  page.drawLine({ start: { x: (W - tw) / 2, y: y - 2 }, end: { x: (W + tw) / 2, y: y - 2 }, thickness: 1.2, color: BROWN });
  y -= 8;
  rect(M, tTop, BOX, tTop - y);

  // brand (as on the catalogue)
  const hTop = y;
  let logo = null;
  if (brand.logo_url) {
    const lb = await jpegBytes(brand.logo_url, 500);
    if (lb) logo = await doc.embedJpg(lb);
  }
  const LOGO = 120; // square space; the logo keeps its uploaded shape inside it
  const side = logo ? LOGO + 16 : 8;
  const innerX = M + side;
  const innerW = BOX - side - 8;
  const rightIn = (t, size, f, color = BROWN) => {
    const str = clean(t);
    page.drawText(str, { x: M + BOX - 10 - f.widthOfTextAtSize(str, size), y, size, font: f, color });
  };
  y -= 24; rightIn(brand.name, 20, bold);
  // the other details stay under the brand name: wrapped to the name's width, in several lines
  const detW = Math.min(innerW, Math.max(bold.widthOfTextAtSize(clean(brand.name), 20), 170));
  const bAddr = String(brand.address || '').trim().replace(/\s*,?\s*\n\s*/g, ', ');
  if (bAddr) for (const l of wrap(bAddr, font, 9, detW)) { y -= 12; rightIn(l, 9, font); }
  if (brand.contact_person) for (const l of wrap(brand.contact_person, font, 9, detW)) { y -= 12; rightIn(l, 9, font); }
  if (brand.contact_number) for (const l of wrap('Tel: ' + brand.contact_number, font, 9, detW)) { y -= 12; rightIn(l, 9, font); }
  if (brand.gst_number) { y -= 14; rightIn('GSTIN: ' + String(brand.gst_number).toUpperCase(), 10, bold); }
  y -= 10;
  if (logo) {
    // the logo keeps its uploaded shape, up to 120 x 120, centred up-down beside the brand details
    const sc = Math.min(LOGO / logo.width, LOGO / logo.height);
    const iw = logo.width * sc;
    const ih = logo.height * sc;
    if (hTop - y < ih + 16) y = hTop - (ih + 16);
    page.drawImage(logo, { x: M + 8 + (LOGO - iw) / 2, y: hTop - (hTop - y + ih) / 2, width: iw, height: ih });
  }
  rect(M, hTop, BOX, hTop - y);

  // billing address (left, from the order form) + date / agent (right)
  const bTop = y;
  const LW = Math.round(BOX * 0.6);
  const RW = BOX - LW;
  let ly = bTop - 2;
  const lput = (t, size, f) => { ly -= size + 3; page.drawText(clean(t), { x: M + 6, y: ly, size, font: f, color: BROWN }); };
  lput('Billing address', 9, bold);
  page.drawLine({ start: { x: M + 6, y: ly - 1.5 }, end: { x: M + 6 + bold.widthOfTextAtSize('Billing address', 9), y: ly - 1.5 }, thickness: 0.6, color: BROWN });
  ly -= 2;
  for (const l of wrap('M/s. ' + (customer.name || '-'), bold, 10, LW - 12)) lput(l, 10, bold);
  if (String(customer.contact_person || '').trim()) for (const l of wrap('Contact: ' + customer.contact_person.trim(), font, 9, LW - 12)) lput(l, 9, font);
  if (String(customer.address || '').trim()) for (const l of wrap(customer.address.trim(), font, 9, LW - 12)) if (l) lput(l, 9, font);
  ly -= 3;
  if (customer.phone) lput('Mob. no: ' + customer.phone, 9, bold);
  if (String(customer.gst || '').trim()) lput('GSTIN: ' + customer.gst.trim().toUpperCase(), 9, bold);
  ly -= 7;

  const info = [['Date', dateStr]];
  const ag = customer.agent;
  if (ag && ag.name) {
    info.push(['Agent', ag.company ? 'Company' : ag.name]);
    if (ag.area) info.push(['Area', ag.area]);
    if (ag.phone) info.push(['Agent no.', ag.phone]);
  }
  const IRH = 18;
  info.forEach(([k, v], i) => {
    const ry = bTop - IRH * (i + 1);
    page.drawText(clean(k), { x: M + LW + 6, y: ry + 6, size: 9, font: bold, color: BROWN });
    page.drawText(wrap(v, font, 9, RW - 72)[0] || '', { x: M + LW + 66, y: ry + 6, size: 9, font, color: BROWN });
    page.drawLine({ start: { x: M + LW, y: ry }, end: { x: M + BOX, y: ry }, thickness: 0.5, color: BORD });
  });
  // the buyer's note (transport, instructions) goes in the space under Date / Agent
  let ny = bTop - IRH * info.length;
  if (String(customer.note || '').trim()) {
    ny -= 2;
    const nl = wrap('Note: ' + customer.note.trim(), font, 9, RW - 12);
    nl.forEach((l, i) => {
      ny -= 12;
      if (i === 0 && l.startsWith('Note:')) {
        page.drawText('Note:', { x: M + LW + 6, y: ny, size: 9, font: bold, color: BROWN });
        page.drawText(l.slice(5), { x: M + LW + 6 + bold.widthOfTextAtSize('Note:', 9), y: ny, size: 9, font, color: BROWN });
      } else page.drawText(l, { x: M + LW + 6, y: ny, size: 9, font, color: BROWN });
    });
    ny -= 7;
  }
  const bH = Math.max(bTop - ly, bTop - ny);
  y = bTop - bH;
  rect(M, bTop, LW, bH);
  rect(M + LW, bTop, RW, bH);
  y -= 6;

  // ---- Products ----
  const IMG_W = 72;
  const IMG_H = 96;
  const TX = M + IMG_W + 14;
  const TW = W - TX - M;

  let n = 0;
  for (const p of (mode === 'report' ? [] : products)) {
    const s = sel[p.id];
    const q = lineQty(p, s);
    n += 1;

    const sizeText = q.sizes.map((z) => {
      const name = sizePcs(z) > 1 ? `${z.size} [${sizePcs(z)} pcs]` : z.size;
      if (Array.isArray(z.rates) && z.rates.length) {
        const v = sizeValue(z, p);
        return v != null ? `${name} (${money(v)}/set)` : name;
      }
      const w = sizeWsp(z, p);
      return w != null ? `${name} (${money(w)})` : name;
    }).join(', ');
    const sizeLines = wrap(`Sizes (${q.sizes.length}): ${sizeText}`, font, 10, TW);
    const blockH = Math.max(IMG_H, 20 + 18 + sizeLines.length * 13 + 30 + 14) + 16;
    need(blockH);

    const top = y - 12;
    if (p.photo_url) {
      const b = await jpegBytes(p.photo_url);
      if (b) {
        const img = await doc.embedJpg(b);
        const sc = Math.min(IMG_W / img.width, IMG_H / img.height);
        const iw = img.width * sc;
        const ih = img.height * sc;
        page.drawImage(img, { x: M + (IMG_W - iw) / 2, y: top - IMG_H + (IMG_H - ih), width: iw, height: ih });
      }
    } else {
      page.drawRectangle({ x: M, y: top - IMG_H, width: IMG_W, height: IMG_H, color: rgb(0.87, 0.91, 0.95) });
    }

    y = top - 12;
    text(`${n}. ${productTitle(p, categories)}`, TX, 12, bold);

    // colours
    y -= 20;
    const chosen = (p.colours || []).filter((_, i) => s.colours.includes(i));
    if (chosen.length) {
      text(`Colours (${chosen.length}):`, TX, 10);
      let cx = TX + font.widthOfTextAtSize(`Colours (${chosen.length}):`, 10) + 6;
      for (const c of chosen) {
        if (cx > W - M - 16) break;
        if (c.type === 'swatch') {
          page.drawRectangle({ x: cx, y: y - 3, width: 14, height: 14, color: hexRgb(c.value), borderColor: LINE, borderWidth: 0.8 });
        } else {
          const b = await jpegBytes(c.value, 60);
          if (b) {
            const img = await doc.embedJpg(b);
            page.drawImage(img, { x: cx, y: y - 3, width: 14, height: 14 });
          }
        }
        cx += 18;
      }
      const names = chosen.map((c) => [c.name, c.cmyk ? `(${c.cmyk})` : ''].filter(Boolean).join(' ')).filter(Boolean);
      if (names.length) for (const l of wrap(names.join(', '), font, 9, TW)) { y -= 12; text(l, TX, 9, font, SOFT); }
    } else {
      text('Colours: -', TX, 10);
    }

    for (const l of sizeLines) { y -= 14; text(l, TX, 10); }
    y -= 16; text(clean(q.formula), TX, 10, bold);
    y -= 14;
    text(q.amount != null ? `Amount (WSP, before GST): ${money(q.amount)}` : 'Amount (WSP): -', TX, 10);

    y = Math.min(y, top - IMG_H) - 12;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE });
  }

  // ---- Order / Estimate table: one row per article ----
  const rep = estimateRows(products, sel, categories, brand.gst_slabs);
  const m2 = (v) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = (v) => (v == null ? '-' : Number(v) % 1 === 0 ? String(Number(v)) : Number(v).toFixed(2));
  const fixed = [28, 68, 72, 30, 34, 62, 70];
  const GRID_W = BOX - fixed.reduce((a, v) => a + v, 0);
  const widths = [28, 68, 72, 30, GRID_W, 34, 62, 70];
  const heads = ['Sr. no.', 'Product description', 'Colour', '', 'Size and details', 'Qty', 'GST % and amount', 'Total amount'];
  const cols = [];
  let cxp = M;
  widths.forEach((w) => { cols.push({ x: cxp, w }); cxp += w; });
  const PAD = 4;
  const at = (t, col, yy, f = font, size = 8.5, align = 'left', color = BROWN) => {
    const str = clean(t);
    const tw2 = f.widthOfTextAtSize(str, size);
    const x = align === 'right' ? col.x + col.w - PAD - tw2 : align === 'center' ? col.x + (col.w - tw2) / 2 : col.x + PAD;
    page.drawText(str, { x, y: yy, size, font: f, color });
  };
  const cellBoxes = (top, h) => cols.forEach((c) => page.drawRectangle({ x: c.x, y: top - h, width: c.w, height: h, borderColor: BORD, borderWidth: 0.6 }));
  const header = () => {
    const hl = heads.map((h, i) => (h ? wrap(h, bold, 8, widths[i] - 2 * PAD) : []));
    const hh = 8 + Math.max(...hl.map((l) => l.length)) * 10;
    page.drawRectangle({ x: M, y: y - hh, width: BOX, height: hh, color: rgb(0.95, 0.92, 0.87) });
    cellBoxes(y, hh);
    hl.forEach((lines, i) => lines.forEach((l, j) => at(l, cols[i], y - 12 - j * 10, bold, 8, 'center')));
    y -= hh;
  };

  need(90);
  y -= 4;
  header();

  const CELL = 34;
  const perLine = Math.max(1, Math.floor((GRID_W - 4) / CELL));
  const SUB = 12;
  for (const r of rep.rows) {
    const withMrp = showMrp && r.hasMrp;
    const labels = withMrp ? ['Size', 'WSP', 'MRP'] : ['Size', 'WSP'];
    const chunks = [];
    for (let i = 0; i < r.parts.length; i += perLine) chunks.push(r.parts.slice(i, i + perLine));
    const gridH = chunks.length * (labels.length * SUB + 4);
    const prodLines = [...wrap(r.art, bold, 8.5, cols[1].w - 2 * PAD), ...(r.category ? wrap(r.category, font, 7.5, cols[1].w - 2 * PAD) : [])];
    const clrLines = [];
    for (const c of r.colours) wrap(c.name, font, 8, cols[2].w - 2 * PAD - 10).forEach((l, j) => clrLines.push({ t: l, c: j === 0 ? c : null }));
    const RH = Math.max(gridH + 4, 8 + Math.max(prodLines.length, clrLines.length, 2) * 11);
    if (y - RH < M + 24) { newPage(); header(); }
    const top = y;
    cellBoxes(top, RH);
    const base = top - 12;
    at(String(r.sr), cols[0], base, font, 8.5, 'center');
    prodLines.forEach((l, i) => at(l, cols[1], base - i * 11, i === 0 ? bold : font, i === 0 ? 8.5 : 7.5));
    if (clrLines.length) {
      let i = 0;
      for (const cl of clrLines) {
        const yy = base - i * 11;
        if (cl.c) {
          if (cl.c.type === 'swatch' && /^#[0-9a-f]{6}$/i.test(cl.c.value || '')) {
            page.drawRectangle({ x: cols[2].x + PAD, y: yy - 1, width: 7, height: 7, color: hexRgb(cl.c.value), borderColor: LINE, borderWidth: 0.5 });
          } else if (cl.c.value) {
            const bts = await jpegBytes(cl.c.value, 40);
            if (bts) page.drawImage(await doc.embedJpg(bts), { x: cols[2].x + PAD, y: yy - 1, width: 7, height: 7 });
          }
        }
        page.drawText(cl.t, { x: cols[2].x + PAD + 10, y: yy, size: 8, font, color: BROWN });
        i += 1;
      }
    } else at('-', cols[2], base);

    // size box: Size / WSP / MRP, one set's sizes
    let gy = top - 2;
    chunks.forEach((chunk, ci) => {
      labels.forEach((lab, li) => {
        const yy = gy - (li + 1) * SUB + 3;
        at(lab, cols[3], yy, font, 7.5, 'left', SOFT);
        chunk.forEach((part, k) => {
          const cell = { x: cols[4].x + 2 + k * CELL, w: CELL };
          let t = li === 0 ? (part.pcs > 1 ? `${part.size} (${part.pcs}pcs)` : part.size) : li === 1 ? num(part.wsp) : num(part.mrp);
          let size = li === 0 ? 8 : 8;
          const f = li === 0 ? bold : font;
          while (size > 5.5 && f.widthOfTextAtSize(clean(t), size) > CELL - 2) size -= 0.5;
          while (t.length > 1 && f.widthOfTextAtSize(clean(t), size) > CELL - 2) t = t.slice(0, -1);
          at(t, cell, yy, f, size, 'center');
        });
        if (li < labels.length - 1) {
          const ly2 = gy - (li + 1) * SUB;
          page.drawLine({ start: { x: cols[3].x, y: ly2 }, end: { x: cols[4].x + cols[4].w, y: ly2 }, thickness: 0.4, color: BORD, dashArray: [2, 2] });
        }
      });
      gy -= labels.length * SUB + 4;
      if (ci < chunks.length - 1) page.drawLine({ start: { x: cols[3].x, y: gy + 2 }, end: { x: cols[4].x + cols[4].w, y: gy + 2 }, thickness: 0.5, color: BORD });
    });

    at(String(r.qty), cols[5], base, bold, 8.5, 'center');
    if (r.sets > 1) at(`(${r.sets} sets)`, cols[5], base - 11, font, 6.5, 'center', SOFT);
    if (r.amount != null) {
      at(r.gstPcts.map((x) => `${x}%`).join(' / '), cols[6], base, font, 8.5, 'right');
      at(m2(r.gst), cols[6], base - 11, font, 8.5, 'right');
      at(m2(r.total), cols[7], base, bold, 8.5, 'right');
    } else {
      at('-', cols[6], base, font, 8.5, 'right');
      at('-', cols[7], base, font, 8.5, 'right');
    }
    y = top - RH;
  }

  // total row
  if (y - 20 < M + 24) newPage();
  page.drawRectangle({ x: M, y: y - 20, width: BOX, height: 20, color: rgb(0.95, 0.92, 0.87), borderColor: BORD, borderWidth: 0.6 });
  at('Total', { x: cols[0].x, w: cols[4].x + cols[4].w - cols[0].x }, y - 14, bold, 9.5, 'right');
  at(String(rep.totalQty), cols[5], y - 14, bold, 9.5, 'center');
  at(m2(rep.totalGst), cols[6], y - 14, bold, 9, 'right');
  at(m2(rep.grandTotal), cols[7], y - 14, bold, 9, 'right');
  y -= 20;

  // totals block
  need(80);
  const tl = [
    ['Total qty', `${rep.totalQty} pcs`],
    ['Taxable value (WSP)', 'Rs. ' + m2(rep.taxable)],
    ['GST', 'Rs. ' + m2(rep.totalGst)],
    ['Grand total', 'Rs. ' + m2(rep.grandTotal) + (rep.allPriced ? '' : ' *')],
  ];
  y -= 6;
  tl.forEach(([k, v], i) => {
    const last = i === tl.length - 1;
    y -= last ? 17 : 14;
    const f = last ? bold : font;
    const size = last ? 12 : 10;
    page.drawText(clean(k), { x: W - M - 230, y, size, font: f, color: BROWN });
    page.drawText(clean(v), { x: W - M - f.widthOfTextAtSize(clean(v), size), y, size, font: f, color: BROWN });
  });
  y -= 16;
  text(`Amounts on WSP. GST: ${slabText(brand.gst_slabs)}.` +
    (rep.allPriced ? '' : ' * Items without WSP are not included.'), M, 7.5, font, SOFT);

  // footer on every page
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const f = clean(`Powered by TechIngen Solutions   ·   Page ${i + 1} of ${pages.length}`);
    pg.drawText(f, { x: (W - font.widthOfTextAtSize(f, 8)) / 2, y: 18, size: 8, font, color: SOFT });
  });

  return doc.save();
}
