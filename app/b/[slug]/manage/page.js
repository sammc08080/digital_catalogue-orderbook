'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api, compressImage, compressBig } from '../../../../lib/client';
import { brandSizeGroups, brandCustomSets, brandMrpRule, sizeWsp, sizeMrp, sizeParts } from '../../../../lib/sizes';
import SizeLists from '../../../../components/SizeLists';
import ProductCard, { ColourBox } from '../../../../components/ProductCard';
import SearchBar, { matchArt } from '../../../../components/SearchBar';
import GstSlabs from '../../../../components/GstSlabs';
import CategorySets from '../../../../components/CategorySets';
import RateSetEditor from '../../../../components/RateSetEditor';
import { setsToEditor, setsFromEditor, checkRateSets } from '../../../../lib/ratesets';
import LogoTab from '../../../../components/LogoTab';
import OrdersTab from '../../../../components/OrdersTab';
import AgentsTab from '../../../../components/AgentsTab';


function blankProduct(defaultSets) {
  const sets = setsToEditor(defaultSets);
  return { id: null, art_no: '', category_id: '', photo: undefined, photo_url: null, colours: [], use_wsp: true, use_mrp: true, sizes: {}, sets, oldSets: [], in_stock: true };
}

// ---------------- Product form ----------------
function ProductForm({ initial, categories, sizeGroups, albumSets, onCancel, onSave }) {
  // only Custom sets now; older Standard / Number sizes already on this product stay editable
  const groups = (() => {
    const extra = Object.keys(initial.sizes || {});
    return extra.length ? [{ name: 'Older sizes on this product (untick to remove)', sizes: extra }] : [];
  })();
  const SIZES = groups.flatMap((g) => g.sizes);
  const [p, setP] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // one photo per colour: small thumbnail + catalogue photo + sharp copy for the Preview button
  const [adding, setAdding] = useState(false);
  async function addColourPhoto(e) {
    const files = Array.from((e.target.files) || []);
    e.target.value = '';
    if (!files.length) return;
    setAdding(true);
    try {
      for (const f of files) {
        const value = await compressImage(f, 200, 0.85);
        const img = await compressImage(f);
        const big = await compressBig(f);
        setP((cur) => ({ ...cur, colours: [...cur.colours, { type: 'photo', value, img, big, name: '' }] }));
      }
    } catch (e2) {
      setError(e2.message);
    }
    setAdding(false);
  }
  const newPhotos = p.colours.some((c) => c.type === 'photo' && c.img);
  const oldBoxes = p.colours.some((c) => c.type !== 'photo' || !c.img);

  function removeColour(i) {
    setP({ ...p, colours: p.colours.filter((_, j) => j !== i) });
  }

  function toggleSize(s) {
    const sizes = { ...p.sizes };
    if (sizes[s] !== undefined) delete sizes[s];
    else sizes[s] = { wsp: '', mrp: '' };
    setP({ ...p, sizes });
  }

  function setPrice(s, key, v) {
    setP({ ...p, sizes: { ...p.sizes, [s]: { ...p.sizes[s], [key]: v } } });
  }

  const bad = (v) => v === '' || v == null || isNaN(Number(v));

  // new product: picking a category fills Custom with that category's default sets (or the album's)
  function changeCategory(category_id) {
    if (p.id) return setP({ ...p, category_id });
    const cat = categories.find((c) => c.id === category_id);
    const defs = cat && Array.isArray(cat.default_sets) && cat.default_sets.length ? cat.default_sets : (albumSets || []);
    const next = setsToEditor(defs);
    // keep the Base already typed on this product
    if (next.useBase && p.sets && p.sets.base !== '') next.base = p.sets.base;
    setP({ ...p, category_id, sets: next });
  }

  const sets0 = p.sets || { useBase: false, base: '', sets: [] };

  async function save(e) {
    e.preventDefault();
    setError('');
    if (!p.art_no.trim()) return setError('Enter the Name / Art Number');
    if (adding) return setError('Please wait, the colour photos are still being prepared');
    const unnamed = p.colours.findIndex((c) => c.type === 'photo' && c.img && !String(c.name || '').trim());
    if (unnamed >= 0) return setError(`Enter the colour name for colour photo ${unnamed + 1}`);
    const ticked = SIZES.filter((s) => p.sizes[s] !== undefined);
    const problem = checkRateSets(sets0, p.use_wsp, false);
    if (problem) return setError(problem);
    const sets = setsFromEditor(sets0, false);
    const keepOld = (p.oldSets || []).filter((x) => x.keep);
    if (!ticked.length && !sets.length && !keepOld.length) return setError('Add at least one Custom set');
    setBusy(true);
    try {
      await onSave({
        id: p.id,
        art_no: p.art_no,
        category_id: p.category_id || null,
        colours: p.colours,
        use_wsp: p.use_wsp,
        use_mrp: p.use_mrp,
        sizes: ticked.map((s) => ({
          size: s,
          wsp: p.use_wsp ? Number(p.sizes[s].wsp) : null,
          mrp: p.use_mrp && p.sizes[s].mrp !== '' ? Number(p.sizes[s].mrp) : null,
        })),
        custom: [
          ...sets.map((c) => ({ ...c, rates: c.rates.map((r) => ({ ...r, wsp: p.use_wsp ? r.wsp : null })) })),
          // older sets on this product are saved back exactly as they were
          ...keepOld.map(({ keep, ...x }) => x),
        ],
        in_stock: p.in_stock,
      });
    } catch (e2) {
      setError(e2.message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay">
      <form className="card" onSubmit={save}>
        <h2>{p.id ? 'Edit product' : 'Add product'}</h2>
        {error && <div className="error">{error}</div>}

        <label className="field">Name / Art Number <span className="req">*</span>
          <input type="text" value={p.art_no} onChange={(e) => setP({ ...p, art_no: e.target.value })} />
        </label>

        <label className="field">Category
          <select value={p.category_id || ''} onChange={(e) => changeCategory(e.target.value)}>
            <option value="">— No category —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>

        <div style={{ fontSize: 14, fontWeight: 600 }}>Colour photos</div>
        <p className="muted" style={{ margin: '2px 0 8px', fontSize: 13 }}>Upload one photo for each colour. The 1st photo shows first in the catalogue.</p>
        {!newPhotos && p.photo_url && (
          <div className="old-main">
            <img src={p.photo_url} alt="" />
            <span className="muted">Old main photo. It is replaced by the 1st colour photo when you add colour photos.</span>
          </div>
        )}
        <div className="colour-edit">
          {p.colours.length === 0 && <span className="muted">No colour photos yet</span>}
          {p.colours.map((c, i) => (
            <div className="colour-name-row" key={i}>
              {c.type === 'photo' && c.img ? <img className="colour-thumb" src={c.img} alt="" /> : <ColourBox c={c} />}
              <span className="colour-name-wrap">
                <input type="text" value={c.name || ''} maxLength={30} placeholder="Colour name (e.g. Navy Blue)"
                  onChange={(e) => setP({ ...p, colours: p.colours.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                {!(c.type === 'photo' && c.img) && <span className="muted cmyk-code">Old colour box{newPhotos ? ' (removed when saved)' : ''}</span>}
              </span>
              <button type="button" className="slab-x" onClick={() => removeColour(i)} aria-label="Remove colour">×</button>
            </div>
          ))}
        </div>
        <div className="colour-add">
          <span className={'btn small mint file-btn' + (adding ? ' disabled' : '')}>{adding ? 'Preparing photo…' : '+ Add colour photo'}
            <input type="file" accept="image/*" multiple onChange={addColourPhoto} disabled={adding} />
          </span>
          {oldBoxes && !newPhotos && <span className="muted" style={{ fontSize: 13 }}>Old colour boxes keep working until you add colour photos.</span>}
        </div>

        <div style={{ fontSize: 14, fontWeight: 600 }}>Price</div>
        <div className="row" style={{ margin: '6px 0 12px', gap: 18 }}>
          <label className="check"><input type="checkbox" checked={p.use_wsp} onChange={(e) => setP({ ...p, use_wsp: e.target.checked })} /> WSP</label>
        </div>

        {groups.map((g) => (
          <div key={g.name}>
            <div className="size-group-title">{g.name}</div>
            <div className={'size-grid' + (p.use_wsp && p.use_mrp ? ' one' : '')}>
              {g.sizes.map((s) => {
                const on = p.sizes[s] !== undefined;
                const v = on ? p.sizes[s] : {};
                return (
                  <div className={'size-row' + (on ? ' on' : '')} key={s}>
                    <label>
                      <input type="checkbox" checked={on} onChange={() => toggleSize(s)} />
                      {s}
                    </label>
                    {p.use_wsp && (
                      <input type="number" inputMode="decimal" min="0" step="0.01" placeholder={on ? 'WSP ₹' : ''}
                        disabled={!on} value={on ? v.wsp : ''} onChange={(e) => setPrice(s, 'wsp', e.target.value)} />
                    )}
                    {p.use_mrp && (
                      <input type="number" inputMode="decimal" min="0" step="0.01" placeholder={on ? 'MRP ₹' : ''}
                        disabled={!on} value={on ? v.mrp : ''} onChange={(e) => setPrice(s, 'mrp', e.target.value)} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        <div style={{ fontSize: 14, fontWeight: 600 }}>Sizes (Custom sets) <span style={{ color: 'var(--red)' }}>*</span></div>
        {(p.oldSets || []).length > 0 && (
          <div className="old-sets">
            <div className="size-group-title">Older sets on this product (kept as they are, untick to remove)</div>
            {p.oldSets.map((x, i) => (
              <label className="check" key={i}>
                <input type="checkbox" checked={x.keep} onChange={(e) => setP({ ...p, oldSets: p.oldSets.map((y, j) => (j === i ? { ...y, keep: e.target.checked } : y)) })} />
                {x.size}{(x.pcs || 1) > 1 ? ` · ${x.pcs} pcs` : ''}{x.wsp != null ? ` · WSP ₹${x.wsp}` : ''}{x.mrp != null ? ` · MRP ₹${x.mrp}` : ''}
              </label>
            ))}
          </div>
        )}
        <RateSetEditor value={sets0} onChange={(v) => setP({ ...p, sets: v })} showWsp={p.use_wsp} showMrp />

        <div style={{ marginBottom: 16 }}>
          <label className="switch">
            <input type="checkbox" checked={p.in_stock} onChange={(e) => setP({ ...p, in_stock: e.target.checked })} />
            <span className="track" />
            {p.in_stock ? 'In stock' : 'Out of stock'}
          </label>
        </div>

        <div className="row">
          <button className="btn" disabled={busy} style={{ flex: 1 }}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn blue" onClick={onCancel} disabled={busy} style={{ flex: 1 }}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

// ---------------- Categories tab ----------------
function CategoriesTab({ slug, categories, products, call, onSetsSaved }) {
  const [name, setName] = useState('');
  const [setsId, setSetsId] = useState(null);
  const [editId, setEditId] = useState(null);
  const [editName, setEditName] = useState('');

  async function add(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await call({ action: 'addCategory', name })) setName('');
  }

  async function rename(id) {
    if (await call({ action: 'renameCategory', id, name: editName })) setEditId(null);
  }

  async function remove(c) {
    const count = products.filter((p) => p.category_id === c.id).length;
    const msg = count
      ? `Delete category "${c.name}"? Its ${count} product(s) will stay, without a category.`
      : `Delete category "${c.name}"?`;
    if (window.confirm(msg)) await call({ action: 'deleteCategory', id: c.id });
  }

  return (
    <div className="card">
      <form className="row" onSubmit={add} style={{ flexWrap: 'nowrap', marginBottom: 8 }}>
        <input type="text" placeholder="Add your category" value={name} onChange={(e) => setName(e.target.value)} style={{ marginTop: 0 }} />
        <button className="btn">Add your category</button>
      </form>
      {categories.length === 0 && <p className="muted">No categories yet.</p>}
      {categories.map((c) => (
        <div className="list-item wrap" key={c.id}>
          {editId === c.id ? (
            <>
              <input type="text" className="grow" value={editName} onChange={(e) => setEditName(e.target.value)} style={{ marginTop: 0 }} autoFocus />
              <button className="btn small mint" onClick={() => rename(c.id)}>Save</button>
              <button className="btn small blue" onClick={() => setEditId(null)}>Cancel</button>
            </>
          ) : (
            <>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{c.name}</div>
                <div className="muted">
                  {products.filter((p) => p.category_id === c.id).length} product(s)
                  {Array.isArray(c.default_sets) && c.default_sets.length > 0 ? ` · ${c.default_sets.length} default set(s)` : ''}
                </div>
              </div>
              <button className="btn small mint" onClick={() => setSetsId(setsId === c.id ? null : c.id)}>Default sets</button>
              <button className="btn small blue" onClick={() => { setEditId(c.id); setEditName(c.name); }}>Rename</button>
              <button className="btn small blush" onClick={() => remove(c)}>Delete</button>
            </>
          )}
          {setsId === c.id && (
            <CategorySets slug={slug} category={c} products={products} onSaved={onSetsSaved} onClose={() => setSetsId(null)} />
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- Products tab ----------------
function ProductsTab({ categories, products: allProducts, call, onEdit, onAdd, logoReady }) {
  const [query, setQuery] = useState('');
  const products = allProducts.filter((p) => matchArt(p, query));
  const groups = categories.map((c) => ({ id: c.id, name: c.name, items: products.filter((p) => p.category_id === c.id) }));
  const known = new Set(categories.map((c) => c.id));
  const none = products.filter((p) => !p.category_id || !known.has(p.category_id));
  if (none.length) groups.push({ id: 'none', name: 'No category', items: none });

  async function remove(p) {
    if (window.confirm(`Delete "${p.art_no}"?`)) await call({ action: 'deleteProduct', id: p.id });
  }

  return (
    <div>
      <SearchBar onSearch={setQuery} />
      <button className="btn full" onClick={onAdd}>+ Add product</button>
      {products.length === 0 && (
        <p className="muted center" style={{ marginTop: 20 }}>{query ? `No product found for "${query}".` : 'No products yet.'}</p>
      )}
      {groups.filter((g) => g.items.length).map((g) => (
        <div key={g.id}>
          <div className="section-title">{g.name} ({g.items.length})</div>
          <div className="grid">
            {g.items.map((p) => (
              <ProductCard key={p.id} p={p} categories={categories}>
                <label className="switch" style={{ marginTop: 'auto' }}>
                  <input type="checkbox" checked={p.in_stock} onChange={(e) => call({ action: 'toggleStock', id: p.id, in_stock: e.target.checked })} />
                  <span className="track" />
                  In stock
                </label>
                {logoReady && (
                  <label className="switch">
                    <input type="checkbox" checked={p.show_logo !== false} onChange={(e) => call({ action: 'toggleLogo', id: p.id, show_logo: e.target.checked })} />
                    <span className="track" />
                    Logo on image
                  </label>
                )}
                <div className="row">
                  <button className="btn small blue" onClick={() => onEdit(p)} style={{ flex: 1 }}>Edit</button>
                  <button className="btn small blush" onClick={() => remove(p)} style={{ flex: 1 }}>Delete</button>
                </div>
              </ProductCard>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------- Page ----------------
export default function ManagePage() {
  const { slug } = useParams();
  const [state, setState] = useState('loading'); // loading | login | ready | missing
  const [biz, setBiz] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [role, setRole] = useState(null); // master | admin | pin
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [tab, setTab] = useState('products');
  const [editing, setEditing] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const d = await api('/api/business', { action: 'me', slug });
      setBiz(d.business);
      setIsAdmin(!!d.isAdmin);
      setRole(d.role);
      if (!d.isAdmin) setTab('products');
      setCategories(d.categories);
      setProducts(d.products);
      setState('ready');
    } catch (e) {
      if (e.status === 401) { setBiz(e.data && e.data.business); setState('login'); }
      else if (e.status === 404) setState('missing');
      else { setError(e.message); setState('login'); }
    }
  }

  useEffect(() => { load(); }, [slug]);

  // runs an action and refreshes the catalogue; returns true on success
  async function call(body) {
    setError('');
    try {
      const d = await api('/api/business', { ...body, slug });
      setCategories(d.categories);
      setProducts(d.products);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function saveProduct(product) {
    // sharp Preview copies go up one by one first (each is too big to send together)
    const up = async (img) => {
      if (typeof img !== 'string' || !img.startsWith('data:')) return img;
      try { return (await api('/api/business', { action: 'uploadBig', slug, image: img })).url; } catch (e) { return undefined; }
    };
    const colours = [];
    for (const c of product.colours || []) {
      if (c.type === 'photo' && typeof c.img === 'string' && c.img.startsWith('data:')) {
        // the catalogue photo must upload; the sharp copy is optional
        const img = (await api('/api/business', { action: 'uploadBig', slug, image: c.img })).url;
        colours.push({ ...c, img, big: await up(c.big) });
      } else colours.push(c.type === 'photo' ? { ...c, big: await up(c.big) } : c);
    }
    product = { ...product, colours };
    const d = await api('/api/business', { action: 'saveProduct', slug, product });
    setCategories(d.categories);
    setProducts(d.products);
    setEditing(null);
  }

  function openEdit(p) {
    const sizes = {};
    const customList = [];
    (p.sizes || []).forEach((s) => {
      const w = sizeWsp(s, p);
      const m = sizeMrp(s, p);
      if (s.custom) customList.push({ ...s, wsp: w, mrp: m });
      else sizes[s.size] = { wsp: w == null ? '' : String(w), mrp: m == null ? '' : String(m) };
    });
    // sets with size rates are edited; older sets (Pcs / Base) stay exactly as they are
    const sets = setsToEditor(customList.filter((x) => Array.isArray(x.rates) && x.rates.length));
    const oldSets = customList.filter((x) => !(Array.isArray(x.rates) && x.rates.length))
      .map(({ custom, ...x }) => ({ size: x.size, pcs: x.pcs, wsp: x.wsp ?? null, mrp: x.mrp ?? null, off: x.off ?? null, base: x.base ?? null, rel: !!x.rel, keep: true }));
    const hasW = (p.sizes || []).some((s) => sizeParts(s, p).some((x) => x.wsp != null));
    const hasM = true;
    setEditing({
      id: p.id, art_no: p.art_no, category_id: p.category_id || '', photo: undefined,
      photo_url: p.photo_url, colours: Array.isArray(p.colours) ? p.colours : [],
      use_wsp: hasW || !hasM, use_mrp: hasM, sizes, sets, oldSets, in_stock: p.in_stock,
    });
  }

  async function login(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/business', { action: 'login', slug, password });
      setPassword('');
      await load();
    } catch (e2) {
      setError(e2.message);
    }
    setBusy(false);
  }

  async function logout() {
    await api('/api/business', { action: 'logout', slug }).catch(() => {});
    setState('login');
  }

  if (state === 'loading') return <main className="wrap"><p className="muted center">Loading…</p></main>;
  if (state === 'missing') return <main className="wrap"><div className="error">Business not found.</div></main>;

  if (state === 'login') {
    return (
      <main className="wrap" style={{ maxWidth: 420, paddingTop: 50 }}>
        <form className="card center" onSubmit={login}>
          {biz && (biz.logo_url ? <img className="logo big" src={biz.logo_url} alt="" />
            : <span className="logo big logo-ph">{(biz.name || '?').charAt(0).toUpperCase()}</span>)}
          <h2 style={{ marginTop: 10 }}>{biz ? biz.name : 'Catalogue settings'}</h2>
          <div className="muted" style={{ marginBottom: 12 }}>Catalogue settings</div>
          {error && <div className="error">{error}</div>}
          <label className="field" style={{ textAlign: 'left' }}>Catalogue settings PIN (4 digits)
            <input type="password" inputMode="numeric" maxLength={4} value={password}
              onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 4))} autoFocus />
          </label>
          <button className="btn full" disabled={busy}>{busy ? 'Please wait…' : 'Log in'}</button>
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="row between" style={{ marginBottom: 14, flexWrap: 'nowrap' }}>
        <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
          {biz.logo_url ? <img className="logo" src={biz.logo_url} alt="" />
            : <span className="logo logo-ph">{biz.name.charAt(0).toUpperCase()}</span>}
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0 }}>{biz.name}</h2>
            <div className="muted" style={{ fontWeight: 700 }}>Catalogue settings</div>
            <a className="muted" href={`/b/${biz.slug}`} target="_blank" rel="noreferrer">View catalogue ↗</a>
          </div>
        </div>
        {role === 'master' ? <a className="btn small blue" href="/admin">Master admin</a>
          : role === 'admin' ? <a className="btn small blue" href="/company">Admin</a>
            : <button className="btn small blue" onClick={logout}>Log out</button>}
      </div>

      <div className="tabs">
        <button className={'tab' + (tab === 'products' ? ' active' : '')} onClick={() => setTab('products')}>Products ({products.length})</button>
        {isAdmin && (
          <>
            <button className={'tab' + (tab === 'categories' ? ' active' : '')} onClick={() => setTab('categories')}>Categories ({categories.length})</button>
            <button className={'tab' + (tab === 'sizes' ? ' active' : '')} onClick={() => setTab('sizes')}>Sizes</button>
            <button className={'tab' + (tab === 'gst' ? ' active' : '')} onClick={() => setTab('gst')}>GST slabs</button>
            <button className={'tab' + (tab === 'orders' ? ' active' : '')} onClick={() => setTab('orders')}>Orders</button>
            <button className={'tab' + (tab === 'agents' ? ' active' : '')} onClick={() => setTab('agents')}>Agents</button>
          </>
        )}
        <button className={'tab' + (tab === 'logo' ? ' active' : '')} onClick={() => setTab('logo')}>Logo</button>
      </div>

      {error && <div className="error">{error}</div>}

      {tab === 'products' || (!isAdmin && tab !== 'logo') ? (
        <ProductsTab categories={categories} products={products} call={call} onEdit={openEdit} onAdd={() => setEditing(blankProduct(brandCustomSets(biz)))}
          logoReady={!!(biz.overlay && biz.overlay.on && biz.overlay.url)} />
      ) : tab === 'categories' ? (
        <CategoriesTab slug={slug} categories={categories} products={products} call={call}
          onSetsSaved={(d) => { setCategories(d.categories); setProducts(d.products); }} />
      ) : tab === 'sizes' ? (
        <SizeLists slug={slug} groups={brandSizeGroups(biz)} customSets={brandCustomSets(biz)} mrpRule={brandMrpRule(biz)} products={products}
          onSaved={(size_groups, prods) => { setBiz({ ...biz, size_groups }); if (prods) setProducts(prods); }} />
      ) : tab === 'agents' ? (
        <AgentsTab slug={slug} />
      ) : tab === 'orders' ? (
        <OrdersTab slug={slug} brandName={biz.name} gstSlabs={biz.gst_slabs} />
      ) : tab === 'logo' ? (
        <LogoTab slug={slug} overlay={biz.overlay} sampleImage={(products.find((x) => x.photo_url) || {}).photo_url || null}
          onSaved={(overlay) => setBiz({ ...biz, overlay })} />
      ) : (
        <GstSlabs slug={slug} slabs={biz.gst_slabs} onSaved={(gst_slabs) => setBiz({ ...biz, gst_slabs })} />
      )}

      {editing && (
        <ProductForm initial={editing} categories={categories} sizeGroups={brandSizeGroups(biz)} albumSets={brandCustomSets(biz)} onCancel={() => setEditing(null)} onSave={saveProduct} />
      )}
    </main>
  );
}
