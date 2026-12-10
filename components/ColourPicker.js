'use client';

import { useState } from 'react';
import { hslToHex, hexToHsl } from '../lib/cmyk';

// Common garment colours for one-tap picking
const PALETTE = [
  '#000000', '#ffffff', '#f5f0e6', '#d9c7a7', '#8b6b4a', '#5b3a29', '#808080', '#c0c0c0',
  '#1f2a44', '#0a3d91', '#2f6fd6', '#7fb3e6', '#008080', '#2e7d32', '#6b8e23', '#a5d6a7',
  '#ffeb3b', '#f2c94c', '#ff9800', '#e65100', '#d32f2f', '#7a1f2b', '#e91e63', '#f8bbd0',
  '#9c27b0', '#5e35b1', '#b39ddb', '#4e342e', '#ffcdd2', '#fff59d', '#b2ebf2', '#cfd8dc',
];

// two colours are 'the same' if they differ only by CMYK rounding
function near(a, b) {
  const p = (x) => [1, 3, 5].map((i) => parseInt(String(x).slice(i, i + 2), 16));
  const A = p(a); const B = p(b);
  return A.every((v, i) => Math.abs(v - B[i]) <= 8);
}

// The app's own colour picker (works on every phone): palette + Shade / Strength / Light sliders
export default function ColourPicker({ hex, onPick }) {
  const [open, setOpen] = useState(false);
  // the sliders keep their own position, so Shade does not jump back when the colour is white, black or grey
  const [hsl, setHsl] = useState(() => hexToHsl(hex));
  const [lastHex, setLastHex] = useState(hex);

  // colour changed from outside (CMYK boxes): move the sliders to match, keeping the shade for greys
  if (hex !== lastHex) {
    const n = hexToHsl(hex);
    setLastHex(hex);
    if (!near(hslToHex(hsl.h, hsl.s, hsl.l), hex)) setHsl(n.s === 0 ? { ...n, h: hsl.h } : n);
  }

  function openPanel() {
    if (!open) {
      const n = hexToHsl(hex);
      // white, black or grey: start the sliders at a clear colour so Shade and Strength work straight away
      setHsl(n.s < 5 || n.l > 95 || n.l < 5 ? { h: n.s === 0 ? hsl.h : n.h, s: 80, l: 50 } : n);
    }
    setOpen(!open);
  }

  function push(next) {
    setHsl(next);
    const h = hslToHex(next.h, next.s, next.l);
    setLastHex(h);
    onPick(h);
  }
  const set = (k, v) => push({ ...hsl, [k]: v });

  function pickCell(c) {
    const n = hexToHsl(c);
    setHsl(n.s === 0 ? { ...n, h: hsl.h } : n);
    setLastHex(c);
    onPick(c);
  }

  return (
    <span className="cp-wrap">
      <button type="button" className="cp-btn" onClick={openPanel} aria-expanded={open}>
        <span className="cp-dot" style={{ background: hex }} />Pick
      </button>
      {open && (
        <div className="cp-panel">
          <div className="cp-grid">
            {PALETTE.map((c) => (
              <button type="button" key={c} className={'cp-cell' + (c === hex ? ' on' : '')} style={{ background: c }}
                onClick={() => pickCell(c)} aria-label={c} />
            ))}
          </div>
          <label className="cp-slider">Shade
            <input type="range" min="0" max="360" value={hsl.h} onChange={(e) => set('h', Number(e.target.value))}
              style={{ background: 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }} />
          </label>
          <label className="cp-slider">Strength
            <input type="range" min="0" max="100" value={hsl.s} onChange={(e) => set('s', Number(e.target.value))}
              style={{ background: `linear-gradient(to right,${hslToHex(hsl.h, 0, hsl.l)},${hslToHex(hsl.h, 100, hsl.l)})` }} />
          </label>
          <label className="cp-slider">Light
            <input type="range" min="0" max="100" value={hsl.l} onChange={(e) => set('l', Number(e.target.value))}
              style={{ background: `linear-gradient(to right,#000,${hslToHex(hsl.h, hsl.s, 50)},#fff)` }} />
          </label>
          <div className="row between" style={{ marginTop: 6 }}>
            <span className="cp-big" style={{ background: hex }} />
            <button type="button" className="btn small blue" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </span>
  );
}
