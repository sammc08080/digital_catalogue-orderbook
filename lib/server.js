import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { SIZES } from './sizes';

export const BUCKET = 'cob-images';

let _db;
export function db() {
  if (!_db) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing in Vercel settings');
    }
    _db = createClient(url, key, { auth: { persistSession: false } });
  }
  return _db;
}

function secret() {
  return process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev-secret';
}

export function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('hex');
}

export function safeEqual(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function checkPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return safeEqual(hash, test);
}

export const cookieOpts = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: 60 * 60 * 24 * 30,
};

export const ADMIN_COOKIE = 'cob_admin';

export function adminToken() {
  return sign('admin:' + (process.env.ADMIN_PASSWORD || ''));
}

export function isAdmin(req) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const v = req.cookies.get(ADMIN_COOKIE)?.value;
  return !!v && safeEqual(v, adminToken());
}

export function ownerCookieName(slug) {
  return 'cob_o_' + slug;
}

export function ownerToken(biz) {
  return sign('owner:' + biz.id + ':' + biz.password_hash);
}

export function isOwner(req, biz) {
  const v = req.cookies.get(ownerCookieName(biz.slug))?.value;
  return !!v && safeEqual(v, ownerToken(biz));
}

export function json(data, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message, status = 400, extra = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function uploadDataUrl(dataUrl, folder) {
  const m = /^data:(image\/[a-z+.-]+|application\/pdf);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Invalid file');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) throw new Error('File is too large');
  const ext = m[1] === 'application/pdf' ? 'pdf' : m[1] === 'image/png' ? 'png' : 'jpg';
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db().storage.from(BUCKET).upload(path, buf, {
    contentType: m[1],
    upsert: false,
  });
  if (error) throw new Error('Image upload failed: ' + error.message);
  return db().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function removeByUrl(url) {
  try {
    if (!url) return;
    const marker = `/object/public/${BUCKET}/`;
    const i = url.indexOf(marker);
    if (i < 0) return;
    await db().storage.from(BUCKET).remove([decodeURIComponent(url.slice(i + marker.length))]);
  } catch (e) {
    // ignore: a leftover image file does no harm
  }
}

export async function removeFolder(folder) {
  try {
    const { data } = await db().storage.from(BUCKET).list(folder, { limit: 1000 });
    if (data && data.length) {
      await db().storage.from(BUCKET).remove(data.map((f) => `${folder}/${f.name}`));
    }
  } catch (e) {
    // ignore
  }
}

export function slugify(s) {
  return (
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'business'
  );
}

// Keeps only allowed sizes, in the brand's order, each with its WSP and/or MRP
export function cleanSizes(sizes, useWsp, useMrp, allowed) {
  if (!Array.isArray(sizes)) return [];
  const order = Array.isArray(allowed) && allowed.length ? allowed : SIZES;
  const out = [];
  const num = (v, label, size) => {
    const n = Number(v);
    if (v === '' || v == null || !isFinite(n) || n < 0) throw new Error(`Enter a valid ${label} for size ${size}`);
    return Math.round(n * 100) / 100;
  };
  for (const s of order) {
    const row = sizes.find((x) => x && x.size === s);
    if (!row) continue;
    out.push({
      size: s,
      wsp: useWsp ? num(row.wsp, 'WSP', s) : null,
      mrp: useMrp && row.mrp !== '' && row.mrp != null ? num(row.mrp, 'MRP', s) : null, // MRP is optional
    });
  }
  return out;
}

// Size lists edited in Catalogue settings > Sizes
export function cleanSizeGroups(groups) {
  if (!Array.isArray(groups) || !groups.length) groups = [{ name: 'Custom', sizes: [], sets: [] }];
  const seen = new Set();
  const out = [];
  const rate = (v, label, size) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    if (!isFinite(n) || n < 0) throw new Error(`Enter a valid ${label} for ${size}`);
    return Math.round(n * 100) / 100;
  };
  for (const g of groups.slice(0, 10)) {
    const name = String((g && g.name) || '').trim().slice(0, 30) || 'Sizes';
    // Custom sets keep a default WSP / MRP each
    if (name === 'Custom' && Array.isArray(g.sets)) {
      const sets = [];
      for (const x of g.sets) {
        const v = String((x && x.size) || '').trim();
        if (!v) continue;
        if (v.length > 60) throw new Error(`Size "${v}" is too long (max 60 letters)`);
        const key = v.toUpperCase();
        if (seen.has(key)) throw new Error(`Size "${v}" is listed twice`);
        seen.add(key);
        const rates = cleanRates(x.rates, v, false, x.rel ? x.base : null);
        if (rates) sets.push({ size: v, ...rateSetFields(rates, x.base, x.rel) });
        else sets.push({ size: v, pcs: cleanPcs(x.pcs, v), wsp: rate(x.wsp, 'WSP', v), mrp: rate(x.mrp, 'MRP', v), ...cleanBase(x) });
      }
      out.push({ name, sizes: sets.map((x) => x.size), sets, mrp: cleanMrpRule(g.mrp) });
      continue;
    }
    const sizes = [];
    for (const raw of Array.isArray(g.sizes) ? g.sizes : []) {
      const v = String(raw || '').trim();
      if (!v) continue;
      if (v.length > 60) throw new Error(`Size "${v}" is too long (max 60 letters)`);
      const key = v.toUpperCase();
      if (seen.has(key)) throw new Error(`Size "${v}" is listed twice`);
      seen.add(key);
      sizes.push(v);
    }
    out.push({ name, sizes });
  }
  if (!out.some((g) => g.name === 'Custom')) out.push({ name: 'Custom', sizes: [], sets: [] });
  if (seen.size > 150) throw new Error('Too many sizes (max 150)');
  return out;
}

// ---------- Admins (companies) ----------
export const COMPANY_COOKIE = 'cob_company';

export function companyToken(adm) {
  return adm.id + '.' + sign('company:' + adm.id + ':' + adm.password_hash);
}

export async function companyFromReq(req) {
  const v = req.cookies.get(COMPANY_COOKIE)?.value;
  if (!v || !v.includes('.')) return null;
  const id = v.slice(0, v.indexOf('.'));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db().from('cob_admins').select('id, company_name, password_hash').eq('id', id).maybeSingle();
  if (!data) return null;
  return safeEqual(v, companyToken(data)) ? data : null;
}

// ---------- Brands ----------
export const BRAND_TEXT_FIELDS = [
  'contact_person', 'contact_number', 'address', 'gst_number',
  'whatsapp', 'instagram', 'facebook', 'youtube',
  'about_brand', 'about_company',
];

export function brandRow(body) {
  const row = { name: String(body.name || '').trim() };
  for (const f of BRAND_TEXT_FIELDS) row[f] = String(body[f] || '').trim() || null;
  return row;
}

export function checkPin(pin) {
  if (!/^\d{4}$/.test(String(pin || ''))) throw new Error('Catalogue settings PIN must be exactly 4 digits');
}

// Logo on product images: { on, x, y, size (10-90 %), url }
export async function cleanOverlay(o, folder) {
  if (!o || typeof o !== 'object') return undefined;
  const n = (v, d) => {
    const x = Number(v);
    return isFinite(x) ? Math.min(90, Math.max(10, Math.round(x))) : d;
  };
  let url = typeof o.url === 'string' && /^https?:\/\//.test(o.url) ? o.url : null;
  if (typeof o.logo === 'string' && o.logo.startsWith('data:')) url = await uploadDataUrl(o.logo, folder);
  if (o.remove) url = null;
  return { on: !!o.on, x: n(o.x, 50), y: n(o.y, 50), size: n(o.size, 30), url };
}

// Register a brand (used by master admin and by company admins)
export async function registerBrand(body, adminId) {
  const row = brandRow(body);
  if (!row.name) throw new Error('Brand title is required');
  // the staff catalogue PIN is retired; a random one is kept only to fill the column
  if (body.password) checkPin(body.password);
  const base = slugify(row.name);
  let slug = base;
  let n = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { data } = await db().from('cob_businesses').select('id').eq('slug', slug).maybeSingle();
    if (!data) break;
    n += 1;
    slug = `${base}-${n}`;
  }
  if (body.logo) row.logo_url = await uploadDataUrl(body.logo, 'logos');
  const overlay = await cleanOverlay(body.overlay, 'logos');
  if (overlay) row.overlay = overlay;
  const { data, error } = await db()
    .from('cob_businesses')
    .insert({ ...row, slug, admin_id: adminId || null, password_hash: hashPassword(body.password ? String(body.password) : crypto.randomBytes(16).toString('hex')) })
    .select('id, slug, name')
    .single();
  if (error) throw error;
  return data;
}

