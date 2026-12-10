'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OverlayLogo } from './OverlayEditor';

// The sharp photos of a product for the Preview button: main photo first, then colour photos
export function previewPhotos(p) {
  // colour photos (new style): each colour's sharp copy; otherwise the old main photo's sharp copy
  const list = [];
  (p.colours || []).forEach((c, i) => {
    if (c && c.type === 'photo' && c.big) list.push({ src: c.big, label: c.name || '', colour: i });
  });
  if (!list.length && p.photo_big_url) list.push({ src: p.photo_big_url, label: '' });
  return list;
}

const MAX = 5;

// Full-screen photo: pinch or double-tap to zoom, drag to move, swipe to the next photo
export default function PhotoPreview({ title, photos, start = 0, overlay, showLogo, onClose }) {
  const [i, setI] = useState(Math.min(start, photos.length - 1));
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const [loaded, setLoaded] = useState(false);
  const pts = useRef(new Map());
  const g = useRef(null); // gesture in progress
  const lastTap = useRef(0);
  const box = useRef(null);

  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => { document.body.style.overflow = old; window.removeEventListener('keydown', key); };
  });

  function go(d) {
    const n = i + d;
    if (n < 0 || n >= photos.length) return;
    setI(n);
    setZ({ s: 1, x: 0, y: 0 });
    setLoaded(false);
  }

  // keep the zoomed photo from being dragged completely off the screen
  function limit(n) {
    const el = box.current;
    if (!el || n.s <= 1) return { s: Math.max(1, n.s), x: 0, y: 0 };
    const mx = (el.offsetWidth * (n.s - 1)) / 2;
    const my = (el.offsetHeight * (n.s - 1)) / 2;
    return { s: n.s, x: Math.max(-mx, Math.min(mx, n.x)), y: Math.max(-my, Math.min(my, n.y)) };
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function down(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const list = [...pts.current.values()];
    if (list.length === 2) {
      g.current = { type: 'pinch', d: dist(list[0], list[1]), start: z };
    } else if (list.length === 1) {
      g.current = { type: 'drag', x: e.clientX, y: e.clientY, start: z, t: Date.now() };
    }
  }

  function move(e) {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const list = [...pts.current.values()];
    const cur = g.current;
    if (!cur) return;
    if (cur.type === 'pinch' && list.length >= 2) {
      const s = Math.min(MAX, Math.max(1, (cur.start.s * dist(list[0], list[1])) / cur.d));
      setZ(limit({ s, x: cur.start.x * (s / cur.start.s), y: cur.start.y * (s / cur.start.s) }));
    } else if (cur.type === 'drag' && cur.start.s > 1) {
      setZ(limit({ s: cur.start.s, x: cur.start.x + e.clientX - cur.x, y: cur.start.y + e.clientY - cur.y }));
    }
  }

  function up(e) {
    const cur = g.current;
    pts.current.delete(e.pointerId);
    if (pts.current.size > 0) {
      // one finger still down after a pinch: carry on dragging from here
      const [p] = [...pts.current.values()];
      g.current = { type: 'drag', x: p.x, y: p.y, start: z, t: Date.now() };
      return;
    }
    g.current = null;
    if (!cur || cur.type !== 'drag') return;
    const dx = e.clientX - cur.x;
    const dy = e.clientY - cur.y;
    // swipe to the next / previous photo (only when not zoomed)
    if (cur.start.s === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) return go(dx < 0 ? 1 : -1);
    // double tap: zoom in where tapped, or back out
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const now = Date.now();
      if (now - lastTap.current < 320) {
        lastTap.current = 0;
        if (z.s > 1) return setZ({ s: 1, x: 0, y: 0 });
        const r = box.current.getBoundingClientRect();
        const s = 2.5;
        return setZ(limit({ s, x: (r.left + r.width / 2 - e.clientX) * (s - 1), y: (r.top + r.height / 2 - e.clientY) * (s - 1) }));
      }
      lastTap.current = now;
    }
  }

  function wheel(e) {
    const s = Math.min(MAX, Math.max(1, z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setZ(limit({ s, x: z.x * (s / z.s), y: z.y * (s / z.s) }));
  }

  const ph = photos[i];
  return createPortal(
    <div className="pv-full" role="dialog" aria-label={`Preview ${title}`}>
      <div className="pv-top">
        <span className="pv-title">{title}{ph.label ? ` · ${ph.label}` : ''}</span>
        <button type="button" className="pv-close" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="pv-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
        {!loaded && <div className="pv-loading">Loading sharp photo…</div>}
        <div className="pv-imgbox" ref={box}
          style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})`, transition: g.current ? 'none' : 'transform .15s' }}>
          <img src={ph.src} alt={title} draggable={false} onLoad={() => setLoaded(true)} />
          {showLogo && loaded && <OverlayLogo o={overlay} />}
        </div>
      </div>
      <div className="pv-bottom">
        {photos.length > 1 && (
          <>
            <button type="button" className="pv-nav" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous photo">‹</button>
            <span>{i + 1} / {photos.length}</span>
            <button type="button" className="pv-nav" onClick={() => go(1)} disabled={i === photos.length - 1} aria-label="Next photo">›</button>
          </>
        )}
        <span className="pv-hint">Pinch or double-tap to zoom{photos.length > 1 ? ' · swipe for next' : ''}</span>
      </div>
    </div>,
    document.body,
  );
}
