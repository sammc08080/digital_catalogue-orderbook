'use client';

import { useState } from 'react';
import { api } from '../lib/client';
import { CUSTOM, mrpFromRule } from '../lib/sizes';
import { setsToEditor, setsFromEditor, checkRateSets } from '../lib/ratesets';
import RateSetEditor from './RateSetEditor';

// Catalogue settings > Sizes: this brand's default Custom sets (sizes and rates inside each set)
const str = (v) => (v == null ? '' : String(v));

export default function SizeLists({ slug, customSets, mrpRule, products, onSaved }) {
  const [sets, setSets] = useState(() => setsToEditor(customSets));
  const [mrp, setMrp] = useState(() => ({
    pct: str(mrpRule && mrpRule.pct), round: str(mrpRule && mrpRule.round),
    mode: (mrpRule && mrpRule.mode) || 'mult', priority: (mrpRule && mrpRule.priority) || 'typed',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function saveDefaults() {
    const custom = setsFromEditor(sets, true);
    const d = await api('/api/business', {
      action: 'saveSizes', slug,
      groups: [{ name: CUSTOM, sizes: custom.map((x) => x.size), sets: custom, mrp }],
      changes: [],
    });
    const cg = d.size_groups.find((g) => g.name === CUSTOM);
    setSets(setsToEditor(cg ? (cg.sets || []) : []));
    return d;
  }

  // Save, then reset the Custom sets of ALL products (old and new) to the defaults
  async function applyAll() {
    setError('');
    const problem = checkRateSets(sets, false, true);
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
    const problem = checkRateSets(sets, false, true);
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

      <RateSetEditor value={sets} onChange={(v) => { setSaved(false); setSets(v); }} defaults />

      <div className="mrp-settings">
        <h3 style={{ marginTop: 0 }}>MRP (whole catalogue)</h3>
        <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
          MRP = WSP + %. Leave the % empty to use only the MRPs typed on each product.
        </p>
        <label className="base-row">MRP % on WSP
          <input type="number" inputMode="decimal" min="0" step="0.01" value={mrp.pct} placeholder="off"
            onChange={(e) => { setSaved(false); setMrp({ ...mrp, pct: e.target.value }); }} />
        </label>
        <label className="base-row">Round MRP to ₹
          <input type="number" inputMode="decimal" min="0" step="1" value={mrp.round} placeholder="exact"
            onChange={(e) => { setSaved(false); setMrp({ ...mrp, round: e.target.value }); }} />
        </label>
        <div className="muted" style={{ fontSize: 13, margin: '4px 0' }}>Rounding works as</div>
        <label className="check"><input type="radio" name="mrpmode" checked={mrp.mode === 'mult'} onChange={() => setMrp({ ...mrp, mode: 'mult' })} /> Next multiple (10 → 1,136 becomes 1,140)</label>
        <label className="check"><input type="radio" name="mrpmode" checked={mrp.mode === 'end'} onChange={() => setMrp({ ...mrp, mode: 'end' })} /> Ending digit (9 → 1,136 becomes 1,139)</label>
        <div className="muted" style={{ fontSize: 13, margin: '8px 0 4px' }}>If a size has a typed MRP</div>
        <label className="check"><input type="radio" name="mrpprio" checked={mrp.priority === 'typed'} onChange={() => setMrp({ ...mrp, priority: 'typed' })} /> Typed MRP wins</label>
        <label className="check"><input type="radio" name="mrpprio" checked={mrp.priority === 'pct'} onChange={() => setMrp({ ...mrp, priority: 'pct' })} /> MRP % always wins</label>
        {mrp.pct !== '' && (
          <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>
            Example: WSP ₹598 → MRP ₹{(mrpFromRule(598, null, { ...mrp, pct: Number(mrp.pct) }) || 0).toLocaleString('en-IN')}
          </p>
        )}
      </div>

      <button className="btn full" disabled={busy} style={{ marginBottom: 10 }}>{busy ? 'Saving…' : 'Save sizes and MRP'}</button>
      <button type="button" className="btn full mint" disabled={busy} onClick={applyAll}>Apply to all products</button>
    </form>
  );
}
