'use client';

import { useEffect, useState } from 'react';
import { api, rupees, agentLine } from '../lib/client';
import { makeXlsx } from '../lib/xlsx';
import { gstPercent } from '../lib/gst';

const when = (iso) => {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
  };
};

// Catalogue settings > Orders: every order sent from the catalogue, Pending / Processed, Excel download
const STATUS = { pending: 'Pending', done: 'Processed', cancelled: 'Cancelled' };
const agentOf = (o) => (o.agent_name ? { name: o.agent_name, area: o.agent_area, phone: o.agent_number } : null);

export default function OrdersTab({ slug, brandName, gstSlabs }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [show, setShow] = useState('all'); // all | pending | done
  const [open, setOpen] = useState(null);

  async function load() {
    setError('');
    try {
      const d = await api('/api/business', { action: 'listOrders', slug });
      setOrders(d.orders);
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => { load(); }, [slug]);

  async function setStatus(o, status) {
    setError('');
    try {
      await api('/api/business', { action: 'setOrderStatus', slug, id: o.id, status });
      setOrders(orders.map((x) => (x.id === o.id ? { ...x, status } : x)));
    } catch (e) {
      setError(e.message);
    }
  }

  async function remove(o) {
    if (!window.confirm(`Delete the order from ${o.store_name}? Its saved PDF will also be deleted. This cannot be undone.`)) return;
    setError('');
    try {
      await api('/api/business', { action: 'deleteOrder', slug, id: o.id });
      setOrders(orders.filter((x) => x.id !== o.id));
    } catch (e) {
      setError(e.message);
    }
  }

  if (!orders) return <div className="card">{error ? <div className="error">{error}</div> : <p className="muted center">Loading orders…</p>}</div>;

  const q = query.trim().toLowerCase();
  const found = orders.filter((o) => !q || [o.store_name, o.contact_person, o.contact_number, o.address, o.gst_number, o.agent_name]
    .some((v) => String(v || '').toLowerCase().includes(q)));
  const list = found.filter((o) => show === 'all' || o.status === show);
  const count = (st) => found.filter((o) => o.status === st).length;

  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  const safeName = (v) => String(v || 'order').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

  // Excel copy of one order, made from the saved order (nothing extra is stored)
  function orderExcel(o) {
    const w = when(o.created_at);
    const r2 = (n) => Math.round(n * 100) / 100;
    const items = (o.items || []).map((r) => {
      if (r.amount != null || r.total == null) return r;
      // orders saved before v1.0.25: work out net value and GST from the total
      const pct = gstPercent(r.rate, gstSlabs);
      if (pct == null || !isFinite(pct)) return r;
      const amount = r2(r.total / (1 + pct / 100));
      return { ...r, amount, gst_pct: pct, gst: r2(r.total - amount) };
    });
    // the order was sent with Show MRP ticked: add an MRP column
    const withMrp = items.some((r) => r.mrp);
    const sum = (k) => r2(items.reduce((a, r) => a + (Number(r[k]) || 0), 0));
    const net = sum('amount'); const gst = sum('gst'); const grand = sum('total'); const qty = items.reduce((a, r) => a + (r.qty || 0), 0);
    const rows = [
      [`ORDER COPY - ${brandName || ''}`],
      ['Date', `${w.date}, ${w.time}`],
      ['Store name', o.store_name],
      ['Contact person', o.contact_person || ''],
      ['Contact number', o.contact_number],
      ['GST number', o.gst_number || ''],
      ['Address', o.address || ''],
      ['Note', o.note || ''],
      ['Status', STATUS[o.status] || 'Pending'],
      ['Booked by', o.agent_name ? agentLine(agentOf(o)).replace(/^Booked by: /, '') : ''],
      [],
      ['Sr', 'Art no', 'Colour', 'Size', 'Qty', 'Rate', 'Net value', 'GST %', 'GST', 'Total', ...(withMrp ? ['MRP'] : [])],
    ];
    const head = rows.length - 1;
    items.forEach((r, i) => rows.push([i + 1, r.art, r.colour || '', r.size, r.qty, r.rate == null ? '' : r.rate,
      r.amount == null ? '' : r.amount, r.gst_pct == null ? '' : r.gst_pct, r.gst == null ? '' : r.gst, r.total == null ? '' : r.total,
      ...(withMrp ? [r.mrp || ''] : [])]));
    rows.push(['', 'Total', '', '', qty, '', net, '', gst, grand]);
    const totalRow = rows.length - 1;
    rows.push([], ['Total net value', net], ['GST', gst], ['Grand total', grand]);
    const n = rows.length;
    const blob = makeXlsx(rows, { sheet: 'Order', widths: [16, 14, 14, 26, 7, 10, 12, 8, 10, 12, 22], bold: [0, head, totalRow, n - 3, n - 2, n - 1] });
    saveBlob(blob, `Order-${safeName(o.store_name)}-${new Date(o.created_at).toISOString().slice(0, 10)}.xlsx`);
  }

  function download() {
    const rows = [['Sr', 'Date', 'Time', 'Store name', 'Contact person', 'Contact number', 'GST number', 'Address', 'Note', 'Pieces', 'Total (Rs.)', 'Status', 'Booked by', 'Agent area', 'Agent number']];
    list.forEach((o, i) => {
      const w = when(o.created_at);
      rows.push([i + 1, w.date, w.time, o.store_name, o.contact_person || '', o.contact_number, o.gst_number || '',
        o.address || '', o.note || '', o.pieces, o.total == null ? '' : Number(o.total), STATUS[o.status] || 'Pending',
        o.agent_name || '', o.agent_area || '', o.agent_number || '']);
    });
    const blob = makeXlsx(rows, { sheet: 'Orders', widths: [5, 13, 10, 26, 20, 16, 18, 34, 28, 8, 13, 11, 20, 16, 16] });
    saveBlob(blob, `Orders-${safeName(brandName || 'orders')}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Orders ({orders.length})</h3>
        <button type="button" className="btn small mint" onClick={download} disabled={!list.length}>Download Excel</button>
      </div>
      {error && <div className="error">{error}</div>}
      <input type="text" placeholder="Search store, contact person, number, address, agent" value={query}
        onChange={(e) => setQuery(e.target.value)} style={{ marginTop: 0 }} />
      <div className="chips" style={{ margin: '10px 0' }}>
        {[['all', `All (${found.length})`], ['pending', `Pending (${count('pending')})`], ['done', `Processed (${count('done')})`], ['cancelled', `Cancelled (${count('cancelled')})`]].map(([k, label]) => (
          <button type="button" key={k} className={'chip' + (show === k ? ' active' : '')} onClick={() => setShow(k)}>{label}</button>
        ))}
      </div>

      {list.length === 0 && <p className="muted center">{orders.length ? 'No orders match.' : 'No orders yet. Orders appear here when customers tap Send order.'}</p>}

      {list.map((o) => {
        const w = when(o.created_at);
        return (
          <div className="order-row" key={o.id}>
            <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{o.store_name}</div>
                <div className="muted">{[o.contact_person, o.contact_number].filter(Boolean).join(' · ')}</div>
                {o.address && <div className="muted">{o.address}</div>}
                <div className="muted">{w.date}, {w.time} · {o.pieces} pcs{o.total != null ? ` · ${rupees(o.total)}` : ''}</div>
                {o.agent_name && <div className="muted"><b>{agentLine(agentOf(o))}</b></div>}
              </div>
              <span className={'status-tag ' + o.status}>{STATUS[o.status] || 'Pending'}</span>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              {o.status === 'cancelled'
                ? <button type="button" className="btn small blue" onClick={() => setStatus(o, 'pending')}>Undo cancel</button>
                : o.status === 'done'
                  ? <button type="button" className="btn small blue" onClick={() => setStatus(o, 'pending')}>Mark pending</button>
                  : <button type="button" className="btn small mint" onClick={() => setStatus(o, 'done')}>Mark processed</button>}
              {o.status !== 'cancelled' && (
                <button type="button" className="btn small blush" onClick={() => window.confirm(`Cancel the order from ${o.store_name}? It stays in the list marked Cancelled.`) && setStatus(o, 'cancelled')}>Cancel order</button>
              )}
              <button type="button" className="btn small blue" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? 'Hide items' : 'Items'}</button>
              <button type="button" className="btn small mint" onClick={() => orderExcel(o)}>Excel</button>
              {o.pdf_url && <a className="btn small blue" href={o.pdf_url} target="_blank" rel="noreferrer">Report PDF</a>}
              <button type="button" className="btn small blush" onClick={() => remove(o)}>Delete</button>
            </div>
            {open === o.id && (
              <div className="order-items">
                {o.gst_number && <div className="muted">GST: {o.gst_number}</div>}
                {o.note && <div className="muted">Note: {o.note}</div>}
                {(o.items || []).map((r, i) => (
                  <div key={i}>{i + 1}. {r.art}{r.colour ? ` | ${r.colour}` : ''} | {r.size} · Qty {r.qty}{r.total != null ? ` · ${rupees(r.total)}` : ''}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
