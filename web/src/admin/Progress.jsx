import { useMemo, useState } from 'react';
import { Icon, LEVELS, LevelPill, MODE, Spark, dayLabel, fa, pct, weekLabel } from '../ui.jsx';
import { analyse } from './weekly.js';

export default function Progress({ c }) {
  const w = c.w;
  const a = useMemo(() => (w ? analyse(w, c.teachers) : null), [w, c.teachers]);
  const [cls, setCls] = useState('');
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const [span, setSpan] = useState(12);
  const [open, setOpen] = useState(null);

  if (!w) return <section className="panel"><p className="muted">در حال بارگذاری…</p></section>;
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
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">پیشرفت شاگردان</div>
          <h1 className="ptitle">سطح و حاضری، هفته به هفته</h1>
          <p className="plead">خط کوچک = سطح شاگرد در هر هفته (۱ پایین، ۵ بالا). سبز یعنی بالا رفته، قرمز یعنی پایین آمده.</p>
        </div>
      </div>

      <div className="tiles" style={{ '--cols': 4 }}>
        <Highlight color="var(--danger)" icon="ban" title="غایب ۲ هفته یا بیشتر پشت سر هم" n={a.absentStreak.length} on={flt === 'absent'} onClick={() => setFlt(flt === 'absent' ? 'all' : 'absent')}>
          {a.absentStreak.slice(0, 8).map(({ s, streak }) => <div key={s.id} className="item"><span>{s.full_name} <span className="muted small">{className(s.class_id)}</span></span><b style={{ color: 'var(--danger)' }}>{fa(streak)} هفته</b></div>)}
        </Highlight>
        <Highlight color="var(--warn)" icon="down" title="سطح پایین آمده" n={a.dropped.length} on={flt === 'drop'} onClick={() => setFlt(flt === 'drop' ? 'all' : 'drop')}>
          {a.dropped.slice(0, 8).map(({ s, from, to }) => <div key={s.id} className="item"><span>{s.full_name}</span><span className="small">{LEVELS[from].short} ← <b style={{ color: LEVELS[to].color }}>{LEVELS[to].short}</b></span></div>)}
        </Highlight>
        <Highlight color="var(--ok)" icon="up" title="آمادهٔ مربی شدن" n={a.readyMentors.length} on={flt === 'ready'} onClick={() => setFlt(flt === 'ready' ? 'all' : 'ready')} hint="۳ ارزیابی آخر: «توانا» و علاقه‌مند">
          {a.readyMentors.slice(0, 8).map(({ s }) => <div key={s.id} className="item"><span>{s.full_name}</span><span className="muted small">{className(s.class_id)}</span></div>)}
        </Highlight>
        <Highlight color="var(--ember)" icon="users" title="مربی‌ها" n={mentors.length} on={flt === 'mentor'} onClick={() => setFlt(flt === 'mentor' ? 'all' : 'mentor')}>
          {mentors.slice(0, 8).map((s) => (
            <div key={s.id} className="item">
              <span>{s.full_name}</span>
              <span className="small">{s.mentor_count != null ? `${fa(s.mentor_count)} شاگرد` : ''}{s.mentor_link && <> · <a href={s.mentor_link} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>گروه</a></>}</span>
            </div>
          ))}
        </Highlight>
      </div>

      <div className="row">
        <select className="select" style={{ width: 'auto' }} value={cls} onChange={(e) => setCls(e.target.value)} aria-label="صنف">
          <option value="">همهٔ صنف‌ها</option>
          {w.classes.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <input className="input" style={{ width: 200 }} placeholder="جستجوی نام" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" style={{ width: 'auto' }} value={span} onChange={(e) => setSpan(Number(e.target.value))} aria-label="بازه">
          <option value={4}>۴ هفتهٔ اخیر</option><option value={12}>۱۲ هفتهٔ اخیر</option><option value={26}>۲۶ هفتهٔ اخیر</option>
        </select>
        {flt !== 'all' && <button className="btn sm ghost" onClick={() => setFlt('all')}><Icon name="x" />برداشتن فیلتر</button>}
        <span className="muted small">{fa(rows.length)} شاگرد</span>
      </div>

      {rows.length === 0 ? <div className="emptybox">شاگردی با این فیلتر نیست.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>شاگرد</th><th>صنف</th><th>سطح فعلی</th><th>روند سطح</th><th>حاضری</th><th>نشانه</th></tr></thead>
            <tbody>
              {rows.map(({ s, series, present, total }) => (
                <tr key={s.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <td><b>{s.full_name}</b><div className="muted small">معمولاً {MODE[s.attend_mode]}</div></td>
                  <td className="small">{className(s.class_id)}</td>
                  <td><LevelPill n={s.level} /></td>
                  <td><Spark points={series.map((x, i) => ({ x: i, y: x.level }))} /></td>
                  <td>{total ? <><b>{fa(pct(present, total))}٪</b> <span className="muted small">({fa(present)}/{fa(total)})</span></> : '—'}</td>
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
    </section>
  );
}

function Highlight({ color, icon, title, n, on, onClick, hint, children }) {
  return (
    <div className="tile" role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && onClick()}
      style={{ '--sc': color, fontSize: 14, padding: '14px 14px 12px', borderRadius: 16, cursor: 'pointer', outline: on ? `2px solid ${color}` : 'none' }}>
      <div className="tn"><Icon name={icon} size={24} style={{ color }} /><b style={{ fontSize: 32 }}>{fa(n)}</b></div>
      <div className="tt" style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
      {hint && <div className="muted small">{hint}</div>}
      {n > 0 && <div className="hl">{children}</div>}
    </div>
  );
}

function StudentHistory({ a, s, onClose }) {
  const ev = [...(a.evalsByStudent.get(s.id) || [])].reverse();
  return (
    <div className="card">
      <div className="row sp">
        <h3>{s.full_name} — همهٔ ارزیابی‌ها</h3>
        <button className="iconbtn" aria-label="بستن" onClick={onClose}><Icon name="x" /></button>
      </div>
      {s.level === 5 && (s.mentor_count != null || s.mentor_link) && (
        <p className="small" style={{ margin: 0 }}>مربی: {s.mentor_count != null ? `${fa(s.mentor_count)} شاگرد` : ''}{s.mentor_link && <> · <a href={s.mentor_link} target="_blank" rel="noopener noreferrer">لینک گروه</a></>}</p>
      )}
      {ev.length === 0 ? <p className="muted">هنوز ارزیابی‌ای ثبت نشده.</p> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>تاریخ</th><th>هفته</th><th>حاضری</th><th>سطح</th><th>علاقه</th><th>یادداشت استاد</th></tr></thead>
            <tbody>
              {ev.map((e) => (
                <tr key={e.session_id}>
                  <td className="small">{dayLabel(e.session_date)}</td>
                  <td className="small muted">{weekLabel(e.week_start)}</td>
                  <td>{e.attendance === 'absent' ? <span style={{ color: 'var(--danger)' }}>غایب</span> : MODE[e.attendance]}</td>
                  <td>{e.level ? <LevelPill n={e.level} /> : '—'}</td>
                  <td>{e.interested == null ? '—' : e.interested ? 'بله' : 'نه'}</td>
                  <td className="small">{e.note || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
