'use client';

import { NamedColour, SizeBox, productTitle } from './ProductCard';
import { lineQty } from '../lib/order';
import { useState } from 'react';
import { OverlayLogo } from './OverlayEditor';
import PhotoPreview, { previewPhotos } from './PhotoPreview';

// Product in the main catalogue: tick the image box first, then colours, sizes and sets
export default function OrderCard({ p, categories, sel, onChange, overlay }) {
  const s = sel || { on: false, colours: [], sizes: [], sets: '1' };
  const on = s.on && p.in_stock;
  const colours = p.colours || [];
  const q = lineQty(p, s);
  const [preview, setPreview] = useState(false);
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

  // tap a colour: show it big and select it (tap again to unselect); also ticks the product
  function tapColour(i) {
    if (!p.in_stock) return;
    setShown(i);
    if (!on) return onChange({ ...s, on: true, colours: [i] });
    toggle('colours', i);
  }

  return (
    <div className={'product' + (p.in_stock ? '' : ' out') + (on ? ' picked' : '')}>
      <div className="photo-wrap" onClick={() => p.in_stock && onChange({ ...s, on: !s.on })}>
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
        {!p.in_stock && <div><span className="badge-out">Out of stock</span></div>}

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
