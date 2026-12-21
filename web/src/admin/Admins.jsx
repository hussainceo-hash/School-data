import { useEffect, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, Loading, Page, initial, useUI } from '../ui.jsx';
import { callAdmin } from './SendSheet.jsx';

export default function Admins({ c }) {
  const { notify, confirm } = useUI();
  const [admins, setAdmins] = useState(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = () => sb.from('profiles').select('id,email,full_name,role,status').in('role', ['owner', 'deputy'])
    .then(({ data, error }) => { setAdmins(data || []); if (error) notify('خطا: ' + error.message); });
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
    <Page title="مدیران و صلاحیت‌ها" lead="دو نفر وارد این بخش می‌شوند: مدیر اصلی و یک معاون. هر دو همه‌چیز را می‌بینند؛ تعیین یا حذف معاون فقط با مدیر اصلی است.">
      {!admins ? <Loading /> : (
        <div className="card" style={{ gap: 0 }}>
          {admins.map((a) => (
            <div key={a.id} className="setrow">
              <div className="avatar" aria-hidden="true">{initial(a.full_name || a.email)}</div>
              <div className="tx">
                <b><span className={a.full_name ? undefined : 'ltr'}>{a.full_name || a.email}</span> <span className="pill" style={{ '--pc': a.role === 'owner' ? 'var(--gold)' : 'var(--on)' }}>{a.role === 'owner' ? 'مدیر اصلی' : 'معاون'}</span></b>
                {a.full_name && <span className="ltr" style={{ textAlign: 'right' }}>{a.email}</span>}
              </div>
              {c.isOwner && a.role === 'deputy' && <button className="btn danger sm" onClick={() => remove(a)}><Icon name="trash" />حذف معاون</button>}
            </div>
          ))}
        </div>
      )}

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
    </Page>
  );
}
