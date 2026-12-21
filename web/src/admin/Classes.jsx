import { useEffect, useState } from 'react';
import { sb } from '../supabase.js';
import { DAYS, Icon, LEVELS, LevelPill, MODE, Menu, Page, Sheet, fa, fdatetime, useUI } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';

const uid = () => crypto.randomUUID();

export default function Classes({ c }) {
  const w = c.w;
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [askReg, setAskReg] = useState(false);
  const [regSend, setRegSend] = useState(null);
  const [q, setQ] = useState('');

  const teacherName = (id) => c.teachers.find((t) => t.id === id)?.full_name;
  const all = w.classes.filter((x) => !x.pending);
  const list = all.filter((x) => (showInactive || x.active) && (!q.trim() || x.name.includes(q.trim()) || teacherName(x.teacher_id)?.includes(q.trim())));
  const pending = w.classes.filter((x) => x.pending);
  const open = w.classes.find((x) => x.id === openId);

  return (
    <Page title="صنف‌ها" lead={`${fa(all.filter((x) => x.active).length)} صنف فعال. روی نام صنف بزنید تا روزها و شاگردان را ویرایش کنید.`}
      actions={<>
        {w.regReady && <button className="btn" onClick={() => setAskReg(true)}><Icon name="mail" />درخواست از استادان</button>}
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />صنف جدید</button>
      </>}>
      {!w.regReady && <div className="banner">برای اینکه استادان خودشان صنف ثبت کنند، فایل <b>05-register.sql</b> را در پایگاه داده اجرا کنید.</div>}
      {pending.length > 0 && <Pending c={c} list={pending} onOpen={setOpenId} />}

      {all.length === 0 ? (
        <div className="emptybox"><strong>هنوز صنفی نیست</strong>با «درخواست از استادان» لینک ثبت بفرستید تا خودشان صنف‌هایشان را بنویسند، یا «صنف جدید» بسازید.</div>
      ) : (
        <>
          <div className="tools">
            <input className="input" placeholder="جستجوی صنف یا استاد" aria-label="جستجوی صنف یا استاد" value={q} onChange={(e) => setQ(e.target.value)} />
            {all.some((x) => !x.active) && <label className="check small"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />غیرفعال‌ها هم</label>}
            <span className="muted small end">{fa(list.length)} صنف</span>
          </div>
          {list.length === 0 ? <div className="emptybox">صنفی با این جستجو پیدا نشد.</div> : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>صنف</th><th>استاد</th><th className="mh">روزها</th><th className="mh">شکل</th><th>شاگردان</th></tr></thead>
                <tbody>
                  {list.map((x) => {
                    const n = w.students.filter((s) => s.class_id === x.id && s.active).length;
                    return (
                      <tr key={x.id} style={x.active ? undefined : { opacity: 0.55 }}>
                        <td><button className="namebtn" onClick={() => setOpenId(x.id)}>{x.name}</button>{!x.active && <span className="muted small"> (غیرفعال)</span>}</td>
                        <td>{teacherName(x.teacher_id) || <span style={{ color: 'var(--warn)' }}>بدون استاد</span>}</td>
                        <td className="mh">{x.days.length ? x.days.map((d) => DAYS[d]).join('، ') : <span className="muted">—</span>}</td>
                        <td className="mh">{MODE[x.mode]}</td>
                        <td>{n ? fa(n) : <span style={{ color: 'var(--warn)' }}>ثبت نشده</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {open && <ClassEditor key={open.id} c={c} cls={open} onClose={() => setOpenId(null)} />}
      {askReg && <RegPicker c={c} onClose={() => setAskReg(false)} onNext={(ids) => { setAskReg(false); setRegSend(ids); }} />}
      {regSend && (
        <SendSheet c={c} preview={{ action: 'preview_reg', teacher_ids: regSend }} send={{ action: 'send_reg', teacher_ids: regSend }}
          note="هر استاد لینک شخصی ثبت صنف می‌گیرد (۳۰ روز اعتبار)؛ لینک ثبت قبلی او از کار می‌افتد."
          onSent={c.reloadW} onClose={() => setRegSend(null)} />
      )}
      {creating && <NewClass c={c} onClose={(id) => { setCreating(false); if (id) setOpenId(id); }} />}
    </Page>
  );
}

function ClassFields({ c, v, set }) {
  const toggleDay = (d) => {
    const has = v.days.includes(d);
    if (!has && v.days.length >= 2) return;
    set({ days: has ? v.days.filter((x) => x !== d) : [...v.days, d].sort() });
  };
  return (
    <div className="form">
      <label className="wide">نام صنف<input value={v.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="مثلاً: معارف اسلامی ۱ · الف" /></label>
      <label>استاد
        <select value={v.teacher_id ?? ''} onChange={(e) => set({ teacher_id: e.target.value || null })}>
          <option value="">— بدون استاد —</option>
          {c.teachers.filter((t) => t.active || t.id === v.teacher_id).map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
        </select>
      </label>
      <label>شکل صنف
        <select value={v.mode} onChange={(e) => set({ mode: e.target.value })}>
          <option value="in_person">حضوری (بعضی از خانه آنلاین وصل می‌شوند)</option>
          <option value="online">آنلاین</option>
        </select>
      </label>
      <div className="wide" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="small muted" style={{ fontWeight: 500 }}>روزهای صنف (۱ یا ۲ روز)</span>
        <div className="daychips">
          {DAYS.map((d, i) => (
            <button key={i} type="button" className={v.days.includes(i) ? 'on' : ''} aria-pressed={v.days.includes(i)} disabled={!v.days.includes(i) && v.days.length >= 2} onClick={() => toggleDay(i)}>{d}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

function NewClass({ c, onClose }) {
  const [v, setV] = useState({ name: '', teacher_id: null, mode: 'in_person', days: [] });
  const [err, setErr] = useState(null);
  async function save(e) {
    e.preventDefault();
    if (!v.name.trim()) return setErr('نام صنف را بنویسید.');
    const { data, error } = await sb.from('w_classes').insert({ ...v, name: v.name.trim() }).select('id').single();
    if (error) return setErr(error.message);
    c.reloadW();
    onClose(data.id);
  }
  return (
    <Sheet onClose={() => onClose()} label="صنف جدید">
      <form onSubmit={save} style={{ display: 'contents' }}>
        <h2>صنف جدید</h2>
        <ClassFields c={c} v={v} set={(p) => setV((x) => ({ ...x, ...p }))} />
        {err && <p className="err">{err}</p>}
        <div className="actions"><button type="button" className="btn ghost" onClick={() => onClose()}>انصراف</button><button className="btn primary">ساختن</button></div>
      </form>
    </Sheet>
  );
}

function ClassEditor({ c, cls, onClose }) {
  const { notify, confirm } = useUI();
  const w = c.w;
  const [v, setV] = useState({ name: cls.name, teacher_id: cls.teacher_id, mode: cls.mode, days: cls.days, active: cls.active });
  const [rows, setRows] = useState(() => w.students.filter((s) => s.class_id === cls.id).map((s) => ({ ...s })));
  const [dirty, setDirty] = useState(false);
  const [bulk, setBulk] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!dirty) setRows(w.students.filter((s) => s.class_id === cls.id).map((s) => ({ ...s }))); }, [w.students, cls.id, dirty]);

  const setField = (p) => { setV((x) => ({ ...x, ...p })); setDirty(true); };
  const upd = (id, p) => { setRows((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r))); setDirty(true); };
  const add = (names) => {
    setRows((l) => [...l, ...names.map((n) => ({ id: uid(), _new: true, class_id: cls.id, full_name: n, attend_mode: cls.mode === 'online' ? 'online' : 'in_person', level: null, mentor_count: null, mentor_link: null, active: true }))]);
    setDirty(true);
  };

  async function leave() {
    if (dirty && !(await confirm({ title: 'تغییرات ذخیره نشده', body: 'اگر ببندید، تغییرات این صنف از بین می‌رود.', ok: 'بستن بدون ذخیره', danger: true }))) return;
    onClose();
  }

  async function save() {
    setErr(null);
    if (!v.name.trim()) return setErr('نام صنف را بنویسید.');
    for (const r of rows) {
      if (!r.full_name?.trim()) return setErr('یک شاگرد نام ندارد.');
      if (r.mentor_link && !/^https?:\/\//i.test(r.mentor_link.trim())) return setErr(`لینک گروه «${r.full_name}» باید با https:// شروع شود.`);
    }
    setBusy(true);
    const e1 = (await sb.from('w_classes').update({ name: v.name.trim(), teacher_id: v.teacher_id, mode: v.mode, days: v.days, active: v.active }).eq('id', cls.id)).error;
    const keep = new Set(rows.map((r) => r.id));
    const removed = w.students.filter((s) => s.class_id === cls.id && !keep.has(s.id)).map((s) => s.id);
    let e2 = null;
    if (!e1 && removed.length) e2 = (await sb.from('w_students').delete().in('id', removed)).error;
    if (!e1 && !e2 && rows.length) {
      e2 = (await sb.from('w_students').upsert(rows.map((r) => ({
        id: r.id, class_id: cls.id, full_name: r.full_name.trim(), attend_mode: r.attend_mode, level: r.level || null,
        mentor_count: r.level === 5 && r.mentor_count !== '' && r.mentor_count != null ? Number(r.mentor_count) : null,
        mentor_link: r.level === 5 && r.mentor_link?.trim() ? r.mentor_link.trim() : null,
        active: r.active,
      })))).error;
    }
    setBusy(false);
    if (e1 || e2) return setErr((e1 || e2).message);
    setDirty(false);
    notify('ذخیره شد');
    c.reloadW();
  }

  async function removeStudent(r) {
    if (!r._new) {
      const n = w.evals.filter((e) => e.student_id === r.id).length;
      const ok = await confirm({ title: 'حذف شاگرد', body: n ? `«${r.full_name}» ${fa(n)} ارزیابی ثبت‌شده دارد که همه حذف می‌شوند. اگر فقط دیگر در صنف نیست، «غیرفعال» کنید تا تاریخچه بماند.` : `«${r.full_name}» حذف شود؟ (بعد از «ذخیره»)`, ok: 'حذف', danger: true });
      if (!ok) return;
    }
    setRows((l) => l.filter((x) => x.id !== r.id));
    setDirty(true);
  }

  async function removeClass() {
    const n = w.sessions.filter((s) => s.class_id === cls.id && s.submitted_at).length;
    const ok = await confirm({ title: 'حذف صنف', body: `«${cls.name}» با همهٔ شاگردان${n ? ` و ${fa(n)} ارزیابی ثبت‌شده` : ''} برای همیشه حذف شود؟ برای نگه داشتن تاریخچه، به‌جای حذف «غیرفعال» کنید.`, ok: 'حذف شود', danger: true });
    if (!ok) return;
    const { error } = await sb.from('w_classes').delete().eq('id', cls.id);
    if (error) return notify('خطا: ' + error.message);
    c.reloadW();
    onClose();
  }

  return (
    <Sheet onClose={leave} wide="xl" label="ویرایش صنف">
      <div className="row sp">
        <h2>{cls.name}</h2>
        <div className="row">
          <label className="check small"><input type="checkbox" checked={v.active} onChange={(e) => setField({ active: e.target.checked })} />فعال</label>
          <button className="iconbtn danger" title="حذف صنف" aria-label="حذف صنف" onClick={removeClass}><Icon name="trash" /></button>
          <button className="iconbtn" title="بستن" aria-label="بستن" onClick={leave}><Icon name="x" /></button>
        </div>
      </div>
      <ClassFields c={c} v={v} set={setField} />

      <div className="row sp">
        <h3>شاگردان <span className="muted">({fa(rows.filter((r) => r.active).length)})</span></h3>
        <div className="row">
          <button className="btn sm" onClick={() => add([''])}><Icon name="plus" />یک شاگرد</button>
          <button className="btn sm ghost" onClick={() => setBulk(bulk == null ? '' : null)}>افزودن چندتایی</button>
        </div>
      </div>
      {bulk != null && (
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <textarea className="textarea grow1" rows={4} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="هر سطر یک نام" />
          <button className="btn primary sm" onClick={() => { const n = bulk.split('\n').map((x) => x.trim().slice(0, 120)).filter(Boolean); if (n.length) add(n); setBulk(null); }}>افزودن</button>
        </div>
      )}
      {rows.length === 0 ? <div className="emptybox">شاگردی ثبت نشده است.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>نام</th><th>معمولاً</th><th>سطح فعلی</th><th>مربی: تعداد شاگرد / لینک گروه</th><th>فعال</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={r.active ? undefined : { opacity: 0.55 }}>
                  <td style={{ minWidth: 160 }}><input className="input" value={r.full_name} maxLength={120} onChange={(e) => upd(r.id, { full_name: e.target.value })} /></td>
                  <td>
                    <select className="select" value={r.attend_mode} onChange={(e) => upd(r.id, { attend_mode: e.target.value })}>
                      <option value="in_person">حضوری</option><option value="online">آنلاین</option>
                    </select>
                  </td>
                  <td>
                    <select className="select" value={r.level ?? ''} onChange={(e) => upd(r.id, { level: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">— نامعلوم —</option>
                      {LEVELS.slice(1).map((l) => <option key={l.n} value={l.n}>{fa(l.n)}. {l.label}</option>)}
                    </select>
                  </td>
                  <td>
                    {r.level === 5 ? (
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        <input className="input" style={{ width: 70 }} inputMode="numeric" value={r.mentor_count ?? ''} placeholder="تعداد" onChange={(e) => upd(r.id, { mentor_count: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                        <input className="input ltr" style={{ minWidth: 160 }} value={r.mentor_link ?? ''} placeholder="https://… (اختیاری)" onChange={(e) => upd(r.id, { mentor_link: e.target.value })} />
                      </div>
                    ) : <span className="muted small">—</span>}
                  </td>
                  <td><input type="checkbox" aria-label="فعال" checked={r.active} onChange={(e) => upd(r.id, { active: e.target.checked })} style={{ accentColor: 'var(--gold)' }} /></td>
                  <td><button className="iconbtn danger" aria-label="حذف شاگرد" onClick={() => removeStudent(r)}><Icon name="trash" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ margin: 0 }}>سطح بعد از هر گزارش استاد خودبه‌خود به‌روز می‌شود. اینجا فقط برای شروع یا اصلاح است. <LevelPill n={5} /> یعنی شاگردی که خودش شاگرد دارد.</p>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn ghost" onClick={leave}>{dirty ? 'انصراف' : 'بستن'}</button>
        <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? '…' : 'ذخیره'}</button>
      </div>
    </Sheet>
  );
}

function Pending({ c, list, onOpen }) {
  const { notify, confirm } = useUI();
  const w = c.w;
  const tname = (id) => c.teachers.find((t) => t.id === id)?.full_name || '—';
  async function approve(x) {
    const { error } = await sb.from('w_classes').update({ active: true }).eq('id', x.id);
    if (error) return notify('خطا: ' + error.message);
    notify(`«${x.name}» تأیید شد`);
    c.reloadW();
  }
  async function reject(x) {
    if (!(await confirm({ title: 'رد صنف', body: `«${x.name}» و شاگردانش حذف شود؟`, ok: 'حذف', danger: true }))) return;
    const { error } = await sb.from('w_classes').delete().eq('id', x.id);
    if (error) return notify('خطا: ' + error.message);
    c.reloadW();
  }
  return (
    <div className="card attn">
      <h3>در انتظار تأیید شما <span className="muted">({fa(list.length)})</span></h3>
      <p className="muted small" style={{ margin: 0 }}>این صنف‌ها را استادان ثبت کرده‌اند. تا تأیید نکنید، در گزارش هفته‌وار نمی‌آیند.</p>
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>صنف</th><th>استاد</th><th>روزها</th><th>شکل</th><th>شاگردان</th><th>ثبت</th><th /></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id}>
                <td><b>{x.name}</b></td>
                <td>{tname(x.teacher_id)}</td>
                <td className="small">{x.days.map((d) => DAYS[d]).join('، ')}</td>
                <td>{MODE[x.mode]}</td>
                <td>{fa(w.students.filter((s) => s.class_id === x.id).length)}</td>
                <td className="small muted">{fdatetime(x.registered_at)}</td>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn sm primary" onClick={() => approve(x)}><Icon name="check" />تأیید</button>
                    <Menu label={'کارهای ' + x.name} items={[
                      { label: 'دیدن و ویرایش', icon: 'edit', onClick: () => onOpen(x.id) },
                      { label: 'رد و حذف', icon: 'trash', danger: true, onClick: () => reject(x) },
                    ]} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RegPicker({ c, onClose, onNext }) {
  const w = c.w;
  const active = c.teachers.filter((t) => t.active);
  const lastLink = (id) => w.regLinks.find((l) => l.teacher_id === id);
  const classCount = (id) => w.classes.filter((x) => x.teacher_id === id && (x.active || x.pending)).length;
  const [sel, setSel] = useState(() => new Set(active.filter((t) => classCount(t.id) === 0).map((t) => t.id)));
  const toggle = (id) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const status = (l) => {
    if (!l) return <span className="muted">—</span>;
    if (l.used_at) return <span className="pill" style={{ '--pc': 'var(--ok)' }}>ثبت کرده</span>;
    if (l.opened_at) return <span className="pill" style={{ '--pc': 'var(--on)' }}>باز کرده</span>;
    if (l.sent_at) return <span className="pill" style={{ '--pc': 'var(--gold)' }}>ارسال‌شده</span>;
    if (l.email_error) return <span className="pill" style={{ '--pc': 'var(--danger)' }} title={l.email_error}>خطای ایمیل</span>;
    return <span className="muted">—</span>;
  };
  return (
    <Sheet onClose={onClose} wide label="درخواست ثبت صنف">
      <h2>درخواست ثبت صنف از استادان</h2>
      <p className="muted small" style={{ margin: 0 }}>به هر استادِ انتخاب‌شده یک ایمیل با لینک شخصی می‌رود تا صنف‌ها و شاگردانش را ثبت کند. پیش‌فرض: استادانی که هنوز صنفی ندارند.</p>
      {active.length === 0 ? <div className="emptybox">اول در «استادان» نام و ایمیل استادان را وارد کنید.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th><input type="checkbox" aria-label="همه" checked={sel.size === active.length} onChange={() => setSel(sel.size === active.length ? new Set() : new Set(active.map((t) => t.id)))} style={{ accentColor: 'var(--gold)' }} /></th><th>استاد</th><th>صنف‌ها</th><th>آخرین درخواست</th></tr></thead>
            <tbody>
              {active.map((t) => (
                <tr key={t.id} onClick={() => toggle(t.id)} style={{ cursor: 'pointer' }}>
                  <td><input type="checkbox" aria-label={t.full_name} checked={sel.has(t.id)} onChange={() => toggle(t.id)} onClick={(e) => e.stopPropagation()} style={{ accentColor: 'var(--gold)' }} /></td>
                  <td><b>{t.full_name}</b><div className="muted small ltr">{t.email}</div></td>
                  <td>{fa(classCount(t.id))}</td>
                  <td className="small">{status(lastLink(t.id))} {lastLink(t.id)?.sent_at && <span className="muted">{fdatetime(lastLink(t.id).sent_at)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>انصراف</button>
        <button className="btn primary" disabled={!sel.size} onClick={() => onNext([...sel])}><Icon name="eye" />پیش‌نمایش ایمیل ({fa(sel.size)})</button>
      </div>
    </Sheet>
  );
}
