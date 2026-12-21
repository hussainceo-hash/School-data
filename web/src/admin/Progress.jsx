import { useMemo, useState } from 'react';
import { Icon, LevelPill, MODE, Page, Sheet, Spark, dayLabel, fa, pct } from '../ui.jsx';
import { analyse } from './weekly.js';

export default function Progress({ c }) {
  const w = c.w;
  const a = useMemo(() => analyse(w, c.teachers), [w, c.teachers]);
  const [cls, setCls] = useState('');
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const [span, setSpan] = useState(12);
  const [open, setOpen] = useState(null);

  const absentSet = new Set(a.absentStreak.map((x) => x.s.id));
  const dropSet = new Set(a.dropped.map((x) => x.s.id));
  const readySet = new Set(a.readyMentors.map((x) => x.s.id));
  const mentors = w.students.filter((s) => s.active && s.level === 5);
  const className = (id) => a.classById.get(id)?.name || '—';

  const rows = w.students
    .filter((s) => s.active)
    .filter((s) => !cls || s.class_id === cls)
    .filter((s) => !q || s.full_name.includes(q.trim()))
    .filter((s) => flt === 'all' || (flt === 'absent' && absentSet.has(s.id)) || (flt === 'drop' && dropSet.has(s.id)) || (flt === 'ready' && readySet.has(s.id)) || (flt === 'mentor' && s.level === 5))
    .map((s) => {
      const series = a.series.get(s.id).slice(-span);
      const ev = series.filter((x) => x.evaluated);
      const present = ev.reduce((n, x) => n + x.present, 0);
      const total = ev.reduce((n, x) => n + x.total, 0);
      return { s, series, present, total };
    });

  return (
    <Page title="پیشرفت شاگردان" lead="حاضری و سطح هر شاگرد، هفته به هفته. روی نام بزنید تا تاریخچهٔ کامل را ببینید.">
      <div className="flts">
        <Filter color="var(--danger)" title="غایب، ۲ هفته پشت سر هم" n={a.absentStreak.length} on={flt === 'absent'} onClick={() => setFlt(flt === 'absent' ? 'all' : 'absent')} />
        <Filter color="var(--warn)" title="سطح پایین آمده" n={a.dropped.length} on={flt === 'drop'} onClick={() => setFlt(flt === 'drop' ? 'all' : 'drop')} />
        <Filter color="var(--ok)" title="آمادهٔ مربی شدن" hint="۳ ارزیابی آخر: «توانا» و علاقه‌مند" n={a.readyMentors.length} on={flt === 'ready'} onClick={() => setFlt(flt === 'ready' ? 'all' : 'ready')} />
        <Filter color="var(--gold)" title="مربی" n={mentors.length} on={flt === 'mentor'} onClick={() => setFlt(flt === 'mentor' ? 'all' : 'mentor')} />
      </div>

      <div className="tools">
        <input className="input" placeholder="جستجوی نام" aria-label="جستجوی نام" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={cls} onChange={(e) => setCls(e.target.value)} aria-label="صنف">
          <option value="">همهٔ صنف‌ها</option>
          {w.classes.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <select className="select" value={span} onChange={(e) => setSpan(Number(e.target.value))} aria-label="بازه">
          <option value={4}>۴ هفتهٔ اخیر</option><option value={12}>۱۲ هفتهٔ اخیر</option><option value={26}>۲۶ هفتهٔ اخیر</option>
        </select>
        {flt !== 'all' && <button className="btn sm ghost" onClick={() => setFlt('all')}><Icon name="x" />برداشتن فیلتر</button>}
        <span className="muted small end">{fa(rows.length)} شاگرد</span>
      </div>

      {rows.length === 0 ? <div className="emptybox">شاگردی با این فیلتر نیست.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>شاگرد</th><th className="mh">صنف</th><th>سطح فعلی</th><th className="mh">روند سطح</th><th>حاضری</th><th>نشانه</th></tr></thead>
            <tbody>
              {rows.map(({ s, series, present, total }) => (
                <tr key={s.id}>
                  <td><button className="namebtn" onClick={() => setOpen(s.id)}>{s.full_name}</button><div className="muted small">معمولاً {MODE[s.attend_mode]}</div></td>
                  <td className="mh small">{className(s.class_id)}</td>
                  <td>{s.level ? <LevelPill n={s.level} /> : <span className="muted">—</span>}</td>
                  <td className="mh"><Spark points={series.map((x, i) => ({ x: i, y: x.level }))} /></td>
                  <td>{total ? <><b>{fa(pct(present, total))}٪</b> <span className="muted small">({fa(present)} از {fa(total)})</span></> : '—'}</td>
                  <td className="small">
                    {absentSet.has(s.id) && <span className="pill" style={{ '--pc': 'var(--danger)' }}>غیبت پیاپی</span>}
                    {dropSet.has(s.id) && <span className="pill" style={{ '--pc': 'var(--warn)' }}>افت سطح</span>}
                    {readySet.has(s.id) && <span className="pill" style={{ '--pc': 'var(--ok)' }}>آمادهٔ مربی</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <StudentHistory a={a} s={a.studentById.get(open)} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function Filter({ color, title, hint, n, on, onClick }) {
  return (
    <button type="button" className="flt" style={{ '--pc': color }} aria-pressed={on} title={hint} onClick={onClick}>
      <b>{fa(n)}</b><span>{title}</span>
    </button>
  );
}

export function StudentHistory({ a, s, onClose }) {
  const ev = [...(a.evalsByStudent.get(s.id) || [])].reverse();
  const here = ev.filter((e) => e.attendance !== 'absent').length;
  const more = ev.some((e) => e.level || e.interested != null || e.note);
  return (
    <Sheet onClose={onClose} wide label="تاریخچهٔ شاگرد">
      <h2>{s.full_name}</h2>
      <p className="muted small" style={{ margin: 0 }}>{a.classById.get(s.class_id)?.name}{ev.length > 0 && ` · ${fa(here)} حاضری از ${fa(ev.length)} درس`}</p>
      {s.level === 5 && (s.mentor_count != null || s.mentor_link) && (
        <p className="small" style={{ margin: 0 }}>مربی: {s.mentor_count != null ? `${fa(s.mentor_count)} شاگرد` : ''}{s.mentor_link && <> · <a href={s.mentor_link} target="_blank" rel="noopener noreferrer">لینک گروه</a></>}</p>
      )}
      {ev.length === 0 ? <div className="emptybox">هنوز گزارشی برای این شاگرد نرسیده است.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>تاریخ</th><th>درس</th><th>حاضری</th>{more && <><th>سطح</th><th>یادداشت استاد</th></>}</tr></thead>
            <tbody>
              {ev.map((e) => (
                <tr key={e.session_id}>
                  <td className="small">{dayLabel(e.session_date)}</td>
                  <td className="small">{a.answerBySession.get(e.session_id)?.lesson || '—'}</td>
                  <td>{e.attendance === 'absent' ? <span style={{ color: 'var(--danger)', fontWeight: 700 }}>غایب</span> : MODE[e.attendance]}</td>
                  {more && <><td>{e.level ? <LevelPill n={e.level} /> : '—'}</td><td className="small">{e.interested != null && (e.interested ? 'علاقه‌مند' : 'بی‌علاقه')}{e.note && ` ${e.note}`}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="actions"><span /><button className="btn primary" onClick={onClose}>بستن</button></div>
    </Sheet>
  );
}
