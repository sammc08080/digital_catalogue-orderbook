import {
  db, json, fail, isAdmin, isOwner, ownerToken, ownerCookieName, cookieOpts,
  checkPassword, uploadDataUrl, removeByUrl, cleanSizes, cleanSizeGroups,
  companyFromReq, brandRow, checkPin, hashPassword, cleanSets, applySetChanges, cleanPcs, cleanBase, cleanOverlay,
  agentCookieName, agentToken, agentFromReq, agentCookieOpts, pinBlocked, pinFailed, pinCleared, newAgentPin, isOurFile,
  cleanRates, rateSetFields, slugify,
} from '../../../lib/server';
import { brandSizes } from '../../../lib/sizes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLIC_FIELDS = 'id, slug, name, logo_url, contact_person, contact_number, address, whatsapp, instagram, facebook, youtube, about_brand, about_company, gst_number, gst_slabs, size_groups, overlay';

const PRODUCT_FIELDS = 'id, category_id, art_no, photo_url, photo_big_url, colours, price_type, use_wsp, use_mrp, sizes, in_stock, show_logo, created_at';

// who is opening the customer catalogue: the brand's admin / master admin ("Company"), an agent, or nobody
async function viewerOf(req, biz) {
  if (isAdmin(req)) return { name: 'Company', company: true };
  const co = await companyFromReq(req);
  if (co && biz.admin_id === co.id) return { name: 'Company', company: true };
  const a = await agentFromReq(req, biz);
  return a ? { name: a.name, area: a.area || '', phone: a.contact_number || '' } : null;
}

async function loadBusiness(slug) {
  if (!slug) return null;
  const { data, error } = await db()
    .from('cob_businesses')
    .select(PUBLIC_FIELDS + ', password_hash, admin_id')
    .eq('slug', String(slug))
    .maybeSingle();
  if (error) throw error;
  return data;
}

function publicBiz(biz) {
  const { password_hash, admin_id, ...rest } = biz;
  return rest;
}

async function loadCatalogue(bizId) {
  const [cats, prods] = await Promise.all([
    db().from('cob_categories').select('id, name, sort, default_sets').eq('business_id', bizId)
      .order('sort', { ascending: true }).order('created_at', { ascending: true }),
    db().from('cob_products').select(PRODUCT_FIELDS)
      .eq('business_id', bizId).order('created_at', { ascending: false }),
  ]);
  if (cats.error) throw cats.error;
  if (prods.error) throw prods.error;
  return { categories: cats.data || [], products: prods.data || [] };
}

