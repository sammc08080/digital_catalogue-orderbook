'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import BrandHeader from '../../../components/BrandHeader';
import OrderCard from '../../../components/OrderCard';
import { checkOrder, lineQty, orderText, orderRows } from '../../../lib/order';
import OrderReport from '../../../components/OrderReport';
import SearchBar from '../../../components/SearchBar';
import { slabLines } from '../../../lib/gst';
import { whatsappLink } from '../../../lib/social';
import { APP_VERSION } from '../../../lib/version';
import { brandMrpRule, applyMrpRule } from '../../../lib/sizes';
import { api } from '../../../lib/client';
import OrderPreview, { previewItems } from '../../../components/OrderPreview';

const EMPTY_CUSTOMER = { name: '', contact_person: '', phone: '', gst: '', address: '', note: '' };

export default function MainCatalogue() {
  const { slug } = useParams();
  const [info, setInfo] = useState(null); // { business, agent, categories, others, locked }
  const [known, setKnown] = useState({}); // every product loaded so far (selections stay when switching category)
  const [lists, setLists] = useState({}); // product ids per category
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState('');
  const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
  // past buyers shown while typing store name / number
  const [sugg, setSugg] = useState({ field: '', list: [] });
  const lookupTimer = useRef(null);
  const lookupSeq = useRef(0);
  const custRef = useRef(null);
  const [custError, setCustError] = useState('');
  const [cat, setCat] = useState(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null); // search results: product ids from all categories
  const [sel, setSel] = useState({});
  const [orderError, setOrderError] = useState('');
  const [making, setMaking] = useState(false);
  const [pdfMode, setPdfMode] = useState('full'); // 'report' | 'full'
  const [showMrp, setShowMrp] = useState(false); // one tick for the whole order
  const [pdf, setPdf] = useState(null); // { file, url, text, mode, bytes }
  const [review, setReview] = useState(null); // order preview: { lines, saved, ref }
  const [saveState, setSaveState] = useState(''); // '' | 'saving' | 'saved' | 'error'
  const [shareMsg, setShareMsg] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  async function fetchCat(params) {
    const r = await fetch(`/api/business?slug=${encodeURIComponent(slug)}${params || ''}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Could not load the catalogue');
    return d;
  }

  const mrpRule = useRef(null);

  function addProducts(products) {
    setKnown((k) => {
      const n = { ...k };
      // MRPs worked out from the catalogue's MRP % (Sizes tab), if one is set
      for (const p of products) n[p.id] = applyMrpRule(p, mrpRule.current);
      return n;
    });
    return products.map((p) => p.id);
  }

  // first visit: brand + first category (or the PIN box when locked)
  async function start() {
    setError('');
    try {
      const d = await fetchCat('');
      mrpRule.current = brandMrpRule(d.business);
      setInfo({ business: d.business, agent: d.agent || null, categories: d.categories || [], others: d.others || 0, locked: !!d.locked });
      if (d.locked) return;
      const ids = addProducts(d.products || []);
      const key = d.cat || 'all';
      setLists({ [key]: ids });
      setCat(key);
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => { start(); }, [slug]);

  async function openCat(key) {
    setCat(key);
    if (lists[key]) return;
    setLoadingList(true);
    try {
      const d = await fetchCat('&cat=' + encodeURIComponent(key));
      if (d.locked) return start();
      const ids = addProducts(d.products || []);
      setLists((l) => ({ ...l, [key]: ids }));
    } catch (e) {
      setError(e.message);
    }
    setLoadingList(false);
  }

  async function search(q) {
    setQuery(q);
    if (!q) return setFound(null);
    setLoadingList(true);
    try {
      const d = await fetchCat('&q=' + encodeURIComponent(q));
      if (d.locked) return start();
      setFound(addProducts(d.products || []));
    } catch (e) {
      setError(e.message);
    }
    setLoadingList(false);
  }

  // agents (and the admin) turn a product's stock on / off for everyone
  async function setStock(p, inStock) {
    setKnown((k) => ({ ...k, [p.id]: { ...k[p.id], in_stock: inStock } }));
    if (!inStock) setSel((s) => (s[p.id] ? { ...s, [p.id]: { ...s[p.id], on: false } } : s));
    try {
      await api('/api/business', { action: 'agentStock', slug, id: p.id, in_stock: inStock });
    } catch (e) {
      setKnown((k) => ({ ...k, [p.id]: { ...k[p.id], in_stock: !inStock } }));
      setError(e.message);
    }
  }

  async function enterPin(e) {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4}$/.test(pin)) return setPinError('Enter your 4-digit PIN');
    setPinBusy(true);
    try {
      await api('/api/business', { action: 'agentLogin', slug, pin });
      setPin('');
      setInfo(null);
      setKnown({});
      setLists({});
      await start();
    } catch (e2) {
      setPinError(e2.message);
    }
    setPinBusy(false);
  }

  async function changeAgent() {
    if (!window.confirm('Use a different PIN on this phone?')) return;
    try { await api('/api/business', { action: 'agentLogout', slug }); } catch (e) { /* ignore */ }
    setSel({});
    setKnown({});
    setLists({});
    setFound(null);
    setInfo((i) => ({ ...i, locked: true, agent: null }));
  }

  // everything the order needs, in the shape the order / PDF helpers expect
  const data = useMemo(() => (info && !info.locked
    ? { business: info.business, categories: info.categories, products: Object.values(known) } : null), [info, known]);
  const buyer = useMemo(() => ({ ...customer, agent: info && info.agent }), [customer, info]);

  const shown = useMemo(() => {
    const ids = found || lists[cat] || [];
    return ids.map((id) => known[id]).filter(Boolean);
  }, [found, lists, cat, known]);

  // live consolidated report for the bottom of the catalogue
  const liveReport = useMemo(() => {
    if (!data) return null;
    const lines = data.products.filter((p) => sel[p.id] && sel[p.id].on && p.in_stock);
    return orderRows(lines, sel, data.categories, data.business.gst_slabs);
  }, [data, sel]);

  const totals = useMemo(() => {
    if (!data) return { count: 0, pcs: 0 };
    let count = 0;
    let pcs = 0;
    for (const p of data.products) {
      const s = sel[p.id];
      if (s && s.on && p.in_stock) { count += 1; pcs += lineQty(p, s).pcs; }
    }
    return { count, pcs };
  }, [data, sel]);

  // Send order: check the order, then open the preview (the PDF is made in the background)
  function sendOrder() {
    setOrderError('');
    if (!customer.name.trim() || !customer.phone.trim()) {
      setCustError('Please fill in store name and contact number.');
      setOrderError('Fill in the customer details first.');
      if (custRef.current) custRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setCustError('');
    const chk = checkOrder(data.products, sel);
    if (chk.error) return setOrderError(chk.error);
    setShareMsg('');
    setReview({ lines: chk.lines, saved: false });
  }

  // make the chosen PDF whenever the preview opens or Report / Full is changed
  useEffect(() => {
    if (!review) return undefined;
    let stop = false;
    (async () => {
      setMaking(true);
      try {
        const { buildOrderPdf } = await import('../../../lib/orderPdf');
        const bytes = await buildOrderPdf({
          brand: data.business, customer: buyer, products: review.lines, categories: data.categories, sel, mode: pdfMode, showMrp,
        });
        if (stop) return;
        const safe = (customer.name || 'customer').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
        const name = `Order-${pdfMode === 'report' ? 'Report' : 'Full'}-${safe}-${new Date().toISOString().slice(0, 10)}.pdf`;
        const file = new File([bytes], name, { type: 'application/pdf' });
        setPdf((old) => {
          if (old && old.url) URL.revokeObjectURL(old.url);
          return { file, url: URL.createObjectURL(file), text: orderText(data.business, buyer, review.lines, data.categories, sel, showMrp), mode: pdfMode, bytes };
        });
      } catch (e) {
        if (!stop) setShareMsg('Could not make the PDF: ' + (e.message || 'please try again'));
      }
      if (!stop) setMaking(false);
    })();
    return () => { stop = true; };
  }, [review && review.lines, pdfMode, showMrp]);

  // Save and Share: the order is saved and locked (no more editing), then the PDF is shared
  function saveAndShare() {
    if (!review || review.saved || !pdf || making) return;
    const ref = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const locked = { ...review, saved: true, ref };
    setReview(locked);
    storeOrder(locked);
    sharePdf();
  }

  async function storeOrder(r) {
    setSaveState('saving');
    const ok = await saveOrder(r.lines, pdf.mode === 'report' ? pdf.bytes : null, r.ref);
    setSaveState(ok ? 'saved' : 'error');
  }

  // New order: clear everything for the next order
  function newOrder() {
    setReview(null);
    setSaveState('');
    setSel({});
    setCustomer(EMPTY_CUSTOMER);
    setSugg({ field: '', list: [] });
    setShareMsg('');
    setPdf((old) => { if (old && old.url) URL.revokeObjectURL(old.url); return null; });
    window.scrollTo(0, 0);
  }

  // quietly keeps a copy of the order for the brand's Orders list (customer is not asked)
  async function saveOrder(lines, reportBytes, ref) {
    try {
      const rep = orderRows(lines, sel, data.categories, data.business.gst_slabs);
      const order = {
        ref,
        store_name: customer.name, contact_person: customer.contact_person, contact_number: customer.phone,
        gst_number: customer.gst, address: customer.address, note: customer.note,
        pieces: rep.totalQty, total: rep.allPriced ? rep.grandTotal : (rep.grandTotal || null),
        items: rep.rows.map((r) => ({
          art: r.art, colour: r.colour ? (r.colour.name || '') : '', size: r.size, qty: r.qty, rate: r.rate, total: r.total,
          amount: r.amount, gst_pct: r.gstPct, gst: r.gst, mrp: showMrp ? r.mrpText : '',
        })),
      };
      // keep a copy of the Report PDF (made separately if the customer chose Full PDF)
      try {
        let rb = reportBytes;
        if (!rb) {
          const { buildOrderPdf } = await import('../../../lib/orderPdf');
          rb = await buildOrderPdf({ showMrp, brand: data.business, customer: buyer, products: lines, categories: data.categories, sel, mode: 'report' });
        }
        const u8 = new Uint8Array(rb);
        let bin = '';
        for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        order.pdf = 'data:application/pdf;base64,' + btoa(bin);
      } catch (e) { /* save the order without the PDF */ }
      const r = await fetch('/api/business', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'placeOrder', slug, order }),
      });
      return r.ok;
    } catch (e) {
      return false;
    }
  }

  async function sharePdf() {
    setShareMsg('');
    const file = pdf.file;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name, text: `Order from ${customer.name}` });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    downloadPdf();
    setShareMsg('Sharing is not available here, so the PDF was downloaded. Attach it in WhatsApp.');
  }

  function downloadPdf() {
    const a = document.createElement('a');
    a.href = pdf.url;
    a.download = pdf.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  if (error && !info) return <main className="wrap"><div className="error">{error}</div></main>;
  if (!info) return <main className="wrap"><p className="muted center">Loading catalogue…</p></main>;

  const b = info.business;

  // locked: only the brand card and the agent PIN box
  if (info.locked) {
    return (
      <main className="wrap">
        <BrandHeader b={b} />
        <div className="cat-version">Powered by TechIngen Solutions · {APP_VERSION}</div>
        <form className="card pin-card" onSubmit={enterPin}>
          <h3>Enter your PIN</h3>
          <p className="muted" style={{ margin: 0 }}>Enter the 4-digit PIN given by {b.name} to open the catalogue.</p>
          {pinError && <div className="error" style={{ marginTop: 10 }}>{pinError}</div>}
          <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} aria-label="4-digit PIN"
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} />
          <button className="btn full" disabled={pinBusy}>{pinBusy ? 'Checking…' : 'Open catalogue'}</button>
        </form>
      </main>
    );
  }

  const setC = (k) => (e) => setCustomer({ ...customer, [k]: e.target.value });

  // typing in Store name / Contact number looks up this agent's past buyers
  const typeBuyer = (k) => (e) => {
    const v = e.target.value;
    setCustomer({ ...customer, [k]: v });
    clearTimeout(lookupTimer.current);
    const q = v.trim();
    if (q.length < 2) { setSugg({ field: '', list: [] }); return; }
    const seq = ++lookupSeq.current;
    lookupTimer.current = setTimeout(async () => {
      try {
        const d = await api('/api/business', { action: 'buyerLookup', slug, q });
        if (seq === lookupSeq.current) setSugg({ field: k, list: d.buyers || [] });
      } catch (err) { /* suggestions are optional */ }
    }, 300);
  };
  const pickBuyer = (bu) => {
    lookupSeq.current++;
    clearTimeout(lookupTimer.current);
    setCustomer({ ...customer, name: bu.name, contact_person: bu.contact_person, phone: bu.phone, gst: bu.gst, address: bu.address });
    setSugg({ field: '', list: [] });
  };
  const closeSugg = () => setTimeout(() => setSugg({ field: '', list: [] }), 200);
  const buyerList = (k) => sugg.field === k && sugg.list.length > 0 && (
    <div className="buyer-sugg">
      {sugg.list.map((bu, i) => (
        <button type="button" key={i} onMouseDown={(e) => e.preventDefault()} onClick={() => pickBuyer(bu)}>
          <b>{bu.name}</b>
          <span>{[bu.contact_person, bu.phone].filter(Boolean).join(' · ')}</span>
        </button>
      ))}
    </div>
  );

  // orders go to the WhatsApp box on the Brand page; if empty, to the brand's Contact number
  const brandWa = whatsappLink(b.whatsapp) || whatsappLink(b.contact_number);

  // One page: Brand Page first, then customer details, catalogue, and Send order at the end
  return (
    <main className="wrap" style={{ paddingBottom: 10 }}>
      <BrandHeader b={b} />
      <div className="cat-version">Powered by TechIngen Solutions · {APP_VERSION}</div>
      {info.agent && (
        <div className="agent-bar">
          <span>{info.agent.company ? <>Booking as <b>Company</b> (admin login)</>
            : <>Booking agent: <b>{info.agent.name}</b>{info.agent.area ? ` (${info.agent.area})` : ''}{info.agent.phone ? ` · ${info.agent.phone}` : ''}</>}</span>
          {!info.agent.company && <button type="button" onClick={changeAgent}>Change</button>}
        </div>
      )}

      <div className="card" ref={custRef}>
        <h3>Buyer details</h3>
        {custError && <div className="error">{custError}</div>}
        <label className="field">Store name <span className="req">*</span>
          <input type="text" value={customer.name} onChange={typeBuyer('name')} onBlur={closeSugg} autoComplete="off" />
          {buyerList('name')}
        </label>
        <label className="field">Contact person
          <input type="text" value={customer.contact_person} onChange={setC('contact_person')} />
        </label>
        <label className="field">Contact number <span className="req">*</span>
          <input type="tel" value={customer.phone} onChange={typeBuyer('phone')} onBlur={closeSugg} autoComplete="off" />
          {buyerList('phone')}
        </label>
        <label className="field">GST number
          <input type="text" value={customer.gst} onChange={setC('gst')} style={{ textTransform: 'uppercase' }} />
        </label>
        <label className="field">Address
          <textarea value={customer.address} onChange={setC('address')} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>Note
          <textarea value={customer.note} onChange={setC('note')} placeholder="Transport / courier, delivery details, etc." />
        </label>
      </div>

      <SearchBar onSearch={search} />

      {!found && info.categories.length > 0 && (
        <div className="chips">
          {info.categories.map((c) => (
            <button key={c.id} className={'chip' + (cat === c.id ? ' active' : '')} onClick={() => openCat(c.id)}>{c.name}</button>
          ))}
          {info.others > 0 && (
            <button className={'chip' + (cat === 'others' ? ' active' : '')} onClick={() => openCat('others')}>Others</button>
          )}
        </div>
      )}
      <label className="check mrp-tick">
        <input type="checkbox" checked={showMrp} onChange={(e) => setShowMrp(e.target.checked)} /> Show MRP
      </label>
      {found && <p className="muted" style={{ margin: '4px 0 10px' }}>Search results for "{query}" in all categories. Clear the search box to go back.</p>}
      {error && <div className="error">{error}</div>}

      {loadingList ? <p className="muted center">Loading products…</p> : shown.length === 0 ? <p className="muted center">{query ? `No product found for "${query}".` : 'No products in this category yet.'}</p> : (
        <div className="grid">
          {shown.map((p) => (
            <OrderCard key={p.id} p={p} categories={data.categories} sel={sel[p.id]} overlay={b.overlay} showMrp={showMrp}
                onStock={info.agent ? setStock : undefined}
              onChange={(s) => setSel({ ...sel, [p.id]: s })} />
          ))}
        </div>
      )}

      <div className="card report-card" style={{ marginTop: 18 }}>
        <OrderReport showMrp={showMrp} customer={buyer} brand={b} report={liveReport || { rows: [], totalQty: 0, taxable: 0, totalGst: 0, grandTotal: 0, allPriced: true }} />
      </div>

      <div className="slab-note">
        {slabLines(b.gst_slabs).map((l, i) => <div key={i}>{l}</div>)}
      </div>

      <div className="order-bar">
        {orderError && <div className="error" style={{ marginBottom: 8 }}>{orderError}</div>}
        <button className="btn full" onClick={sendOrder}>
          {`Next${totals.count ? ` · ${totals.count} item${totals.count > 1 ? 's' : ''} · ${totals.pcs} pcs` : ''}`}
        </button>
      </div>

      {review && (
        <OrderPreview showMrp={showMrp} brand={b} buyer={buyer} items={previewItems(review.lines, sel)} categories={data.categories}
          report={liveReport} pdfMode={pdfMode} setPdfMode={setPdfMode} making={making}
          ready={!making && !!pdf && pdf.mode === pdfMode} shareMsg={shareMsg}
          brandWaHref={brandWa && pdf ? brandWa + (brandWa.includes('?') ? '&' : '?') + 'text=' + encodeURIComponent(pdf.text) : null}
          saved={review.saved} saveState={saveState} onSaveShare={saveAndShare} onRetry={() => storeOrder(review)}
          onShare={sharePdf} onDownload={downloadPdf} onNew={newOrder}
          onBack={() => setReview(null)} />
      )}
    </main>
  );
}
