import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { lineQty, orderRows, mrpList } from './order';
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

  // ---- ORDER FORM heading ----
  const center = (t, size, f = font, color = BROWN) => {
    const str = clean(t);
    page.drawText(str, { x: (W - f.widthOfTextAtSize(str, size)) / 2, y, size, font: f, color });
  };
  y -= 18; center('ORDER FORM', 18, bold);
  const d = new Date();
  const dateStr = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' +
    d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  y -= 15; center(dateStr, 10, font, SOFT);
  if (brand.logo_url) {
    const lb = await jpegBytes(brand.logo_url, 200);
    if (lb) {
      const img = await doc.embedJpg(lb);
      y -= 62;
      page.drawImage(img, { x: (W - 56) / 2, y, width: 56, height: 56 });
    }
  }
  y -= 10;

  // buyer (left) and company (right)
  const colW = (W - 2 * M) / 2 - 10;
  const leftLines = [];
  const pushWrapped = (arr, t, f, size) => wrap(t, f, size, colW).filter((l) => l !== '').forEach((l) => arr.push({ t: l, f, size }));
  pushWrapped(leftLines, 'Buyer: ' + (customer.name || '-'), bold, 11);
  if (customer.contact_person) pushWrapped(leftLines, customer.contact_person, font, 10);
  if (customer.phone) pushWrapped(leftLines, customer.phone, font, 10);
  if (customer.gst) pushWrapped(leftLines, 'GST: ' + customer.gst, font, 10);
  if (String(customer.address || '').trim()) pushWrapped(leftLines, customer.address.trim(), font, 10);
  const rightLines = [];
  pushWrapped(rightLines, brand.name, bold, 11);
  if (brand.contact_person) pushWrapped(rightLines, brand.contact_person, font, 10);
  if (brand.contact_number) pushWrapped(rightLines, brand.contact_number, font, 10);
  if (brand.gst_number) pushWrapped(rightLines, 'GST: ' + brand.gst_number, font, 10);
  if (brand.address) pushWrapped(rightLines, brand.address, font, 10);
  const rows = Math.max(leftLines.length, rightLines.length);
  const startY = y;
  for (let i = 0; i < rows; i++) {
    y = startY - 14 - i * 13;
    const L = leftLines[i];
    const R = rightLines[i];
    if (L) page.drawText(L.t, { x: M, y, size: L.size, font: L.f, color: BROWN });
    if (R) page.drawText(R.t, { x: W - M - R.f.widthOfTextAtSize(R.t, R.size), y, size: R.size, font: R.f, color: BROWN });
  }
  if (String(customer.note || '').trim()) {
    y -= 8;
    for (const [i, l] of wrap('Note: ' + customer.note.trim(), font, 10, W - 2 * M).entries()) { y -= 13; text(l, i ? M + 30 : M, 10); }
  }
  if (customer.agent && customer.agent.name) {
    y -= 8;
    for (const l of wrap(clean(agentLine(customer.agent)), bold, 10, W - 2 * M)) { y -= 13; page.drawText(l, { x: M, y, size: 10, font: bold, color: BROWN }); }
  }
  y -= 12;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE });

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

  // ---- Order summary table (sizes clubbed, with GST) ----
  const rep = orderRows(products, sel, categories, brand.gst_slabs);
  const m2 = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const TW_ALL = W - 2 * M;
  const widths = [24, 72, 80, 97, 34, 56, 70, TW_ALL - (24 + 72 + 80 + 97 + 34 + 56 + 70)];
  const heads = ['Sr.', 'Art no.', 'Colour', 'Size', 'Qty', 'Rate', 'GST', 'Total'];
  const rightCols = [4, 5, 6, 7];
  const cols = [];
  let cxp = M;
  widths.forEach((w, i) => { cols.push({ x: cxp, w, right: rightCols.includes(i) }); cxp += w; });
  const PAD = 5;
  const put = (t, col, yy, f = font, size = 8.5, color = BROWN) => {
    const str = clean(t);
    const x = col.right ? col.x + col.w - PAD - f.widthOfTextAtSize(str, size) : col.x + PAD;
    page.drawText(str, { x, y: yy, size, font: f, color });
  };
  const HEAD_H = 18;
  const header = () => {
    page.drawRectangle({ x: M, y: y - HEAD_H, width: TW_ALL, height: HEAD_H, color: rgb(0.875, 0.91, 0.945) });
    heads.forEach((h, i) => put(h, cols[i], y - HEAD_H + 6, bold, 8.5));
    y -= HEAD_H;
  };

  need(70);
  y -= 26; text('ORDER SUMMARY', M, 12, bold);
  y -= 8; header();

  for (const r of rep.rows) {
    const sizeLines = wrap(r.size, font, 8.5, cols[3].w - 2 * PAD);
    const clrLines = r.colour && r.colour.name ? wrap(r.colour.name, font, 7.5, cols[2].w - 2 * PAD - 14).slice(0, 3) : [];
    const lines = Math.max(2, sizeLines.length, clrLines.length);
    const RH = 8 + lines * 11;
    if (y - RH < M + 24) { newPage(); header(); }
    const top = y;
    const base = top - 13;
    put(String(r.sr), cols[0], base);
    wrap(r.art, font, 8.5, cols[1].w - 2 * PAD).slice(0, 2).forEach((l, i) => put(l, cols[1], base - i * 11));
    if (r.colour) {
      if (r.colour.type === 'swatch') {
        page.drawRectangle({ x: cols[2].x + PAD, y: base - 2, width: 11, height: 11, color: hexRgb(r.colour.value), borderColor: LINE, borderWidth: 0.6 });
      } else {
        const bts = await jpegBytes(r.colour.value, 40);
        if (bts) page.drawImage(await doc.embedJpg(bts), { x: cols[2].x + PAD, y: base - 2, width: 11, height: 11 });
      }
      clrLines.forEach((l, i) => page.drawText(l, { x: cols[2].x + PAD + 14, y: base - i * 10, size: 7.5, font, color: BROWN }));
    } else put('-', cols[2], base);
    sizeLines.forEach((l, i) => put(l, cols[3], base - i * 11));
    put(String(r.qty), cols[4], base);
    put(r.rate != null ? m2(r.rate) : '-', cols[5], base);
    if (r.gst != null) {
      put(`${r.gstPct}%`, cols[6], base);
      put(m2(r.gst), cols[6], base - 11, font, 7.5, SOFT);
      put(m2(r.total), cols[7], base, bold);
      put(`${m2(r.amount)} + GST`, cols[7], base - 11, font, 7, SOFT);
    } else {
      put('-', cols[6], base);
      put('-', cols[7], base);
    }
    y = top - RH;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
  }

  // total row
  if (y - 20 < M + 24) newPage();
  page.drawRectangle({ x: M, y: y - 20, width: TW_ALL, height: 20, color: rgb(0.75, 0.89, 0.82) });
  put('Total', cols[1], y - 14, bold, 9.5);
  put(String(rep.totalQty), cols[4], y - 14, bold, 9.5);
  put(m2(rep.totalGst), cols[6], y - 14, bold, 9);
  put(m2(rep.grandTotal), cols[7], y - 14, bold, 9);
  y -= 20;

  // totals block
  need(80);
  const tl = [
    ['Total qty', `${rep.totalQty} pcs`],
    ['Taxable value', m2(rep.taxable)],
    ['GST', m2(rep.totalGst)],
    ['Grand total', m2(rep.grandTotal) + (rep.allPriced ? '' : ' *')],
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
  text(`Rate = WSP per piece, before GST. GST per piece: ${slabText(brand.gst_slabs)}.` +
    (rep.allPriced ? '' : ' * Items without WSP are not included.'), M, 7.5, font, SOFT);

  // MRP table (Show MRP ticked): Art no | Size | MRP — for information only, the order value is on WSP
  const mrps = showMrp ? mrpList(rep.rows) : [];
  if (mrps.length) {
    const mc = [{ x: M, w: 150 }, { x: M + 150, w: 120 }, { x: M + 270, w: 110, right: true }];
    const ROW = 16;
    need(26 + HEAD_H + ROW * Math.min(mrps.length, 3));
    y -= 22; text('MRP', M, 12, bold);
    y -= 8;
    const mHead = () => {
      page.drawRectangle({ x: M, y: y - HEAD_H, width: 380, height: HEAD_H, color: rgb(0.875, 0.91, 0.945) });
      ['Art no.', 'Size', 'MRP'].forEach((h, i) => put(h, mc[i], y - HEAD_H + 6, bold, 8.5));
      y -= HEAD_H;
    };
    mHead();
    let last = '';
    for (const m of mrps) {
      if (y - ROW < M + 24) { newPage(); mHead(); last = ''; }
      put(m.art === last ? '' : m.art, mc[0], y - ROW + 5);
      put(m.size, mc[1], y - ROW + 5);
      put(m2(m.mrp), mc[2], y - ROW + 5);
      page.drawLine({ start: { x: M, y: y - ROW }, end: { x: M + 380, y: y - ROW }, thickness: 0.4, color: LINE });
      last = m.art;
      y -= ROW;
    }
  }

  // footer on every page
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const f = clean(`Powered by TechIngen Solutions   ·   Page ${i + 1} of ${pages.length}`);
    pg.drawText(f, { x: (W - font.widthOfTextAtSize(f, 8)) / 2, y: 18, size: 8, font, color: SOFT });
  });

  return doc.save();
}
