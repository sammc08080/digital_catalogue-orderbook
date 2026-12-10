'use client';

import { useState } from 'react';
import { api } from '../lib/client';
import { CUSTOM } from '../lib/sizes';
import { setsToEditor, setsFromEditor, checkRateSets } from '../lib/ratesets';
import RateSetEditor from './RateSetEditor';

// Catalogue settings > Sizes: this brand's default Custom sets (sizes and rates inside each set)
export default function SizeLists({ slug, customSets, products, onSaved }) {
  const [sets, setSets] = useState(() => setsToEditor(customSets));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function saveDefaults() {
    const custom = setsFromEditor(sets);
    const d = await api('/api/business', {
      action: 'saveSizes', slug,
      groups: [{ name: CUSTOM, sizes: custom.map((x) => x.size), sets: custom }],
      changes: [],
    });
    const cg = d.size_groups.find((g) => g.name === CUSTOM);
    setSets(setsToEditor(cg ? (cg.sets || []) : []));
    return d;
  }

  // Save, then reset the Custom sets of ALL products (old and new) to the defaults
  async function applyAll() {
    setError('');
    const problem = checkRateSets(sets, false);
    if (problem) return setError(problem);
    const n = (products || []).length;
    if (!window.confirm(`Reset the Custom sets of all ${n} product(s) to these defaults (set names, sizes and rates)? Products in a category with its own Default sets get that category's sets. A size left without WSP keeps the product's own rate.`)) return;
    setBusy(true);
    try {
      const d1 = await saveDefaults();
      const d2 = await api('/api/business', { action: 'applyDefaults', slug, scope: 'album' });
      onSaved(d1.size_groups, d2.products);
      setSaved(`Saved and applied to ${d2.updated || 0} product(s).`);
    } catch (e2) {
      setError(e2.message);
    }
    setBusy(false);
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    const problem = checkRateSets(sets, false);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const d = await saveDefaults();
      onSaved(d.size_groups, d.products);
      setSaved('Sizes saved.');
    } catch (e2) {
      setError(e2.message);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={save}>
      <h3>Sizes</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Default Custom sets for this catalogue. Every new product starts with these, and you can still change them per product.
        Name each set by its sizes (e.g. S-M-L), then add a rate for each size. WSP can be left empty here and filled per product.
      </p>
      {error && <div className="error">{error}</div>}
      {saved && <div className="ok" style={{ wordBreak: 'normal' }}>{saved}</div>}

      <RateSetEditor value={sets} onChange={(v) => { setSaved(false); setSets(v); }} wspOptional />

      <button className="btn full" disabled={busy} style={{ marginBottom: 10 }}>{busy ? 'Saving…' : 'Save sizes'}</button>
      <button type="button" className="btn full mint" disabled={busy} onClick={applyAll}>Apply to all products</button>
    </form>
  );
}
