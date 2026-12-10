'use client';

import { emptyRate, emptySet, setValue } from '../lib/ratesets';
import { rupees } from '../lib/client';

// Custom sets: set name (e.g. S-M-L), then a WSP (and optional MRP) for each size in the set
export default function RateSetEditor({ value, onChange, showWsp = true, showMrp = true, wspOptional = false }) {
  const sets = value;
  const stop = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } };
  const setSet = (i, next) => onChange(sets.map((s, j) => (j === i ? next : s)));
  const setRate = (i, k, key, v) => setSet(i, { ...sets[i], rates: sets[i].rates.map((r, m) => (m === k ? { ...r, [key]: v } : r)) });

  return (
    <div>
      {sets.map((s, i) => {
        const filled = s.rates.filter((r) => String(r.size).trim());
        const value = setValue(filled);
        return (
          <div className="rate-set" key={i}>
            <div className="rate-set-head">
              <span className="slab-name">Set {i + 1}</span>
              <input type="text" value={s.name} maxLength={30} placeholder="Sizes in set, e.g. S-M-L" data-noenter="1" onKeyDown={stop}
                onChange={(e) => setSet(i, { ...s, name: e.target.value })} aria-label={`Set ${i + 1} name`} />
              <button type="button" className="slab-x" onClick={() => onChange(sets.filter((_, j) => j !== i))} aria-label={`Remove set ${i + 1}`}>×</button>
            </div>
            <div className={'rate-row rate-labels' + (showMrp ? '' : ' no-mrp')}>
              <span>Size</span>
              {showWsp && <span>WSP ₹{wspOptional ? ' (optional)' : ''}</span>}
              {showMrp && <span>MRP ₹ (optional)</span>}
              <span />
            </div>
            {s.rates.map((r, k) => (
              <div className={'rate-row' + (showMrp ? '' : ' no-mrp')} key={k}>
                <input type="text" value={r.size} maxLength={20} placeholder="S" data-noenter="1" onKeyDown={stop}
                  onChange={(e) => setRate(i, k, 'size', e.target.value)} aria-label="Size" />
                {showWsp && (
                  <input type="number" inputMode="decimal" min="0" step="0.01" value={r.wsp} placeholder="WSP" data-noenter="1" onKeyDown={stop}
                    onChange={(e) => setRate(i, k, 'wsp', e.target.value)} aria-label={`WSP for ${r.size || 'size'}`} />
                )}
                {showMrp && (
                  <input type="number" inputMode="decimal" min="0" step="0.01" value={r.mrp} placeholder="MRP" data-noenter="1" onKeyDown={stop}
                    onChange={(e) => setRate(i, k, 'mrp', e.target.value)} aria-label={`MRP for ${r.size || 'size'}`} />
                )}
                <button type="button" className="slab-x small" aria-label="Remove rate"
                  onClick={() => setSet(i, { ...s, rates: s.rates.filter((_, m) => m !== k) })}>×</button>
              </div>
            ))}
            <button type="button" className="btn small mint" onClick={() => setSet(i, { ...s, rates: [...s.rates, emptyRate()] })}>+ Add more rates</button>
            {filled.length > 0 && (
              <div className="muted rate-sum">1 set = {filled.length} pcs{value != null && showWsp ? ` · set value ${rupees(value)} (on WSP)` : ''}</div>
            )}
          </div>
        );
      })}
      <button type="button" className="btn full mint" onClick={() => onChange([...sets, emptySet()])} style={{ marginBottom: 12 }}>+ Add another set</button>
    </div>
  );
}
