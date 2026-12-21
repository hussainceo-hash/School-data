import { useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, LEVELS, LevelPill, MODE, Menu, Page, Sheet, fa, pct, useUI } from '../ui.jsx';
import { StudentHistory } from './Progress.jsx';
import { analyse } from './weekly.js';

export default function Students({ c }) {
  const w = c.w;
  const { notify, confirm } = useUI();
  const a = useMemo(() => analyse(w, c.teachers), [w, c.teachers]);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [off, setOff] = useState(false); // show the ones who left
  const [edit, setEdit] = useState(null); // student row, or {} for a new one
  const [open, setOpen] = useState(null);

  const classes = w.classes.filter((x) => !x.pending && (x.active || w.students.some((s) => s.class_id === x.id)));
  const inClass = new Set(classes.map((x) => x.id));
  const all = w.students.filter((s) => inClass.has(s.class_id));
  const list = all.filter((s) => (off || s.active) && (!cls || s.class_id === cls) && (!q.trim() || s.full_name.includes(q.trim())));
  const attOf = (s) => {
    const ev = a.evalsByStudent.get(s.id) || [];
    return { n: ev.length, here: ev.filter((e) => e.attendance !== 'absent').length };
  };

  async function setActive(s, active) {
    if (!active && !(await confirm({ title: 'غیرفعال کردن شاگرد', body: `«${s.full_name}» دیگر در فرم استاد دیده نمی‌شود. تاریخچهٔ حاضری او می‌ماند.`, ok: 'غیرفعال شود' }))) return;
    const { error } = await sb.from('w_students').update({ active }).eq('id', s.id);
    if (error) return notify('خطا: ' + error.message);
    notify('ذخیره شد');
    c.reloadW();
  }

  const cur = open && a.studentById.get(open);
  return (
    <Page title="شاگردان" lead={`${fa(all.filter((s) => s.active).length)} شاگرد فعال در ${fa(classes.filter((x) => x.active).length)} صنف`}
      actions={classes.length > 0 && <button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" />شاگرد جدید</button>}>
      {all.length === 0 ? (
        <div className="emptybox"><strong>هنوز شاگردی ثبت نشده</strong>وقتی استادان صنف‌هایشان را ثبت کنند، نام شاگردان هم اینجا می‌آید.</div>
      ) : (
        <>
          <div className="tools">
            <input className="input" placeholder="جستجوی نام" aria-label="جستجوی نام" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="select" aria-label="صنف" value={cls} onChange={(e) => setCls(e.target.value)}>
              <option value="">همهٔ صنف‌ها</option>
              {classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            {all.some((s) => !s.active) && <label className="check small"><input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />غیرفعال‌ها هم</label>}
            <span className="muted small end">{fa(list.length)} نفر</span>
          </div>
          {list.length === 0 ? <div className="emptybox">شاگردی با این جستجو پیدا نشد.</div> : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>نام</th><th>صنف</th><th>حاضری</th><th className="mh">سطح</th><th style={{ width: 50 }} aria-label="کارها" /></tr></thead>
                <tbody>
                  {list.map((s) => {
                    const x = a.classById.get(s.class_id);
                    const t = attOf(s);
                    return (
                      <tr key={s.id} style={s.active ? undefined : { opacity: 0.55 }}>
                        <td><button className="namebtn" onClick={() => setOpen(s.id)}>{s.full_name}</button><div className="muted small">{s.active ? `معمولاً ${MODE[s.attend_mode]}` : 'غیرفعال'}</div></td>
                        <td>{x?.name || '—'}<div className="muted small">{a.teacherById.get(x?.teacher_id)?.full_name || 'بدون استاد'}</div></td>
                        <td>{t.n ? <><b>{fa(pct(t.here, t.n))}٪</b> <span className="muted small">({fa(t.here)} از {fa(t.n)})</span></> : <span className="muted">—</span>}</td>
                        <td className="mh">{s.level ? <LevelPill n={s.level} /> : <span className="muted">—</span>}</td>
                        <td><Menu label={'کارهای ' + s.full_name} items={[
                          { label: 'تاریخچه', icon: 'clock', onClick: () => setOpen(s.id) },
                          { label: 'ویرایش', icon: 'edit', onClick: () => setEdit(s) },
                          s.active ? { label: 'غیرفعال کردن', icon: 'ban', onClick: () => setActive(s, false) } : { label: 'فعال کردن', icon: 'check', onClick: () => setActive(s, true) },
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
      {edit && <EditStudent c={c} s={edit} classes={classes} cls={cls} onClose={() => setEdit(null)} />}
      {cur && <StudentHistory a={a} s={cur} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function EditStudent({ c, s, classes, cls, onClose }) {
  const { notify } = useUI();
  const [v, setV] = useState({
    full_name: s.full_name || '', class_id: s.class_id || cls || '', attend_mode: s.attend_mode || 'in_person', level: s.level || '',
    mentor_count: s.mentor_count ?? '', mentor_link: s.mentor_link || '',
  });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (p) => setV((x) => ({ ...x, ...p }));
  const mentor = Number(v.level) === 5;

  async function save(e) {
    e.preventDefault();
    if (!v.full_name.trim()) return setErr('نام را بنویسید.');
    if (!v.class_id) return setErr('صنف را انتخاب کنید.');
    if (mentor && v.mentor_link.trim() && !/^https?:\/\//i.test(v.mentor_link.trim())) return setErr('لینک گروه باید با https:// شروع شود.');
    const row = {
      full_name: v.full_name.trim(), class_id: v.class_id, attend_mode: v.attend_mode, level: Number(v.level) || null,
      mentor_count: mentor && v.mentor_count !== '' ? Number(v.mentor_count) : null,
      mentor_link: mentor && v.mentor_link.trim() ? v.mentor_link.trim() : null,
    };
    setBusy(true);
    const { error } = s.id ? await sb.from('w_students').update(row).eq('id', s.id) : await sb.from('w_students').insert(row);
    setBusy(false);
    if (error) return setErr(error.message);
    notify(s.id ? 'ذخیره شد' : 'شاگرد اضافه شد');
    c.reloadW();
    onClose();
  }
  const label = s.id ? 'ویرایش شاگرد' : 'شاگرد جدید';
  return (
    <Sheet onClose={onClose} label={label}>
      <form onSubmit={save} style={{ display: 'contents' }}>
        <h2>{label}</h2>
        <div className="form">
          <label className="wide">نام<input autoFocus value={v.full_name} maxLength={120} onChange={(e) => set({ full_name: e.target.value })} /></label>
          <label className="wide">صنف
            <select value={v.class_id} onChange={(e) => set({ class_id: e.target.value })}>
              <option value="">— انتخاب کنید —</option>
              {classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label>معمولاً
            <select value={v.attend_mode} onChange={(e) => set({ attend_mode: e.target.value })}><option value="in_person">حضوری</option><option value="online">آنلاین</option></select>
          </label>
          <label>سطح
            <select value={v.level} onChange={(e) => set({ level: e.target.value })}>
              <option value="">نامعلوم</option>
              {LEVELS.slice(1).map((l) => <option key={l.n} value={l.n}>{fa(l.n)}. {l.label}</option>)}
            </select>
          </label>
          {mentor && <label>تعداد شاگردان خودش<input inputMode="numeric" value={v.mentor_count} onChange={(e) => set({ mentor_count: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>}
          {mentor && <label>لینک گروه (اختیاری)<input className="ltr" value={v.mentor_link} onChange={(e) => set({ mentor_link: e.target.value })} placeholder="https://…" /></label>}
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>انصراف</button><button className="btn primary" disabled={busy}>{busy ? '…' : 'ذخیره'}</button></div>
      </form>
    </Sheet>
  );
}
