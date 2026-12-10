'use client';

import { readPng } from '../lib/client';

export const OVERLAY_DEFAULT = { on: true, x: 50, y: 50, size: 30, url: null };

// The logo as it sits on a product image (centre at x %, y %; width = size % of the image)
export function OverlayLogo({ o }) {
  const src = o && (o.logo || o.url);
  if (!o || !o.on || !src) return null;
  return (
    <img className="overlay-logo" src={src} alt=""
      style={{ left: `${o.x}%`, top: `${o.y}%`, width: `${o.size}%` }} />
  );
}

// Catalogue settings > Logo: PNG upload: PNG upload, 3 sliders, On/Off, live preview
export default function OverlayEditor({ value, onChange, sampleImage, setError }) {
  const o = { ...OVERLAY_DEFAULT, ...(value || {}) };
  const set = (k, v) => onChange({ ...o, [k]: v });

  async function pick(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      onChange({ ...o, logo: await readPng(f), remove: false });
    } catch (err) {
      setError(err.message);
    }
  }

  const has = !!(o.logo || o.url);
  const slider = (key, label, left, right) => (
    <label className="ov-slider">
      <span className="row between"><b>{label}</b><span>{o[key]}%</span></span>
      <input type="range" min="10" max="90" value={o[key]} onChange={(e) => set(key, Number(e.target.value))} />
      <span className="row between muted" style={{ fontSize: 11 }}><span>{left}</span><span>{right}</span></span>
    </label>
  );

  return (
    <div className="ov-box">
      <div className="section-title" style={{ marginTop: 0 }}>Logo on product images</div>
      <p className="muted" style={{ margin: '0 0 8px', fontSize: 13 }}>
        Upload a PNG without background. It shows on every product image in the customer catalogue. To hide it on one image, use the “Logo on image” switch on that product in the Products tab.
      </p>

      <div className="ov-preview">
        {sampleImage ? <img src={sampleImage} alt="" className="ov-sample" /> : <div className="ov-sample ov-blank">Product image</div>}
        <OverlayLogo o={{ ...o, on: true }} />
      </div>

      <div className="row" style={{ margin: '10px 0' }}>
        <span className="btn small mint file-btn">{has ? 'Change PNG logo' : 'Upload PNG logo'}
          <input type="file" accept="image/png,image/*" onChange={pick} />
        </span>
        {has && <button type="button" className="btn small blush" onClick={() => onChange({ ...o, logo: null, url: null, remove: true })}>Remove</button>}
        <label className="switch" style={{ marginLeft: 'auto' }}>
          <input type="checkbox" checked={o.on} onChange={(e) => set('on', e.target.checked)} />
          <span className="track" />
          {o.on ? 'On' : 'Off'}
        </label>
      </div>

      {slider('x', 'Left ↔ Right', 'Left', 'Right')}
      {slider('y', 'Top ↔ Bottom', 'Top', 'Bottom')}
      {slider('size', 'Size', 'Small', 'Big')}
    </div>
  );
}
