'use client';

import { emptyRate, emptySet, setValue, usesPattern, rowWsp } from '../lib/ratesets';
import { rupees } from '../lib/client';

// Custom sets: optional "Use base rate" (Base WSP + ± ₹ per size), then each set:
// set name (e.g. S-M-L) and a WSP / ± ₹ (and optional MRP) for each size in the set.
// value = { useBase, base, sets }. defaults = Sizes tab / category defaults (Base may stay empty there).
export default function RateSetEditor({ value, onChange, showWsp = true, showMrp = true, defaults = false }) {
  const ed = value;
  const sets = ed.sets;
  const pattern = showWsp && usesPattern(ed, defaults);
  const stop = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } };
  const setSets = (next) => onChange({ ...ed, sets: next });
  const setSet = (i, next) => setSets(sets.map((s, j) => (j === i ? next : s)));
  const setRate = (i, k, key, v) => setSet(i, { ...sets[i], rates: sets[i].rates.map((r, m) => (m === k ? { ...r, [key]: v } : r)) });
  const baseSet = String(ed.base).trim() !== '';

  return (
    <div>
      {showWsp && (
        <div className="rate-base">
          <label className="check">
            <input type="checkbox" checked={!!ed.useBase} onChange={(e) => onChange({ ...ed, useBase: e.target.checked })} /> Use base rate
          </label>
          {ed.useBase && (
            <>
              <label className="base-row">Base WSP ₹
                <input type="number" inputMode="decimal" min="0" step="0.01" value={ed.base} data-noenter="1" onKeyDown={stop}
                  onChange={(e) => onChange({ ...ed, base: e.target.value })} placeholder={defaults ? 'optional' : ''} />
              </label>
              <p className="muted" style={{ margin: '0 0 6px', fontSize: 12 }}>
                {defaults
                  ? 'Leave Base empty to type it on each product; the ± ₹ for each size still applies.'
                  : baseSet
                    ? 'Each size: type ± ₹ from the Base (e.g. S -30, M 0, L +30).'
                    : 'Base is optional: leave it empty to type the WSP for each size, or enter a Base to use ± ₹.'}
              </p>
            </>
          )}
        </div>
      )}

      {sets.map((s, i) => {
        const filled = s.rates.filter((r) => String(r.size).trim());
        const v = setValue(ed, filled, defaults);
        return (
          <div className="rate-set" key={i}>
            <div className="rate-set-head">
              <span className="slab-name">Set {i + 1}</span>
              <input type="text" value={s.name} maxLength={60} placeholder="Sizes in set, e.g. S-M-L" data-noenter="1" onKeyDown={stop}
                onChange={(e) => setSet(i, { ...s, name: e.target.value })} aria-label={`Set ${i + 1} name`} />
              <button type="button" className="slab-x" onClick={() => setSets(sets.filter((_, j) => j !== i))} aria-label={`Remove set ${i + 1}`}>×</button>
            </div>
            <div className={'rate-row rate-labels' + (showMrp ? '' : ' no-mrp')}>
              <span>Size</span>
              {showWsp && <span>{pattern ? '± ₹' : `WSP ₹${defaults ? ' (optional)' : ''}`}</span>}
              {showMrp && <span>MRP ₹ (optional)</span>}
              <span />
            </div>
            {s.rates.map((r, k) => {
              const w = pattern ? rowWsp(ed, r, defaults) : null;
              return (
                <div key={k}>
                  <div className={'rate-row' + (showMrp ? '' : ' no-mrp')}>
                    <input type="text" value={r.size} maxLength={20} placeholder="S" data-noenter="1" onKeyDown={stop}
                      onChange={(e) => setRate(i, k, 'size', e.target.value)} aria-label="Size" />
                    {showWsp && (pattern ? (
                      <input type="text" inputMode="decimal" value={r.off} placeholder="0" data-noenter="1" onKeyDown={stop}
                        onChange={(e) => setRate(i, k, 'off', e.target.value.replace(/[^0-9.+-]/g, ''))} aria-label={`± ₹ for ${r.size || 'size'}`} />
                    ) : (
                      <input type="number" inputMode="decimal" min="0" step="0.01" value={r.wsp} placeholder="WSP" data-noenter="1" onKeyDown={stop}
                        onChange={(e) => setRate(i, k, 'wsp', e.target.value)} aria-label={`WSP for ${r.size || 'size'}`} />
                    ))}
                    {showMrp && (
                      <input type="number" inputMode="decimal" min="0" step="0.01" value={r.mrp} placeholder="MRP" data-noenter="1" onKeyDown={stop}
                        onChange={(e) => setRate(i, k, 'mrp', e.target.value)} aria-label={`MRP for ${r.size || 'size'}`} />
                    )}
                    <button type="button" className="slab-x small" aria-label="Remove rate"
                      onClick={() => setSet(i, { ...s, rates: s.rates.filter((_, m) => m !== k) })}>×</button>
                  </div>
                  {pattern && w != null && String(r.size).trim() && <div className="muted calc-wsp">{r.size}: WSP {rupees(w)}</div>}
                </div>
              );
            })}
            <button type="button" className="btn small mint" onClick={() => setSet(i, { ...s, rates: [...s.rates, emptyRate()] })}>+ Add more rates</button>
            {filled.length > 0 && (
              <div className="muted rate-sum">1 set = {filled.length} pcs{v != null && showWsp ? ` · set value ${rupees(v)} (on WSP)` : ''}</div>
            )}
          </div>
        );
      })}
      <button type="button" className="btn full mint" onClick={() => setSets([...sets, emptySet()])} style={{ marginBottom: 12 }}>+ Add another set</button>
    </div>
  );
}
