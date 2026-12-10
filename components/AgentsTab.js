'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/client';

// Catalogue settings > Agents: each agent gets a 4-digit PIN that opens the customer catalogue
export default function AgentsTab({ slug }) {
  const [agents, setAgents] = useState(null);
  const [form, setForm] = useState({ name: '', area: '', contact_number: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState('');

  async function call(body) {
    setError('');
    setBusy(true);
    try {
      const d = await api('/api/business', { slug, ...body });
      setAgents(d.agents);
      setBusy(false);
      return d;
    } catch (e) {
      setError(e.message);
      setBusy(false);
      return null;
    }
  }
  useEffect(() => { call({ action: 'listAgents' }); }, [slug]);

  async function add(e) {
    e.preventDefault();
    setAdded('');
    if (!form.name.trim()) return setError('Enter the agent name');
    if (!form.contact_number.trim()) return setError('Enter the contact number');
    const d = await call({ action: 'addAgent', ...form });
    if (d) {
      const a = d.agents[d.agents.length - 1];
      setAdded(a ? `${a.name} added. PIN: ${a.pin}` : 'Agent added');
      setForm({ name: '', area: '', contact_number: '' });
    }
  }

  function newPin(a) {
    if (!window.confirm(`Make a new PIN for ${a.name}? The old PIN ${a.pin} will stop working, also on phones where it was remembered.`)) return;
    setAdded('');
    call({ action: 'newAgentPin', id: a.id });
  }

  function remove(a) {
    if (!window.confirm(`Remove ${a.name}? Their PIN ${a.pin} will stop working. Orders they already booked stay saved.`)) return;
    setAdded('');
    call({ action: 'removeAgent', id: a.id });
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <form className="card" onSubmit={add}>
        <h3 style={{ marginTop: 0 }}>Add agent</h3>
        <p className="muted" style={{ marginTop: 0 }}>A 4-digit PIN is made automatically. The customer catalogue opens only with an agent PIN, and every order shows who booked it.</p>
        {error && <div className="error">{error}</div>}
        {added && <div className="ok">{added}</div>}
        <label className="field">Agent name <span className="req">*</span>
          <input type="text" value={form.name} onChange={set('name')} maxLength={80} />
        </label>
        <label className="field">Area
          <input type="text" value={form.area} onChange={set('area')} maxLength={80} />
        </label>
        <label className="field">Contact number <span className="req">*</span>
          <input type="tel" value={form.contact_number} onChange={set('contact_number')} maxLength={20} />
        </label>
        <button className="btn full" disabled={busy}>{busy ? 'Saving…' : 'Add agent'}</button>
      </form>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Agents ({agents ? agents.length : '…'})</h3>
        {agents && agents.length === 0 && <p className="muted center">No agents yet. Until you add one, nobody can open the customer catalogue except you (admin login).</p>}
        {(agents || []).map((a) => (
          <div className="agent-row" key={a.id}>
            <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{a.name}</div>
                <div className="muted">{[a.area, a.contact_number].filter(Boolean).join(' · ')}</div>
              </div>
              <span className="agent-pin" aria-label="PIN">{a.pin}</span>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="btn small blue" onClick={() => newPin(a)} disabled={busy}>New PIN</button>
              <button type="button" className="btn small blush" onClick={() => remove(a)} disabled={busy}>Remove</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
