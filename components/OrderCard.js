'use client';

import { NamedColour, SizeBox, productTitle } from './ProductCard';
import { lineQty } from '../lib/order';
import { useState } from 'react';
import { OverlayLogo } from './OverlayEditor';
import PhotoPreview, { previewPhotos } from './PhotoPreview';
import { sizeParts } from '../lib/sizes';
import { rupees } from '../lib/client';

// Product in the main catalogue: tick the image box first, then colours, sizes and sets
export default function OrderCard({ p, categories, sel, onChange, overlay, showMrp, onStock }) {
  const s = sel || { on: false, colours: [], sizes: [], sets: '1' };
  const on = s.on && p.in_stock;
  const colours = p.colours || [];
  const q = lineQty(p, s);
  const [preview, setPreview] = useState(false);
  // Show MRP ticked (one tick for the whole order): MRP table with every size, if any MRP is filled
  const allParts = (p.sizes || []).flatMap((z) => sizeParts(z, p));
  const mrpRows = showMrp && allParts.some((x) => x.mrp != null) ? allParts : [];
  const photos = previewPhotos(p);
  // the colour shown in the big image: the 1st colour by default, selected or not
  const [shown, setShown] = useState(0);
  const sc = colours[shown];
  const bigSrc = (sc && sc.type === 'photo' && sc.img) || p.photo_url || (sc && sc.type === 'photo' ? sc.value : null);
  const startAt = Math.max(0, photos.findIndex((x) => x.colour === shown));

  const toggle = (key, val) => {
    const list = s[key].includes(val) ? s[key].filter((x) => x !== val) : [...s[key], val];
    onChange({ ...s, [key]: list });
  };

  // ticking a product auto-selects whatever has only one option (1 colour, 1 size / set) and starts at 1 set
  function tickOn(extra) {
    const next = { ...s, on: true, ...extra };
    const sizes = p.sizes || [];
    if (colours.length === 1 && !next.colours.length) next.colours = [0];
    if (sizes.length === 1 && !next.sizes.length) next.sizes = [sizes[0].size];
    if (!String(next.sets || '').trim()) next.sets = '1';
    return next;
  }

  // tap a colour: show it big and select it (tap again to unselect); also ticks the product
  function tapColour(i) {
    if (!p.in_stock) return;
    setShown(i);
    if (!on) return onChange(tickOn({ colours: [i] }));
    toggle('colours', i);
  }

  return (
    <div className={'product' + (p.in_stock ? '' : ' out') + (on ? ' picked' : '')}>
      <div className="photo-wrap" onClick={() => p.in_stock && onChange(s.on ? { ...s, on: false } : tickOn({}))}>
        {bigSrc ? <img className="photo" src={bigSrc} alt={p.art_no + (sc && sc.name ? ' ' + sc.name : '')} loading="lazy" />
          : <div className="photo-ph">No image</div>}
        {p.show_logo !== false && <OverlayLogo o={overlay} />}
        <span className={'pick-box' + (on ? ' on' : '')}>{on ? '✓' : ''}</span>
      </div>
      {photos.length > 0 && (
        <button type="button" className="preview-btn" onClick={() => setPreview(true)}>Preview</button>
      )}
      {preview && (
        <PhotoPreview title={productTitle(p, categories)} photos={photos} start={startAt} overlay={overlay}
          showLogo={p.show_logo !== false} onClose={() => setPreview(false)} />
      )}
      <div className="body">
        <div className="art">{productTitle(p, categories)}</div>
        {mrpRows.length > 0 && (
          <table className="mrp-table">
            <thead><tr><th>Art no</th><th>Size</th><th>MRP ₹</th></tr></thead>
            <tbody>
              {mrpRows.map((r, i) => (
                <tr key={i}>
                  <td>{i === 0 ? p.art_no : ''}</td>
                  <td>{r.size}</td>
                  <td className={r.mrp == null ? 'none' : ''}>{r.mrp == null ? '—' : rupees(r.mrp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {onStock && (
          <label className="switch stock-switch">
            <input type="checkbox" checked={!!p.in_stock} onChange={(e) => onStock(p, e.target.checked)} />
            <span className="track" />
            {p.in_stock ? 'In stock' : 'Out of stock'}
          </label>
        )}
        {!p.in_stock && !onStock && <div><span className="badge-out">Out of stock</span></div>}

        <div className={'options' + (on ? '' : ' locked')}>
          {colours.length > 0 && (
            <>
              <div className="opt-label">Colour</div>
              <div className="box-row">
                {colours.map((c, i) => (
                  <NamedColour key={i} c={c} disabled={!p.in_stock} selected={on && s.colours.includes(i)} showing={i === shown}
                    onClick={() => tapColour(i)} />
                ))}
              </div>
            </>
          )}
          <div className="opt-label">Size</div>
          <div className="box-row">
            {(p.sizes || []).map((z) => (
              <SizeBox key={z.size} s={z} p={p} disabled={!on} selected={on && s.sizes.includes(z.size)} onClick={() => toggle('sizes', z.size)} />
            ))}
          </div>
          <label className="opt-label" style={{ display: 'block' }}>No. of sets
            <input type="number" inputMode="numeric" min="1" disabled={!on} value={on ? s.sets : ''}
              onChange={(e) => onChange({ ...s, sets: e.target.value })} style={{ marginTop: 4, padding: '7px 10px' }} />
          </label>
          {on && q.pcs > 0 && (
            <div className="calc">{q.formula}</div>
          )}
        </div>
      </div>
    </div>
  );
}
