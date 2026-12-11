'use client';

import { useState } from 'react';
import { api } from '../lib/client';
import { setsToEditor, setsFromEditor, checkRateSets } from '../lib/ratesets';
import RateSetEditor from './RateSetEditor';

// Categories tab > Default sets for one category (set name, then sizes with WSP / MRP)
export default function CategorySets({ slug, category, products, onSaved, onClose }) {
  const [sv, setSv] = useState(() => setsToEditor(category.default_sets));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  // Save, then reset the Custom sets of ALL products in this category to these defaults
  async function applyAll() {
    setError('');
    setMsg('');
    const problem = checkRateSets(sv, false, true);
    if (problem) return setError(problem);
    const n = products.filter((p) => p.category_id === category.id).length;
    if (!window.confirm(`Reset the Custom sets of all ${n} product(s) in "${category.name}" to these defaults (set names, sizes and rates)? A size left without WSP keeps the product's own rate.`)) return;
    setBusy(true);
    try {
      await api('/api/business', { action: 'saveCategorySets', slug, id: category.id, sets: setsFromEditor(sv, true), changes: [] });
      const d = await api('/api/business', { action: 'applyDefaults', slug, scope: 'category', id: category.id });
      const saved = (d.categories || []).find((c) => c.id === category.id);
      setSv(setsToEditor(saved ? saved.default_sets : []));
      onSaved(d);
      setMsg(`Saved and applied to ${d.updated || 0} product(s).`);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  async function save() {
    setError('');
    setMsg('');
    const problem = checkRateSets(sv, false, true);
    if (problem) return setError(problem);
    const list = setsFromEditor(sv, true);
    setBusy(true);
    try {
      const d = await api('/api/business', {
        action: 'saveCategorySets', slug, id: category.id, sets: list, changes: [],
      });
      const saved = (d.categories || []).find((c) => c.id === category.id);
      setSv(setsToEditor(saved ? saved.default_sets : []));
      onSaved(d);
      setMsg('Saved. Use "Apply to all products in this category" to update existing products.');
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  return (
    <div className="cat-sets">
      <div style={{ fontWeight: 800, fontSize: 14 }}>Default sets for “{category.name}”</div>
      <p className="muted" style={{ margin: '2px 0 6px', fontSize: 13 }}>
        New products in this category start with these. If empty, the album sets from the Sizes tab are used.
      </p>
      {error && <div className="error">{error}</div>}
      {msg && <div className="ok" style={{ wordBreak: 'normal' }}>{msg}</div>}
      <RateSetEditor value={sv} onChange={(v) => { setMsg(''); setSv(v); }} defaults />
      <div className="row">
        <button type="button" className="btn" style={{ flex: 1 }} onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn blue" style={{ flex: 1 }} onClick={onClose} disabled={busy}>Close</button>
      </div>
      <button type="button" className="btn mint full" onClick={applyAll} disabled={busy} style={{ marginTop: 8 }}>Apply to all products in this category</button>
    </div>
  );
}