// Customer catalogue (the shareable link). Locked: products are sent only after a valid agent PIN
// (or when the brand's admin / master admin is logged in on this phone).
// Loads one category at a time; ?q= searches art numbers in all categories.
export async function GET(req) {
  try {
    const sp = new URL(req.url).searchParams;
    const biz = await loadBusiness(sp.get('slug'));
    if (!biz) return fail('Business not found', 404);
    const agent = await viewerOf(req, biz);
    if (!agent) return json({ business: publicBiz(biz), locked: true });

    const { data: categories, error: ce } = await db().from('cob_categories').select('id, name, sort, default_sets')
      .eq('business_id', biz.id).order('sort', { ascending: true }).order('created_at', { ascending: true });
    if (ce) throw ce;
    const { count: others } = await db().from('cob_products').select('id', { count: 'exact', head: true })
      .eq('business_id', biz.id).is('category_id', null);

    let query = db().from('cob_products').select(PRODUCT_FIELDS).eq('business_id', biz.id);
    let cat = null;
    const q = String(sp.get('q') || '').trim().slice(0, 40);
    if (q) {
      query = query.ilike('art_no', '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%').limit(300);
    } else if (categories.length) {
      const want = sp.get('cat');
      cat = want === 'others' && others ? 'others' : categories.some((c) => c.id === want) ? want : categories[0].id;
      query = cat === 'others' ? query.is('category_id', null) : query.eq('category_id', cat);
    }
    const { data: products, error: pe } = await query.order('created_at', { ascending: false });
    if (pe) throw pe;
    return json({ business: publicBiz(biz), agent, categories: categories || [], others: categories.length ? others || 0 : 0, cat, q, products: products || [] });
  } catch (e) {
    return fail(e.message || 'Server error', 500);
  }
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch (e) {
    return fail('Bad request');
  }
  const action = body.action;

  try {
    const biz = await loadBusiness(body.slug);
    if (!biz) return fail('Business not found', 404);

    // the staff catalogue PIN is retired: Catalogue settings open with the Admin login only
    if (action === 'login') return fail('Catalogue settings open with the Admin login only', 403);

    if (action === 'logout') {
      const res = json({ ok: true });
      res.cookies.set(ownerCookieName(biz.slug), '', { ...cookieOpts, maxAge: 0 });
      return res;
    }

    // ---------- Agent PIN on the customer catalogue ----------
    if (action === 'agentLogin') {
      const wait = await pinBlocked(req, biz);
      if (wait) return fail(`Too many wrong tries. Please wait ${wait} minute${wait > 1 ? 's' : ''}.`, 429);
      const pin = String(body.pin || '').trim();
      const { data: agent } = /^\d{4}$/.test(pin)
        ? await db().from('cob_agents').select('id, pin').eq('business_id', biz.id).eq('pin', pin).maybeSingle()
        : { data: null };
      if (!agent) {
        const left = await pinFailed(req, biz);
        return fail(left > 0 ? `Wrong PIN. ${left} tr${left > 1 ? 'ies' : 'y'} left.` : 'Too many wrong tries. Please wait 10 minutes.', 401);
      }
      await pinCleared(req, biz);
      const res = json({ ok: true });
      res.cookies.set(agentCookieName(biz.slug), agentToken(agent, biz), agentCookieOpts);
      return res;
    }

    if (action === 'agentLogout') {
      const res = json({ ok: true });
      res.cookies.set(agentCookieName(biz.slug), '', { ...agentCookieOpts, maxAge: 0 });
      return res;
    }

    // Agents (and the brand's admin) turn stock on / off from the catalogue
    if (action === 'agentStock') {
      const agent = await viewerOf(req, biz);
      if (!agent) return fail('Please enter your PIN again', 401);
      const in_stock = !!body.in_stock;
      const { error } = await db().from('cob_products').update({ in_stock }).eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json({ ok: true, in_stock });
    }

    // Past buyers while typing store name / number: an agent sees only their own buyers, the admin sees all
    if (action === 'buyerLookup') {
      const agent = await viewerOf(req, biz);
      if (!agent) return fail('Please enter your PIN again', 401);
      const q = String(body.q || '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60);
      if (q.length < 2) return json({ buyers: [] });
      let query = db().from('cob_orders')
        .select('store_name, contact_person, contact_number, gst_number, address, created_at')
        .eq('business_id', biz.id)
        .or(`store_name.ilike.%${q}%,contact_number.ilike.%${q}%`)
        .order('created_at', { ascending: false }).limit(60);
      if (!agent.company) {
        query = query.eq('agent_name', agent.name);
        if (agent.phone) query = query.eq('agent_number', agent.phone);
      }
      const { data, error } = await query;
      if (error) throw error;
      const seen = new Set();
      const buyers = [];
      for (const o of data || []) {
        const key = `${(o.store_name || '').trim().toLowerCase()}|${(o.contact_number || '').replace(/\D/g, '')}`;
        if (seen.has(key)) continue; // newest order of each buyer wins
        seen.add(key);
        buyers.push({
          name: o.store_name || '', contact_person: o.contact_person || '', phone: o.contact_number || '',
          gst: o.gst_number || '', address: o.address || '',
        });
        if (buyers.length >= 5) break;
      }
      return json({ buyers });
    }

    // Send order: the order is saved quietly, with the booking agent from this phone's PIN
    if (action === 'placeOrder') {
      const agent = await viewerOf(req, biz);
      if (!agent) return fail('Please enter your PIN again', 401);
      const o = body.order || {};
      const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
      const ref = t(o.ref, 40);
      if (!/^[a-z0-9-]{8,40}$/i.test(ref)) return fail('Bad order');
      const store_name = t(o.store_name, 200);
      const contact_number = t(o.contact_number, 40);
      if (!store_name || !contact_number) return fail('Store name and contact number are required');
      const num = (v) => (v == null || v === '' || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, 500).map((r) => ({
        art: t(r.art, 80), colour: t(r.colour, 60), size: t(r.size, 200),
        qty: Math.max(0, parseInt(r.qty, 10) || 0), rate: num(r.rate), total: num(r.total),
        amount: num(r.amount), gst_pct: num(r.gst_pct), gst: num(r.gst), mrp: t(r.mrp, 200) || undefined,
      }));
      if (!items.length) return fail('Empty order');
      const row = {
        business_id: biz.id, ref, store_name, contact_number,
        contact_person: t(o.contact_person, 200) || null,
        gst_number: t(o.gst_number, 30).toUpperCase() || null,
        address: t(o.address, 1000) || null,
        note: t(o.note, 1000) || null,
        pieces: Math.max(0, parseInt(o.pieces, 10) || 0),
        total: num(o.total),
        items,
        agent_name: agent.name,
        agent_area: agent.area || null,
        agent_number: agent.phone || null,
        updated_at: new Date().toISOString(),
      };
      // a copy of the Report PDF (replaces the older copy when the same order is sent again)
      if (typeof o.pdf === 'string' && o.pdf.startsWith('data:application/pdf;base64,')) {
        const { data: old } = await db().from('cob_orders').select('pdf_url')
          .eq('business_id', biz.id).eq('ref', ref).maybeSingle();
        row.pdf_url = await uploadDataUrl(o.pdf, `orders/${biz.id}`);
        if (old && old.pdf_url) await removeByUrl(old.pdf_url);
      }
      const { error } = await db().from('cob_orders').upsert(row, { onConflict: 'business_id,ref' });
      if (error) throw error;
      return json({ ok: true });
    }

    // who is this? master admin > company admin that owns this brand > catalogue PIN
    const master = isAdmin(req);
    const company = master ? null : await companyFromReq(req);
    const role = master ? 'master'
      : company && biz.admin_id === company.id ? 'admin' : null;
    if (!role) {
      return fail('Please log in', 401, { business: { name: biz.name, logo_url: biz.logo_url } });
    }
    const full = role === 'master' || role === 'admin';

    if (action === 'me') {
      const cat = await loadCatalogue(biz.id);
      const out = { business: publicBiz(biz), role, isAdmin: full, ...cat };
      if (master) {
        out.business.admin_id = biz.admin_id || null;
        const { data: admins } = await db().from('cob_admins').select('id, company_name').order('company_name');
        out.admins = admins || [];
      }
      return json(out);
    }

    // the 4-digit PIN only manages products
    const PIN_ACTIONS = ['saveProduct', 'uploadBig', 'toggleStock', 'toggleLogo', 'saveOverlay', 'deleteProduct'];
    if (!full && !PIN_ACTIONS.includes(action)) return fail('Only the admin can change this', 403);

    // ---------- Catalogue settings > Agents ----------
    const agentList = async () => {
      const { data, error } = await db().from('cob_agents').select('id, name, area, contact_number, pin, created_at')
        .eq('business_id', biz.id).order('created_at', { ascending: true });
      if (error) throw error;
      return json({ agents: data || [] });
    };
    if (action === 'listAgents') return agentList();

    if (action === 'addAgent') {
      const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
      const name = t(body.name, 80);
      if (!name) return fail('Enter the agent name');
      const contact = t(body.contact_number, 20);
      if (!contact) return fail('Enter the contact number');
      const { error } = await db().from('cob_agents').insert({
        business_id: biz.id, name, area: t(body.area, 80) || null, contact_number: contact, pin: await newAgentPin(biz),
      });
      if (error) throw error;
      return agentList();
    }

    if (action === 'newAgentPin') {
      const { error } = await db().from('cob_agents').update({ pin: await newAgentPin(biz) })
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return agentList();
    }

    if (action === 'removeAgent') {
      const { error } = await db().from('cob_agents').delete().eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return agentList();
    }

    // sharp copy of a product / colour photo, only opened by the Preview button
    if (action === 'uploadBig') {
      return json({ url: await uploadDataUrl(body.image, biz.id) });
    }

    // ---------- Catalogue settings > Orders ----------
    if (action === 'listOrders') {
      const { data, error } = await db().from('cob_orders')
        .select('id, store_name, contact_person, contact_number, gst_number, address, note, pieces, total, items, status, pdf_url, agent_name, agent_area, agent_number, created_at, updated_at')
        .eq('business_id', biz.id).order('created_at', { ascending: false }).limit(5000);
      if (error) throw error;
      return json({ orders: data || [] });
    }

    if (action === 'setOrderStatus') {
      const status = ['done', 'cancelled'].includes(body.status) ? body.status : 'pending';
      const { error } = await db().from('cob_orders').update({ status })
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json({ ok: true, status });
    }

    if (action === 'deleteOrder') {
      const { data: o } = await db().from('cob_orders').select('pdf_url')
        .eq('id', body.id).eq('business_id', biz.id).maybeSingle();
      if (!o) return fail('Order not found');
      const { error } = await db().from('cob_orders').delete().eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      if (o.pdf_url) await removeByUrl(o.pdf_url);
      return json({ ok: true });
    }

    // ---------- Brand page ----------
    if (action === 'updateBrand') {
      const row = brandRow(body);
      if (!row.name) return fail('Brand title is required');
      if (typeof body.logo === 'string' && body.logo.startsWith('data:')) {
        row.logo_url = await uploadDataUrl(body.logo, 'logos');
      }
      if (body.password) {
        checkPin(body.password);
        row.password_hash = hashPassword(String(body.password));
      }
      if (master && 'admin_id' in body) {
        let adminId = body.admin_id || null;
        if (adminId) {
          const { data } = await db().from('cob_admins').select('id').eq('id', adminId).maybeSingle();
          if (!data) adminId = null;
        }
        row.admin_id = adminId;
      }
      // catalogue link (/b/<link>) can be changed; it must not be used by another brand
      if (typeof body.new_slug === 'string' && body.new_slug.trim()) {
        const want = slugify(body.new_slug);
        if (want !== biz.slug) {
          const { data: taken } = await db().from('cob_businesses').select('id').eq('slug', want).maybeSingle();
          if (taken) return fail(`The link /b/${want} is already used by another brand`);
          row.slug = want;
        }
      }
      const { error } = await db().from('cob_businesses').update(row).eq('id', biz.id);
      if (error) throw error;
      if (row.logo_url && biz.logo_url) await removeByUrl(biz.logo_url);
      return json({ ok: true, slug: row.slug || biz.slug });
    }

    // ---------- Catalogue settings > Logo (on product images) ----------
    if (action === 'saveOverlay') {
      const overlay = await cleanOverlay(body.overlay, 'logos');
      if (!overlay) return fail('Nothing to save');
      const oldUrl = biz.overlay && biz.overlay.url;
      const { error } = await db().from('cob_businesses').update({ overlay }).eq('id', biz.id);
      if (error) throw error;
      if (oldUrl && oldUrl !== overlay.url) await removeByUrl(oldUrl);
      return json({ ok: true, overlay });
    }

    // ---------- Categories ----------
    if (action === 'addCategory') {
      const name = String(body.name || '').trim();
      if (!name) return fail('Enter a category name');
      const { data: last } = await db().from('cob_categories').select('sort')
        .eq('business_id', biz.id).order('sort', { ascending: false }).limit(1);
      const sort = last && last.length ? (last[0].sort || 0) + 1 : 0;
      const { error } = await db().from('cob_categories').insert({ business_id: biz.id, name, sort });
      if (error) throw error;
      return json(await loadCatalogue(biz.id));
    }

    if (action === 'renameCategory') {
      const name = String(body.name || '').trim();
      if (!name) return fail('Enter a category name');
      const { error } = await db().from('cob_categories').update({ name })
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json(await loadCatalogue(biz.id));
    }

    if (action === 'deleteCategory') {
      const { error } = await db().from('cob_categories').delete()
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json(await loadCatalogue(biz.id));
    }

    // ---------- Products ----------
    if (action === 'saveProduct') {
      const p = body.product || {};
      const art_no = String(p.art_no || '').trim();
      if (!art_no) return fail('Enter the Name / Art Number');
      const use_wsp = !!p.use_wsp;
      const use_mrp = !!p.use_mrp;

      let category_id = p.category_id || null;
      if (category_id) {
        const { data: c } = await db().from('cob_categories').select('id')
          .eq('id', category_id).eq('business_id', biz.id).maybeSingle();
        if (!c) category_id = null;
      }

      let existing = null;
      if (p.id) {
        const { data } = await db().from('cob_products').select('id, photo_url, photo_big_url, colours, sizes')
          .eq('id', p.id).eq('business_id', biz.id).maybeSingle();
        if (!data) return fail('Product not found', 404);
        existing = data;
      }

      // sizes: the brand's list, plus any older size already saved on this product
      const allowed = [...brandSizes(biz)];
      for (const z of (existing && Array.isArray(existing.sizes) ? existing.sizes : [])) {
        if (z && z.size && !z.custom && !allowed.includes(z.size)) allowed.push(z.size);
      }
      const sizes = cleanSizes(p.sizes, use_wsp, use_mrp, allowed);
      // Custom sets typed for this product
      const seen = new Set(sizes.map((z) => z.size.toUpperCase()));
      for (const c of Array.isArray(p.custom) ? p.custom.slice(0, 50) : []) {
        const name = String((c && c.size) || '').trim();
        if (!name) continue;
        if (name.length > 60) return fail(`"${name}" is too long (max 60 letters)`);
        if (seen.has(name.toUpperCase())) return fail(`"${name}" is listed twice`);
        seen.add(name.toUpperCase());
        const rates = cleanRates(c.rates, name, use_wsp, c.rel ? c.base : null);
        if (rates) { sizes.push({ size: name, custom: true, ...rateSetFields(rates, c.base, c.rel) }); continue; }
        const one = cleanSizes([{ size: name, wsp: c.wsp, mrp: c.mrp }], use_wsp, use_mrp, [name])[0];
        sizes.push({ ...one, custom: true, pcs: cleanPcs(c.pcs, name), ...cleanBase(c) });
      }
      if (!sizes.length) return fail('Tick at least one size or fill a Custom set');

      // main photo
      let photo_url = existing ? existing.photo_url : null;
      let photo_big_url = existing ? existing.photo_big_url : null;
      if (typeof p.photo === 'string' && p.photo.startsWith('data:')) {
        photo_url = await uploadDataUrl(p.photo, biz.id);
        if (existing && existing.photo_url) await removeByUrl(existing.photo_url);
        if (existing && existing.photo_big_url) await removeByUrl(existing.photo_big_url);
        photo_big_url = isOurFile(p.photo_big, biz.id) ? p.photo_big : null;
      } else if (p.photo === null && existing && existing.photo_url) {
        await removeByUrl(existing.photo_url);
        if (existing.photo_big_url) await removeByUrl(existing.photo_big_url);
        photo_url = null;
        photo_big_url = null;
      }

      // colour boxes: { type: 'photo', value: url }  or  { type: 'swatch', value: '#rrggbb' }
      const colours = [];
      for (const c of Array.isArray(p.colours) ? p.colours.slice(0, 30) : []) {
        if (!c || !c.value) continue;
        const name = String(c.name || '').trim().slice(0, 30);
        if (c.type === 'swatch') {
          const cmyk = /^C\d{1,3} M\d{1,3} Y\d{1,3} K\d{1,3}$/.test(String(c.cmyk || '')) ? c.cmyk : undefined;
          if (/^#[0-9a-fA-F]{6}$/.test(c.value)) colours.push({ type: 'swatch', value: c.value.toLowerCase(), name, ...(cmyk ? { cmyk } : {}) });
        } else if (c.type === 'photo') {
          // colour photo: small thumbnail (value) + catalogue photo (img) + sharp Preview copy (big)
          const extra = {};
          if (isOurFile(c.img, biz.id)) extra.img = c.img;
          if (isOurFile(c.big, biz.id)) extra.big = c.big;
          if (String(c.value).startsWith('data:')) colours.push({ type: 'photo', value: await uploadDataUrl(c.value, biz.id), name, ...extra });
          else if (/^https?:\/\//.test(c.value)) colours.push({ type: 'photo', value: c.value, name, ...extra });
        }
      }
      // once a product has colour photos, they replace the old colour boxes and the old main photo:
      // the 1st colour photo becomes the product photo
      const firstPhoto = colours.find((c) => c.type === 'photo' && c.img);
      if (firstPhoto) {
        for (let i = colours.length - 1; i >= 0; i--) if (colours[i].type !== 'photo') colours.splice(i, 1);
        photo_url = firstPhoto.img;
        photo_big_url = firstPhoto.big || null;
      } else if (existing && Array.isArray(existing.colours)) {
        // all colour photos removed: drop the product photo that came from them
        const oldImgs = new Set(existing.colours.flatMap((c) => [c && c.img, c && c.big]).filter(Boolean));
        if (oldImgs.has(photo_url)) photo_url = null;
        if (oldImgs.has(photo_big_url)) photo_big_url = null;
      }
      const keep = new Set(colours.flatMap((c) => [c.value, c.img, c.big]).filter(Boolean));
      if (existing) {
        if (existing.photo_url && existing.photo_url !== photo_url && !keep.has(existing.photo_url)) await removeByUrl(existing.photo_url);
        if (existing.photo_big_url && existing.photo_big_url !== photo_big_url && !keep.has(existing.photo_big_url)) await removeByUrl(existing.photo_big_url);
      }
      if (existing && Array.isArray(existing.colours)) {
        for (const old of existing.colours) {
          if (old && old.type === 'photo' && !keep.has(old.value)) await removeByUrl(old.value);
          if (old && old.img && !keep.has(old.img)) await removeByUrl(old.img);
          if (old && old.big && !keep.has(old.big)) await removeByUrl(old.big);
        }
      }

      const row = {
        business_id: biz.id,
        category_id,
        art_no,
        photo_url,
        photo_big_url,
        colours,
        use_wsp,
        use_mrp,
        sizes,
        in_stock: p.in_stock !== false,
      };

      if (existing) {
        const { error } = await db().from('cob_products').update(row).eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await db().from('cob_products').insert(row);
        if (error) throw error;
      }
      return json(await loadCatalogue(biz.id));
    }

    // ---------- GST slabs ----------
    if (action === 'saveGst') {
      const list = Array.isArray(body.slabs) ? body.slabs : [];
      if (!list.length) return fail('Add at least one slab');
      if (list.length > 20) return fail('Too many slabs');
      const clean = [];
      let blanks = 0;
      for (const [i, s] of list.entries()) {
        const n = i + 1;
        const pct = Number(s.pct);
        if (s.pct === '' || s.pct == null || !isFinite(pct) || pct < 0 || pct > 100) return fail(`Enter a valid GST % for slab ${n}`);
        let upto = null;
        if (s.upto !== '' && s.upto != null) {
          upto = Number(s.upto);
          if (!isFinite(upto) || upto <= 0) return fail(`Enter a valid amount for slab ${n}`);
        } else blanks += 1;
        clean.push({ upto, pct });
      }
      if (blanks > 1) return fail('Only one slab can have an empty amount ("and above")');
      const { error } = await db().from('cob_businesses').update({ gst_slabs: clean }).eq('id', biz.id);
      if (error) throw error;
      return json({ gst_slabs: clean });
    }

    // ---------- Reset Custom sets of saved products to the defaults ----------
    // scope 'album': every product (its category's defaults if it has some, else the album defaults)
    // scope 'category': every product in that category (category defaults, else album defaults)
    if (action === 'applyDefaults') {
      const { data: full } = await db().from('cob_businesses').select('size_groups').eq('id', biz.id).maybeSingle();
      const groups = full && Array.isArray(full.size_groups) ? full.size_groups : [];
      const cg = groups.find((g) => g.name === 'Custom');
      const albumSets = cg && Array.isArray(cg.sets) ? cg.sets : [];
      const { data: cats, error: ce } = await db().from('cob_categories').select('id, default_sets').eq('business_id', biz.id);
      if (ce) throw ce;
      const catSets = {};
      for (const c of cats || []) catSets[c.id] = Array.isArray(c.default_sets) ? c.default_sets : [];

      let q = db().from('cob_products').select('id, category_id, sizes, use_mrp').eq('business_id', biz.id);
      if (body.scope === 'category') q = q.eq('category_id', body.id);
      const { data: prods, error: pe } = await q;
      if (pe) throw pe;
      let updated = 0;
      for (const pr of prods || []) {
        const defs = (pr.category_id && catSets[pr.category_id] && catSets[pr.category_id].length) ? catSets[pr.category_id] : albumSets;
        if (!defs.length) continue;
        const normal = (Array.isArray(pr.sizes) ? pr.sizes : []).filter((z) => !z.custom);
        const taken = new Set(normal.map((z) => String(z.size).toUpperCase()));
        // a product keeps its own Base when the default ± pattern has no Base
        const own = (Array.isArray(pr.sizes) ? pr.sizes : []).find((z) => z.custom && z.base != null);
        const ownBase = own ? Number(own.base) : null;
        const mine = (Array.isArray(pr.sizes) ? pr.sizes : []).filter((z) => z.custom);
        const custom = defs
          .filter((d) => d && d.size && !taken.has(String(d.size).toUpperCase()))
          .map((d) => {
            if (Array.isArray(d.rates) && d.rates.length) {
              // a size the defaults leave without WSP keeps this product's own rate for it
              const same = mine.find((z) => String(z.size).toUpperCase() === String(d.size).toUpperCase());
              const own = (z) => (same && Array.isArray(same.rates) ? same.rates.find((r) => String(r.size).toUpperCase() === String(z).toUpperCase()) : null);
              // Base ± ₹ defaults: the product keeps its own Base
              const ownBase = (mine.find((z) => z.base != null) || {}).base ?? null;
              const base = d.base != null ? d.base : ownBase;
              const rates = d.rates.map((r) => {
                const o = own(r.size);
                const wsp = d.rel && base != null && r.off != null ? Math.round((Number(base) + Number(r.off)) * 100) / 100
                  : r.wsp != null ? r.wsp : (o ? o.wsp : null);
                return { size: r.size, wsp, mrp: r.mrp != null ? r.mrp : (o ? o.mrp : null), off: r.off ?? null };
              });
              return { size: d.size, custom: true, ...rateSetFields(rates, base, d.rel) };
            }
            const rel = !!d.rel || d.base != null;
            const base = d.base != null ? Number(d.base) : (rel ? ownBase : null);
            const off = d.off != null ? Number(d.off) : 0;
            const wsp = rel ? (base != null ? Math.round((base + off) * 100) / 100 : null) : (d.wsp ?? null);
            return { size: d.size, pcs: d.pcs || 1, wsp, mrp: d.mrp ?? null, off: rel ? off : null, base: rel ? base : null, rel, custom: true };
          });
        const use_mrp = !!pr.use_mrp || custom.some((x) => x.mrp != null || (Array.isArray(x.rates) && x.rates.some((r) => r.mrp != null)));
        const { error: ue } = await db().from('cob_products').update({ sizes: [...normal, ...custom], use_mrp }).eq('id', pr.id);
        if (ue) throw ue;
        updated += 1;
      }
      return json({ updated, ...(await loadCatalogue(biz.id)) });
    }

    // ---------- Default sets per category ----------
    if (action === 'saveCategorySets') {
      const { data: c } = await db().from('cob_categories').select('id')
        .eq('id', body.id).eq('business_id', biz.id).maybeSingle();
      if (!c) return fail('Category not found', 404);
      const default_sets = cleanSets(body.sets);
      const { error } = await db().from('cob_categories').update({ default_sets }).eq('id', c.id);
      if (error) throw error;
      const updated = await applySetChanges(biz.id, body.changes, c.id);
      return json({ updated, ...(await loadCatalogue(biz.id)) });
    }

    // ---------- Size lists ----------
    if (action === 'saveSizes') {
      const size_groups = cleanSizeGroups(body.groups);
      const { error } = await db().from('cob_businesses').update({ size_groups }).eq('id', biz.id);
      if (error) throw error;

      const updated = await applySetChanges(biz.id, body.changes);
      const cat = await loadCatalogue(biz.id);
      return json({ size_groups, updated, products: cat.products });
    }

    if (action === 'toggleStock') {
      const { error } = await db().from('cob_products').update({ in_stock: !!body.in_stock })
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json(await loadCatalogue(biz.id));
    }

    if (action === 'toggleLogo') {
      const { error } = await db().from('cob_products').update({ show_logo: !!body.show_logo })
        .eq('id', body.id).eq('business_id', biz.id);
      if (error) throw error;
      return json(await loadCatalogue(biz.id));
    }

    if (action === 'deleteProduct') {
      const { data: prod } = await db().from('cob_products').select('id, photo_url, photo_big_url, colours')
        .eq('id', body.id).eq('business_id', biz.id).maybeSingle();
      if (!prod) return fail('Product not found', 404);
      const { error } = await db().from('cob_products').delete().eq('id', prod.id);
      if (error) throw error;
      await removeByUrl(prod.photo_url);
      await removeByUrl(prod.photo_big_url);
      for (const c of Array.isArray(prod.colours) ? prod.colours : []) {
        if (c && c.type === 'photo') await removeByUrl(c.value);
        if (c && c.img && c.img !== prod.photo_url) await removeByUrl(c.img);
        if (c && c.big && c.big !== prod.photo_big_url) await removeByUrl(c.big);
      }
      return json(await loadCatalogue(biz.id));
    }

    return fail('Unknown action');
  } catch (e) {
    return fail(e.message || 'Server error', 500);
  }
}