export async function deleteBrand(biz) {
  const { error } = await db().from('cob_businesses').delete().eq('id', biz.id);
  if (error) throw error;
  await removeByUrl(biz.logo_url);
  await removeFolder(biz.id);
}

// ---------- Custom sets (Set 1, Set 2 ...) with default WSP / MRP ----------
function setRate(v, label, size) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!isFinite(n) || n < 0) throw new Error(`Enter a valid ${label} for ${size}`);
  return Math.round(n * 100) / 100;
}

export function cleanSets(list) {
  const out = [];
  const seen = new Set();
  for (const x of Array.isArray(list) ? list.slice(0, 50) : []) {
    const v = String((x && x.size) || '').trim();
    if (!v) continue;
    if (v.length > 60) throw new Error(`"${v}" is too long (max 60 letters)`);
    if (seen.has(v.toUpperCase())) throw new Error(`"${v}" is listed twice`);
    seen.add(v.toUpperCase());
    const rates = cleanRates(x.rates, v, false, x.rel ? x.base : null);
    if (rates) out.push({ size: v, ...rateSetFields(rates, x.base, x.rel) });
    else out.push({ size: v, pcs: cleanPcs(x.pcs, v), wsp: setRate(x.wsp, 'WSP', v), mrp: setRate(x.mrp, 'MRP', v), ...cleanBase(x) });
  }
  return out;
}

