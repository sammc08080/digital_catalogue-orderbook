'use client';

import { useState } from 'react';
import { api } from '../lib/client';
import OverlayEditor, { OVERLAY_DEFAULT } from './OverlayEditor';

// Catalogue settings > Logo tab: the logo shown on product images in the customer catalogue
export default function LogoTab({ slug, overlay, sampleImage, onSaved }) {
  const [o, setO] = useState({ ...OVERLAY_DEFAULT, ...(overlay || {}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function save(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const d = await api('/api/business', { action: 'saveOverlay', slug, overlay: o });
      setO({ ...OVERLAY_DEFAULT, ...d.overlay });
      onSaved(d.overlay);
      setSaved(true);
    } catch (e2) {
      setError(e2.message);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={save}>
      {error && <div className="error">{error}</div>}
      {saved && <div className="ok">Saved. <a href={`/b/${slug}`} target="_blank" rel="noreferrer">Open catalogue ↗</a></div>}
      <OverlayEditor value={o} onChange={(v) => { setSaved(false); setO(v); }} sampleImage={sampleImage} setError={setError} />
      <button className="btn full" disabled={busy} style={{ marginTop: 12 }}>{busy ? 'Saving…' : 'Save logo'}</button>
    </form>
  );
}
