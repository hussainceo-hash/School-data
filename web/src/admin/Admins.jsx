import { useEffect, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, initial, useUI } from '../ui.jsx';
import { ChangePassword } from './Auth.jsx';
import { callAdmin } from './SendSheet.jsx';

export default function Admins({ c }) {
  const { notify, confirm } = useUI();
  const [admins, setAdmins] = useState(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = () => sb.from('profiles').select('id,email,full_name,role,status').in('role', ['owner', 'deputy'])
    .then(({ data }) => setAdmins(data || []));
  useEffect(() => { load(); }, []);

  const deputy = admins?.find((a) => a.role === 'deputy');

  async function add(e) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await callAdmin({ action: 'add_deputy', email: email.trim(), full_name: name.trim() });
      notify(r.invited ? 'دعوت‌نامه برای معاون فرستاده شد' : 'معاون تعیین شد');
      setEmail(''); setName('');
      load();
    } catch (ex) {
      setErr(ex.message);
    }
    setBusy(false);
  }

  async function remove(a) {
    const ok = await confirm({ title: 'حذف معاون', body: `«${a.full_name || a.email}» دیگر نمی‌تواند وارد شود و هیچ داده‌ای را نمی‌بیند.`, ok: 'حذف شود', danger: true });
    if (!ok) return;
    try {
      await callAdmin({ action: 'remove_deputy', user_id: a.id });
      notify('معاون حذف شد');
      load();
    } catch (ex) {
      notify('خطا: ' + ex.message);
    }
  }

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">مدیران</div>
          <h1 className="ptitle">چه کسی وارد بخش مدیریت می‌شود</h1>
          <p className="plead">فقط دو نفر: مدیر اصلی و یک معاون. هر دو همه‌چیز را می‌بینند؛ تعیین یا حذف معاون فقط با مدیر اصلی است.</p>
        </div>
      </div>

      <div className="people" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
        {(admins || []).map((a) => (
          <div key={a.id} className="person" style={{ padding: 14, gap: 8, borderRadius: 16 }}>
            <header>
              <div className="avatar" style={{ width: 44, height: 44, fontSize: 22, borderRadius: 13 }}>{initial(a.full_name || a.email)}</div>
              <div className="grow1">
                <h4 style={{ fontSize: 16 }}>{a.full_name || a.email}</h4>
                <div className="m ltr" style={{ fontSize: 13, textAlign: 'right' }}>{a.email}</div>
              </div>
              <span className="pill" style={{ '--pc': a.role === 'owner' ? 'var(--ember)' : 'var(--on)' }}>{a.role === 'owner' ? 'مدیر اصلی' : 'معاون'}</span>
            </header>
            {c.isOwner && a.role === 'deputy' && (
              <button className="btn danger sm" style={{ alignSelf: 'flex-start' }} onClick={() => remove(a)}><Icon name="trash" />حذف معاون</button>
            )}
          </div>
        ))}
      </div>

      {c.isOwner && !deputy && admins && (
        <form className="card" onSubmit={add}>
          <h3>تعیین معاون</h3>
          <p className="muted small" style={{ margin: 0 }}>یک ایمیل دعوت برایش فرستاده می‌شود تا رمز خود را انتخاب کند.</p>
          <div className="row">
            <input className="input grow1" placeholder="نام" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            <input className="input grow1 ltr" type="email" required placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn primary" disabled={busy}><Icon name="plus" />{busy ? '…' : 'دعوت'}</button>
          </div>
          {err && <p className="err">{err}</p>}
        </form>
      )}

      <ChangePassword />
    </section>
  );
}