// Base rate (shared) and ± ₹ for one set; WSP is already worked out as base + off
export function cleanBase(x) {
  const n = (v) => (v === '' || v == null || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
  const base = n(x && x.base);
  const rel = !!(x && x.rel) || base != null;
  if (!rel) return { off: null, base: null, rel: false };
  return { base, off: n(x.off) || 0, rel: true };
}

export function cleanPcs(v, name) {
  if (v === '' || v == null) return 1;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error(`Enter valid Pcs (1 or more) for ${name}`);
  return n;
}

// Pass set renames / new rates on to saved products (whole catalogue, or one category)
export async function applySetChanges(bizId, changes, categoryId) {
  const list = Array.isArray(changes) ? changes.slice(0, 50) : [];
  if (!list.length) return 0;
  const num = (v) => {
    if (v === undefined || v === '' || v == null) return undefined;
    const n = Number(v);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
  };
  let q = db().from('cob_products').select('id, sizes').eq('business_id', bizId);
  if (categoryId) q = q.eq('category_id', categoryId);
  const { data: prods, error } = await q;
  if (error) throw error;
  let updated = 0;
  for (const pr of prods || []) {
    let changed = false;
    const sizes = (Array.isArray(pr.sizes) ? pr.sizes : []).map((z) => ({ ...z }));
    for (const c of list) {
      const from = String(c.from || '').trim().toUpperCase();
      const to = String(c.to || '').trim().slice(0, 30);
      if (!from) continue;
      const z = sizes.find((x) => x.custom && String(x.size).toUpperCase() === from);
      if (!z) continue;
      if (to && to.toUpperCase() !== from && !sizes.some((x) => x !== z && String(x.size).toUpperCase() === to.toUpperCase())) {
        z.size = to;
        changed = true;
      }
      const w = num(c.wsp);
      const m = num(c.mrp);
      const pc = num(c.pcs);
      if (pc !== undefined && Number.isInteger(pc) && pc >= 1) { z.pcs = pc; changed = true; }
      // ± pattern: new ± always applies; a new Base only if the default has one
      if (c.off !== undefined && c.off !== null && isFinite(Number(c.off))) {
        z.off = Number(c.off);
        z.rel = true;
        if (c.base !== undefined && c.base !== null && isFinite(Number(c.base))) z.base = Number(c.base);
        if (z.base != null && z.wsp != null) z.wsp = Math.round((Number(z.base) + z.off) * 100) / 100;
        changed = true;
      }
      if (w !== undefined && z.wsp != null) { z.wsp = w; changed = true; }
      if (m !== undefined && z.mrp != null) { z.mrp = m; changed = true; }
    }
    if (changed) {
      const { error: ue } = await db().from('cob_products').update({ sizes }).eq('id', pr.id);
      if (ue) throw ue;
      updated += 1;
    }
  }
  return updated;
}

// ---------- Booking agents (4-digit PIN opens the catalogue) ----------
export function agentCookieName(slug) {
  return 'cob_a_' + slug;
}

export function agentToken(agent, biz) {
  return agent.id + '.' + sign('agent:' + agent.id + ':' + agent.pin + ':' + biz.id);
}

// the agent remembered on this phone, or null (a new PIN or a removed agent logs them out)
export async function agentFromReq(req, biz) {
  const v = req.cookies.get(agentCookieName(biz.slug))?.value;
  if (!v || !v.includes('.')) return null;
  const id = v.slice(0, v.indexOf('.'));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db().from('cob_agents').select('id, name, area, contact_number, pin')
    .eq('id', id).eq('business_id', biz.id).maybeSingle();
  if (!data) return null;
  return safeEqual(v, agentToken(data, biz)) ? data : null;
}

export const agentCookieOpts = { ...cookieOpts, maxAge: 60 * 60 * 24 * 180 };

// 5 wrong PIN tries from one phone/network = wait 10 minutes
const TRY_LIMIT = 5;
const TRY_WINDOW_MS = 10 * 60 * 1000;

function tryKey(req, biz) {
  const ip = String(req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown').split(',')[0].trim();
  return biz.id + ':' + ip.slice(0, 64);
}

export async function pinBlocked(req, biz) {
  const { data } = await db().from('cob_pin_tries').select('fails, first_at').eq('key', tryKey(req, biz)).maybeSingle();
  if (!data) return 0;
  const left = new Date(data.first_at).getTime() + TRY_WINDOW_MS - Date.now();
  return data.fails >= TRY_LIMIT && left > 0 ? Math.ceil(left / 60000) : 0;
}

export async function pinFailed(req, biz) {
  const key = tryKey(req, biz);
  const { data } = await db().from('cob_pin_tries').select('fails, first_at').eq('key', key).maybeSingle();
  const fresh = !data || Date.now() - new Date(data.first_at).getTime() > TRY_WINDOW_MS;
  const row = fresh ? { key, fails: 1, first_at: new Date().toISOString() } : { key, fails: data.fails + 1, first_at: data.first_at };
  await db().from('cob_pin_tries').upsert(row, { onConflict: 'key' });
  return TRY_LIMIT - row.fails;
}

export async function pinCleared(req, biz) {
  await db().from('cob_pin_tries').delete().eq('key', tryKey(req, biz));
}

// a new 4-digit PIN not used by another agent of this brand and not the Catalogue settings PIN
export async function newAgentPin(biz) {
  const { data } = await db().from('cob_agents').select('pin').eq('business_id', biz.id);
  const used = new Set((data || []).map((a) => a.pin));
  for (let i = 0; i < 200; i++) {
    const pin = String(crypto.randomInt(1000, 10000));
    if (used.has(pin)) continue;
    if (biz.password_hash && checkPassword(pin, biz.password_hash)) continue;
    return pin;
  }
  throw new Error('Could not make a new PIN, please try again');
}

// true if the link is a file this app stored in the brand's own folder
export function isOurFile(url, folder) {
  return typeof url === 'string' && url.includes(`/object/public/${BUCKET}/${folder}/`);
}

// Custom set with a rate for each size inside it (S-M-L -> S, M, L). MRP is optional.
export function cleanRates(list, setName, needWsp, base) {
  if (!Array.isArray(list) || !list.length) return null;
  const n = (v, label, z) => {
    if (v === '' || v == null) return null;
    const x = Number(v);
    if (!isFinite(x) || x < 0) throw new Error(`Enter a valid ${label} for ${z} in ${setName}`);
    return Math.round(x * 100) / 100;
  };
  const out = [];
  const seen = new Set();
  for (const r of list.slice(0, 30)) {
    const z = String((r && r.size) || '').trim();
    if (!z) continue;
    if (z.length > 20) throw new Error(`Size "${z}" is too long (max 20 letters)`);
    if (seen.has(z.toUpperCase())) throw new Error(`Size ${z} is listed twice in ${setName}`);
    seen.add(z.toUpperCase());
    // ± ₹ from the Base (can be negative)
    let off = null;
    if (r.off !== '' && r.off != null) {
      off = Number(r.off);
      if (!isFinite(off)) throw new Error(`Enter a valid ± ₹ for ${z} in ${setName}`);
      off = Math.round(off * 100) / 100;
    }
    const b = base == null || base === '' ? null : Number(base);
    const wsp = b != null && isFinite(b) && off != null ? Math.round((b + off) * 100) / 100 : n(r.wsp, 'WSP', z);
    if (wsp != null && wsp < 0) throw new Error(`WSP for ${z} in ${setName} comes out below ₹0`);
    if (needWsp && wsp == null) throw new Error(`Enter the WSP for ${z} in ${setName}`);
    out.push({ size: z, wsp, mrp: n(r.mrp, 'MRP', z), off });
  }
  return out.length ? out : null;
}

// the saved fields of a set with size rates: Pcs = number of sizes, WSP = average per piece
export function rateSetFields(rates, base, rel) {
  const pcs = rates.length;
  const all = rates.every((r) => r.wsp != null);
  const wsp = all ? Math.round((rates.reduce((a, r) => a + r.wsp, 0) / pcs) * 100) / 100 : null;
  const b = base == null || base === '' || !isFinite(Number(base)) ? null : Math.round(Number(base) * 100) / 100;
  return { rates, pcs, wsp, mrp: null, off: null, base: rel ? b : null, rel: !!rel };
}

// Catalogue-wide MRP rule (Sizes tab): MRP = WSP + pct %, rounded, typed MRP or % first
export function cleanMrpRule(m) {
  if (!m || typeof m !== 'object') return null;
  const n = (v, max) => {
    if (v === '' || v == null) return null;
    const x = Number(v);
    if (!isFinite(x) || x < 0 || x > max) throw new Error('Enter a valid MRP setting');
    return Math.round(x * 100) / 100;
  };
  return {
    pct: n(m.pct, 1000),
    round: n(m.round, 100000),
    mode: m.mode === 'end' ? 'end' : 'mult',
    priority: m.priority === 'pct' ? 'pct' : 'typed',
  };
}
