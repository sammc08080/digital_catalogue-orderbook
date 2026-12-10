'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { productTitle } from './ProductCard';
import { sizePcs, sizeParts } from '../lib/sizes';
import { rupees, agentLine } from '../lib/client';

// One card per article + colour, with the sizes and quantities chosen
export function previewItems(lines, sel) {
  const items = [];
  for (const p of lines) {
    const s = sel[p.id];
    const sets = Math.max(0, parseInt(s.sets, 10) || 0);
    const sizes = (p.sizes || []).filter((z) => s.sizes.includes(z.size)).map((z) => ({
      size: z.size, per: sizePcs(z), pcs: sizePcs(z) * sets,
      mrps: sizeParts(z, p).filter((x) => x.mrp != null).map((x) => ({ size: x.size, mrp: x.mrp })),
    }));
    const colours = (p.colours || []).length ? s.colours.map((i) => ({ i, c: p.colours[i] })).filter((x) => x.c) : [{ i: null, c: null }];
    for (const { i, c } of colours) {
      const img = (c && c.type === 'photo' && (c.img || c.value)) || p.photo_url || null;
      items.push({ key: p.id + ':' + i, i, p, c, img, sets, sizes, pcs: sizes.reduce((a, z) => a + z.pcs, 0) });
    }
  }
  return items;
}

export default function OrderPreview({
  brand, buyer, items, categories, report, pdfMode, setPdfMode, making, ready, shareMsg, brandWaHref, showMrp,
  saved, saveState, onSaveShare, onRetry, onShare, onDownload, onNew, onBack,
}) {
  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; };
  }, []);

  const pcs = items.reduce((a, x) => a + x.pcs, 0);

  return createPortal(
    <div className="op-full" role="dialog" aria-label="Order preview">
      <div className="op-head">
        {!saved && <button type="button" className="op-back" onClick={onBack}>‹ Edit</button>}
        <b>{saved ? 'Order saved' : 'Order preview'}</b>
      </div>
      <div className="op-body">
        {saved && (
          <div className={'op-saved' + (saveState === 'error' ? ' bad' : '')}>
            {saveState === 'error' ? (
              <>
                <b>The order could not be saved.</b> Check the internet and try again.
                <button type="button" className="btn small" onClick={onRetry} style={{ marginTop: 8 }}>Try saving again</button>
              </>
            ) : (
              <>
                <b>{saveState === 'saving' ? 'Saving order…' : '✓ Order saved'}</b>
                <span>This order is locked and cannot be edited. To change it, make a new order and ask the admin to cancel this one.</span>
              </>
            )}
          </div>
        )}
        <div className="op-buyer">
          <b>{buyer.name}</b>
          <span>{[buyer.contact_person, buyer.phone].filter(Boolean).join(' · ')}</span>
          {buyer.agent && buyer.agent.name && <span>{agentLine(buyer.agent)}</span>}
        </div>

        <div className="op-grid">
          {items.map((x) => (
            <div className="op-card" key={x.key}>
              <div className="op-img">{x.img ? <img src={x.img} alt="" loading="lazy" /> : <span className="muted">No image</span>}</div>
              <div className="op-info">
                <div className="op-art">{productTitle(x.p, categories)}</div>
                {x.c && (
                  <div className="op-colour">
                    {x.c.type !== 'photo' && <span className="op-dot" style={{ background: x.c.value }} />}
                    {x.c.name || `Colour ${x.i + 1}`}
                  </div>
                )}
                <div className="op-sizes">
                  {x.sizes.map((z) => (
                    <span key={z.size} className="op-size"><b>{z.size}</b>{z.per > 1 ? ` (${z.per} pcs)` : ''}: {z.pcs}</span>
                  ))}
                </div>
                <div className="op-qty">{x.sets} set{x.sets > 1 ? 's' : ''} · <b>{x.pcs} pcs</b></div>
                {showMrp && x.sizes.some((z) => z.mrps.length) && (
                  <div className="op-mrp">MRP: {x.sizes.flatMap((z) => z.mrps).map((m) => `${m.size} ₹${Number(m.mrp).toLocaleString('en-IN')}`).join(' · ')}</div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="op-total">
          <span>{items.length} item{items.length > 1 ? 's' : ''} · {pcs} pcs</span>
          {report && report.grandTotal > 0 && <b>Grand total {rupees(report.grandTotal)}</b>}
        </div>

        {!saved ? (
          <>
            <div className="pdf-choice">
              {[['report', 'Report PDF', 'Order summary table only'], ['full', 'Full PDF', 'With product images + summary']].map(([k, label, hint]) => (
                <button type="button" key={k} className={'pdf-box' + (pdfMode === k ? ' on' : '')} onClick={() => setPdfMode(k)} aria-pressed={pdfMode === k}>
                  <span className="pdf-tick">{pdfMode === k ? '✓' : ''}</span>
                  <span className="pdf-label">{label}</span>
                  <span className="pdf-hint">{hint}</span>
                </button>
              ))}
            </div>
            {shareMsg && <div className="ok">{shareMsg}</div>}
            <div className="op-actions">
              <button type="button" className="btn blue" onClick={onBack}>Edit</button>
              <button type="button" className="btn" onClick={onSaveShare} disabled={!ready}>{making ? 'Making PDF…' : 'Save and Share'}</button>
            </div>
          </>
        ) : (
          <>
            {shareMsg && <div className="ok">{shareMsg}</div>}
            <button type="button" className="btn full" onClick={onShare} style={{ marginBottom: 10 }}>Share {pdfMode === 'report' ? 'Report' : 'Full'} PDF on WhatsApp</button>
            {brandWaHref && (
              <a className="btn full mint" style={{ marginBottom: 10 }} target="_blank" rel="noreferrer" href={brandWaHref}>
                Send order to {brand.name} WhatsApp
              </a>
            )}
            <button type="button" className="btn full mint" onClick={onDownload} style={{ marginBottom: 10 }}>Download PDF</button>
            <button type="button" className="btn full blue" onClick={onNew}>New order</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
