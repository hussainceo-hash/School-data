import { useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, Menu, Page, Sheet, fa, fdatetime, pct, useUI } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';
import { reportRecords } from './weekly.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function parseBulk(text) {
  const rows = [];
  const bad = [];
  for (const line of text.split(/\n/)) {
    const s = line.trim();
    if (!s) continue;
    const m = s.match(/^(.*?)[\s,،;\t]+([^\s,،;\t]+@[^\s,،;\t]+)$/) || s.match(/^([^\s,،;\t]+@[^\s,،;\t]+)[\s,،;\t]+(.*)$/);
    if (!m) { bad.push(s); continue; }
    const [name, email] = EMAIL.test(m[2]) ? [m[1], m[2]] : [m[2], m[1]];
    if (!EMAIL.test(email) || !name.trim()) { bad.push(s); continue; }
    rows.push({ full_name: name.trim().slice(0, 120), email: email.trim().toLowerCase() });
  }
  return { rows, bad };
}

export default function Teachers({ c }) {
  const { notify, confirm } = useUI();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [bulk, setBulk] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [regSend, setRegSend] = useState(null); // new teachers: ask them to register their classes

  const rec = useMemo(() => reportRecords(c.w), [c.w]);
  const list = c.teachers.filter((t) => (showInactive || t.active) && (!q.trim() || t.full_name.includes(q.trim()) || t.email.includes(q.trim().toLowerCase())));
  const closeAdd = () => { setAdding(false); setBulk(null); setErr(null); };

  async function add(e) {
    e.preventDefault();
    setErr(null);
    const em = email.trim().toLowerCase();
    if (!name.trim()) return setErr('نام را بنویسید.');
    if (!EMAIL.test(em)) return setErr('ایمیل درست نیست.');
    setBusy(true);
    const { data, error } = await sb.from('q_teachers').insert({ full_name: name.trim(), email: em }).select('id');
    setBusy(false);
    if (error) return setErr(/duplicate|unique/i.test(error.message) ? 'این ایمیل قبلاً ثبت شده است.' : error.message);
    setName(''); setEmail('');
    closeAdd();
    notify('استاد اضافه شد');
    c.reload();
    if (data?.length) setRegSend(data.map((x) => x.id));
  }

  async function addBulk() {
    const { rows, bad } = parseBulk(bulk);
    if (!rows.length) return setErr('هیچ سطر درستی پیدا نشد. هر سطر: نام، ایمیل');
    const known = new Set(c.teachers.map((t) => t.email.toLowerCase()));
    const fresh = rows.filter((x, i) => !known.has(x.email) && rows.findIndex((y) => y.email === x.email) === i);
    setBusy(true);
    const { data, error } = fresh.length ? await sb.from('q_teachers').insert(fresh).select('id') : { data: [], error: null };
    setBusy(false);
    if (error) return setErr(error.message);
    if (data?.length) setRegSend(data.map((x) => x.id));
    closeAdd();
    notify(`${fa(fresh.length)} استاد اضافه شد` + (rows.length - fresh.length ? ` · ${fa(rows.length - fresh.length)} تکراری` : '') + (bad.length ? ` · ${fa(bad.length)} سطر نادرست` : ''));
    c.reload();
  }

  async function setActive(t, active) {
    if (!active) {
      const ok = await confirm({ title: 'غیرفعال کردن استاد', body: `«${t.full_name}» دیگر ایمیل نمی‌گیرد و لینک‌هایش کار نمی‌کند. گزارش‌ها و پاسخ‌های قبلی‌اش می‌ماند.`, ok: 'غیرفعال شود', danger: true });
      if (!ok) return;
    }
    const { error } = await sb.from('q_teachers').update({ active }).eq('id', t.id);
    if (error) return notify('خطا: ' + error.message);
    c.reload();
  }

  async function remove(t) {
    const n = c.w ? c.w.classes.filter((x) => x.teacher_id === t.id).length : 0;
    const ok = await confirm({ title: 'حذف کامل استاد', body: `«${t.full_name}» با همهٔ گزارش‌های هفته‌وار، لینک‌ها و پاسخ‌های پرسش‌نامه‌اش برای همیشه حذف شود؟ اگر فقط دیگر درس نمی‌دهد، به‌جای حذف «غیرفعال» کنید تا تاریخچه بماند.${n ? ` ${fa(n)} صنفِ او حذف نمی‌شود و «بدون استاد» می‌ماند؛ در بخش «صنف‌ها» می‌توانید آن را به استاد دیگری بدهید یا حذف کنید.` : ''}`, ok: 'حذف شود', danger: true });
    if (!ok) return;
    const { error } = await sb.from('q_teachers').delete().eq('id', t.id);
    if (error) return notify('خطا: ' + error.message);
    notify('استاد حذف شد');
    c.reload();
    c.reloadW?.();
  }

  // class registration (05-register.sql): status per teacher, shown in the table
  const classCount = (t) => c.w.classes.filter((x) => x.teacher_id === t.id && x.active && !x.pending).length;
  const regState = (t) => {
    const l = c.w?.regLinks?.find((x) => x.teacher_id === t.id && x.sent_at); // newest first
    if (!l) return { k: 'none', txt: 'لینک ثبت نرفته' };
    if (l.used_at) return { k: 'used', txt: 'صنف ثبت کرد — منتظر تأیید', at: l.used_at };
    if (l.revoked_at || new Date(l.expires_at) < new Date()) return { k: 'expired', txt: 'لینک ثبت تاریخ‌گذشته' };
    if (l.opened_at) return { k: 'opened', txt: 'لینک ثبت را باز کرد', at: l.opened_at };
    return { k: 'sent', txt: 'لینک ثبت فرستاده شد', at: l.sent_at };
  };
  const regTodo = c.w?.regReady ? c.teachers.filter((t) => t.active && !classCount(t) && ['none', 'expired'].includes(regState(t).k)) : [];

  const activeN = c.teachers.filter((t) => t.active).length;
  return (
    <Page title="استادان" lead={`${fa(activeN)} استاد فعال`} actions={<button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />استاد جدید</button>}>
      {regTodo.length > 0 && (
        <div className="card attn sendrow">
          <span><b>{fa(regTodo.length)} استاد</b> صنف ندارند و هنوز لینک ثبت صنف نگرفته‌اند: {regTodo.map((t) => t.full_name).join('، ')}</span>
          <button className="btn primary sm" onClick={() => setRegSend(regTodo.map((t) => t.id))}><Icon name="mail" />ارسال لینک ثبت صنف</button>
        </div>
      )}

      {c.teachers.length === 0 ? (
        <div className="emptybox"><strong>هنوز استادی اضافه نکرده‌اید</strong>با «استاد جدید» نام و ایمیل استادان را وارد کنید.</div>
      ) : (
        <>
          <div className="tools">
            <input className="input" placeholder="جستجوی نام یا ایمیل" aria-label="جستجوی نام یا ایمیل" value={q} onChange={(e) => setQ(e.target.value)} />
            {activeN < c.teachers.length && <label className="check small"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />غیرفعال‌ها هم</label>}
            <span className="muted small end">{fa(list.length)} نفر</span>
          </div>
          {list.length === 0 ? <div className="emptybox">استادی با این جستجو پیدا نشد.</div> : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>نام</th><th>صنف‌ها</th><th className="mh">گزارش‌های سر وقت</th><th style={{ width: 50 }} aria-label="کارها" /></tr></thead>
                <tbody>
                  {list.map((t) => {
                    const n = classCount(t);
                    const st = !n && t.active && c.w.regReady ? regState(t) : null;
                    const p = rec.get(t.id);
                    const due = p ? p.on + p.late + p.missing : 0;
                    return (
                      <tr key={t.id} style={t.active ? undefined : { opacity: 0.55 }}>
                        <td><span className="nameline">{t.full_name}</span>{!t.active && <span className="muted small"> (غیرفعال)</span>}<div className="muted small ltr" style={{ textAlign: 'right' }}>{t.email}</div></td>
                        <td>{n ? `${fa(n)} صنف` : st ? <span className={'pill rg-' + st.k} title={st.at ? fdatetime(st.at) : ''}>{st.txt}</span> : <span className="muted">—</span>}</td>
                        <td className="mh">{due ? <>{fa(p.on)} <span className="muted small">از {fa(due)} ({fa(pct(p.on, due))}٪)</span></> : <span className="muted">—</span>}</td>
                        <td><Menu label={'کارهای ' + t.full_name} items={[
                          { label: 'ویرایش', icon: 'edit', onClick: () => setEditing(t) },
                          t.active && c.w.regReady && { label: st && st.k !== 'none' ? 'ارسال دوبارهٔ لینک ثبت صنف' : 'ارسال لینک ثبت صنف', icon: 'mail', onClick: () => setRegSend([t.id]) },
                          t.active ? { label: 'غیرفعال کردن', icon: 'ban', onClick: () => setActive(t, false) } : { label: 'فعال کردن', icon: 'check', onClick: () => setActive(t, true) },
                          { label: 'حذف کامل', icon: 'trash', danger: true, onClick: () => remove(t) },
                        ]} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {adding && (
        <Sheet onClose={closeAdd} label="استاد جدید">
          <form onSubmit={(e) => { if (bulk == null) return add(e); e.preventDefault(); addBulk(); }} style={{ display: 'contents' }}>
            <div className="row sp"><h2>استاد جدید</h2>
              <button type="button" className="btn ghost sm" onClick={() => { setBulk(bulk == null ? '' : null); setErr(null); }}>{bulk == null ? 'چند استاد با هم' : 'یکی‌یکی'}</button></div>
            <div className="form">
              {bulk == null ? (
                <>
                  <label className="wide">نام و تخلص<input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
                  <label className="wide">ایمیل<input className="ltr" type="email" placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
                </>
              ) : (
                <label className="wide">هر سطر یک استاد: نام، ایمیل<textarea autoFocus rows={6} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'احمد کریمی، ahmad@example.com'} /></label>
              )}
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <div className="actions"><button type="button" className="btn ghost" onClick={closeAdd}>انصراف</button><button className="btn primary" disabled={busy}>{busy ? '…' : 'افزودن'}</button></div>
          </form>
        </Sheet>
      )}
      {editing && <EditTeacher t={editing} c={c} onClose={() => setEditing(null)} />}
      {regSend && (
        <SendSheet c={c} preview={{ action: 'preview_reg', teacher_ids: regSend }} send={{ action: 'send_reg', teacher_ids: regSend }}
          note="استاد تازه: با این ایمیل، خودش صنف‌هایش را ثبت می‌کند (نام صنف، روزها، حضوری یا آنلاین، نام شاگردان). بعد شما در «صنف‌ها» تأیید می‌کنید. اگر نمی‌خواهید حالا بفرستید، این پنجره را ببندید."
          onSent={c.reloadW} onClose={() => setRegSend(null)} />
      )}
    </Page>
  );
}

function EditTeacher({ t, c, onClose }) {
  const { notify } = useUI();
  const [name, setName] = useState(t.full_name);
  const [email, setEmail] = useState(t.email);
  const [err, setErr] = useState(null);
  async function save(e) {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!name.trim()) return setErr('نام را بنویسید.');
    if (!EMAIL.test(em)) return setErr('ایمیل درست نیست.');
    const { error } = await sb.from('q_teachers').update({ full_name: name.trim(), email: em }).eq('id', t.id);
    if (error) return setErr(/duplicate|unique/i.test(error.message) ? 'این ایمیل قبلاً ثبت شده است.' : error.message);
    notify('ذخیره شد');
    c.reload();
    onClose();
  }
  return (
    <Sheet onClose={onClose} label="ویرایش استاد">
      <form onSubmit={save} style={{ display: 'contents' }}>
        <h2>ویرایش استاد</h2>
        <div className="form">
          <label className="wide">نام<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
          <label className="wide">ایمیل<input className="ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        </div>
        {email.trim().toLowerCase() !== t.email && <div className="banner">اگر ایمیل را عوض کردید، لینک را دوباره بفرستید تا به آدرس تازه برسد.</div>}
        {err && <p className="err">{err}</p>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>انصراف</button><button className="btn primary">ذخیره</button></div>
      </form>
    </Sheet>
  );
}
