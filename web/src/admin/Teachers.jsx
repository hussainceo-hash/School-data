import { useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, RoundPill, Sheet, StatusPill, fa, fdatetime, statusOf, useUI } from '../ui.jsx';
import { RoundPicker } from './AdminApp.jsx';
import SendSheet from './SendSheet.jsx';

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
  const [sel, setSel] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [sending, setSending] = useState(null);
  const [regSend, setRegSend] = useState(null); // new teachers: ask them to register their classes

  const r = c.round;
  const canSend = r?.status === 'open';
  const list = useMemo(() => c.teachers.filter((t) => showInactive || t.active), [c.teachers, showInactive]);
  const st = (t) => statusOf(c.invByTeacher.get(t.id));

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
    setBulk(null);
    notify(`${fa(fresh.length)} استاد اضافه شد` + (rows.length - fresh.length ? ` · ${fa(rows.length - fresh.length)} تکراری` : '') + (bad.length ? ` · ${fa(bad.length)} سطر نادرست` : ''));
    c.reload();
  }

  async function setActive(t, active) {
    if (!active) {
      const ok = await confirm({ title: 'غیرفعال کردن استاد', body: `«${t.full_name}» از فهرست کنار می‌رود و لینک‌هایش دیگر کار نمی‌کند. پاسخ‌های قبلی‌اش در گزارش می‌ماند.`, ok: 'غیرفعال شود', danger: true });
      if (!ok) return;
    }
    const { error } = await sb.from('q_teachers').update({ active }).eq('id', t.id);
    if (error) return notify('خطا: ' + error.message);
    c.reload();
  }

  async function remove(t) {
    const n = c.w ? c.w.classes.filter((x) => x.teacher_id === t.id).length : 0;
    const ok = await confirm({ title: 'حذف کامل استاد', body: `«${t.full_name}» و همهٔ لینک‌ها و پاسخ‌های پرسش‌نامه‌اش برای همیشه حذف شود؟${n ? ` ${fa(n)} صنفِ او حذف نمی‌شود و «بدون استاد» می‌ماند؛ در بخش «صنف‌ها» می‌توانید آن را به استاد دیگری بدهید یا حذف کنید.` : ''}`, ok: 'حذف شود', danger: true });
    if (!ok) return;
    const { error } = await sb.from('q_teachers').delete().eq('id', t.id);
    if (error) return notify('خطا: ' + error.message);
    notify('استاد حذف شد');
    c.reload();
    c.reloadW?.();
  }

  async function revoke(t) {
    const inv = c.invByTeacher.get(t.id);
    const ok = await confirm({ title: 'لغو لینک', body: `لینک «${t.full_name}» برای این دور از کار بیفتد؟ پاسخ ثبت‌شده‌اش حذف نمی‌شود. با «ارسال دوباره» لینک تازه می‌گیرد.`, ok: 'لغو شود', danger: true });
    if (!ok) return;
    const { error } = await sb.from('q_invitations').update({ revoked_at: new Date().toISOString() }).eq('id', inv.id);
    if (error) return notify('خطا: ' + error.message);
    notify('لینک لغو شد');
    c.reload();
  }

  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pick = (fn) => setSel(new Set(list.filter((t) => t.active && fn(st(t))).map((t) => t.id)));
  const selected = [...sel].filter((id) => c.teachers.some((t) => t.id === id && t.active));

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">استادان</div>
          <h1 className="ptitle">فهرست استادان</h1>
          <p className="plead">وضعیت هر استاد در دورِ انتخاب‌شده {r && <RoundPill s={r.status} />}</p>
        </div>
        <RoundPicker c={c} />
      </div>

      {(() => {
        // teachers who have no class yet: ask them to register their classes; shows what was already sent
        const noClass = c.w ? c.teachers.filter((t) => t.active && !c.w.classes.some((x) => x.teacher_id === t.id && x.active)) : [];
        if (!noClass.length || !c.w?.regReady) return null;
        const last = (t) => c.w.regLinks.find((l) => l.teacher_id === t.id && l.sent_at); // newest first
        const regState = (t) => {
          const l = last(t);
          if (!l) return { k: 'none', txt: 'ارسال‌نشده' };
          if (l.used_at) return { k: 'used', txt: 'صنف ثبت کرد — منتظر تأیید شما در «صنف‌ها»' };
          if (new Date(l.expires_at) < new Date() || l.revoked_at) return { k: 'expired', txt: 'لینک منقضی شده' };
          if (l.opened_at) return { k: 'opened', txt: `باز کرد · ${fdatetime(l.opened_at)}` };
          return { k: 'sent', txt: `ارسال شد · ${fdatetime(l.sent_at)}` };
        };
        const todo = noClass.filter((t) => ['none', 'expired'].includes(regState(t).k));
        return (
          <div className="card" style={{ borderColor: 'var(--gold)' }}>
            <div className="row sp">
              <div>
                <h3>{fa(noClass.length)} استاد هنوز صنفی ندارند</h3>
                <p className="muted small" style={{ margin: '4px 0 0' }}>با یک ایمیل از آن‌ها بخواهید صنف‌ها و شاگردان‌شان را خودشان ثبت کنند.</p>
              </div>
              {todo.length > 0 && <button className="btn primary" onClick={() => setRegSend(todo.map((t) => t.id))}><Icon name="mail" />ارسال به {fa(todo.length)} نفرِ باقی‌مانده</button>}
            </div>
            <div className="reglist">
              {noClass.map((t) => {
                const st = regState(t);
                return (
                  <div key={t.id} className="regrow">
                    <b>{t.full_name}</b>
                    <span className={'pill rg-' + st.k}>{st.txt}</span>
                    {st.k !== 'none' && <button className="btn sm ghost" title="لینک تازه می‌رود؛ لینک قبلی از کار می‌افتد" onClick={() => setRegSend([t.id])}>ارسال دوباره</button>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      <form className="card" onSubmit={add}>
        <div className="row sp"><h3>افزودن استاد</h3>
          <button type="button" className="btn ghost sm" onClick={() => { setBulk(bulk == null ? '' : null); setErr(null); }}>{bulk == null ? 'افزودن چندتایی' : 'یکی‌یکی'}</button>
        </div>
        {bulk == null ? (
          <div className="row">
            <input className="input grow1" placeholder="نام و تخلص" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            <input className="input grow1 ltr" placeholder="email@example.com" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn primary" disabled={busy}><Icon name="plus" />افزودن</button>
          </div>
        ) : (
          <>
            <textarea className="textarea" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'هر سطر یک استاد: نام، ایمیل\nاحمد کریمی، ahmad@example.com'} />
            <div><button type="button" className="btn primary" disabled={busy} onClick={addBulk}><Icon name="plus" />افزودن همه</button></div>
          </>
        )}
        {err && <p className="err">{err}</p>}
      </form>

      {canSend ? (
        <div className="card">
          <div className="row sp">
            <div className="row small">
              <span className="muted">انتخاب:</span>
              <button className="btn sm" onClick={() => pick((s) => s === 'none' || s === 'error')}>ارسال‌نشده‌ها</button>
              <button className="btn sm" onClick={() => pick((s) => s !== 'answered')}>همهٔ بی‌پاسخ‌ها</button>
              <button className="btn sm" onClick={() => pick(() => true)}>همه</button>
              {selected.length > 0 && <button className="btn sm ghost" onClick={() => setSel(new Set())}>پاک کردن</button>}
            </div>
            <button className="btn primary" disabled={!selected.length} onClick={() => setSending(selected)}>
              <Icon name="send" />ارسال لینک به {fa(selected.length)} نفر
            </button>
          </div>
        </div>
      ) : (
        <div className="banner">
          {r ? (r.status === 'draft' ? 'این دور هنوز پیش‌نویس است. برای فرستادن لینک‌ها، اول در «پرسش‌نامه‌ها» آن را باز کنید.' : 'این دور بسته است و لینک‌هایش کار نمی‌کند.') : 'برای فرستادن لینک، اول در «پرسش‌نامه‌ها» یک دور بسازید.'}
        </div>
      )}

      <div className="row sp">
        <span className="muted small">{fa(c.teachers.filter((t) => t.active).length)} استاد فعال</span>
        <label className="check small"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />نمایش غیرفعال‌ها</label>
      </div>

      {list.length === 0 ? (
        <div className="emptybox"><strong>هنوز استادی اضافه نکرده‌اید</strong>از فرم بالا نام و ایمیل استادان را وارد کنید.</div>
      ) : (
        <div className="tblwrap">
          <table className="tbl">
            <thead>
              <tr>
                {canSend && <th style={{ width: 36 }} aria-label="انتخاب" />}
                <th>نام</th><th>ایمیل</th><th>وضعیت</th><th>آخرین ارسال</th><th />
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const s = st(t);
                const inv = c.invByTeacher.get(t.id);
                return (
                  <tr key={t.id} style={t.active ? undefined : { opacity: 0.55 }}>
                    {canSend && <td>{t.active && <input type="checkbox" aria-label={'انتخاب ' + t.full_name} checked={sel.has(t.id)} onChange={() => toggle(t.id)} style={{ accentColor: 'var(--ember)' }} />}</td>}
                    <td><b>{t.full_name}</b>{!t.active && <span className="muted small"> (غیرفعال)</span>}</td>
                    <td className="ltr muted" style={{ textAlign: 'right' }}>{t.email}</td>
                    <td>{t.active && <StatusPill s={s} />}{inv?.email_error && <div className="err small ltr" title={inv.email_error}>{inv.email_error.slice(0, 60)}</div>}</td>
                    <td className="muted small">{fdatetime(inv?.sent_at)}</td>
                    <td>
                      <div className="acts">
                        {t.active && canSend && s !== 'answered' && (
                          <button className="btn sm" onClick={() => setSending([t.id])}><Icon name={s === 'none' ? 'send' : 'refresh'} />{s === 'none' ? 'ارسال' : 'ارسال دوباره'}</button>
                        )}
                        {t.active && inv && !inv.revoked_at && r?.status === 'open' && (
                          <button className="iconbtn danger" title="لغو لینک" aria-label="لغو لینک" onClick={() => revoke(t)}><Icon name="ban" /></button>
                        )}
                        <button className="iconbtn" title="ویرایش" aria-label="ویرایش" onClick={() => setEditing(t)}><Icon name="edit" /></button>
                        {t.active
                          ? <button className="btn sm ghost" title="از فهرست کنار برود؛ پاسخ‌های قبلی می‌ماند" onClick={() => setActive(t, false)}>غیرفعال</button>
                          : <button className="btn sm" onClick={() => setActive(t, true)}>فعال کردن</button>}
                        <button className="iconbtn danger" title="حذف کامل استاد" aria-label="حذف کامل استاد" onClick={() => remove(t)}><Icon name="trash" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && <EditTeacher t={editing} c={c} onClose={() => setEditing(null)} />}
      {sending && <SendSheet c={c} teacherIds={sending} onClose={() => { setSending(null); setSel(new Set()); }} />}
      {regSend && (
        <SendSheet c={c} preview={{ action: 'preview_reg', teacher_ids: regSend }} send={{ action: 'send_reg', teacher_ids: regSend }}
          note="استاد تازه: با این ایمیل، خودش صنف‌هایش را ثبت می‌کند (نام صنف، روزها، حضوری یا آنلاین، نام شاگردان). بعد شما در «صنف‌ها» تأیید می‌کنید. اگر نمی‌خواهید حالا بفرستید، این پنجره را ببندید."
          onSent={c.reloadW} onClose={() => setRegSend(null)} />
      )}
    </section>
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
