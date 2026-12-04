import { useEffect, useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { Sheet, fa, fdate, pct } from '../ui.jsx';

// Read-only view of the data from the earlier version of the app.
export default function Archive() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    (async () => {
      const tables = ['courses', 'profiles', 'students', 'weekly_reports', 'exams', 'attendance', 'seminars'];
      const res = await Promise.all(tables.map((t) => sb.from(t).select('*').limit(5000)));
      const bad = res.find((r) => r.error);
      if (bad) return setErr(bad.error.message);
      setD(Object.fromEntries(tables.map((t, i) => [t, res[i].data || []])));
    })();
  }, []);

  const courses = useMemo(() => {
    if (!d) return [];
    const name = new Map(d.profiles.map((p) => [p.id, p.full_name || p.email]));
    return d.courses.map((co) => ({
      ...co,
      teacher: name.get(co.teacher_id) || '—',
      students: d.students.filter((s) => s.course_id === co.id),
      reports: d.weekly_reports.filter((w) => w.course_id === co.id).sort((a, b) => (b.week_number ?? 0) - (a.week_number ?? 0)),
      exams: d.exams.filter((e) => e.course_id === co.id),
      att: d.attendance.filter((a) => a.course_id === co.id),
    })).filter((co) => !filter || `${co.book} ${co.class_name ?? ''} ${co.teacher}`.includes(filter));
  }, [d, filter]);

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">آرشیو</div>
          <h1 className="ptitle">داده‌های نسخهٔ قبلی</h1>
          <p className="plead">فقط خواندنی — صنف‌ها، شاگردان، گزارش‌های هفته‌وار، امتحان‌ها و حاضری. فقط شما و معاون این‌ها را می‌بینید.</p>
        </div>
        {d && <input className="input" style={{ maxWidth: 240 }} placeholder="جستجو: کتاب، صنف، استاد" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      </div>
      {err && <div className="banner">خطا در خواندن آرشیو: {err}</div>}
      {!d && !err && <p className="muted">در حال بارگذاری…</p>}
      {d && (
        <>
          <div className="secstats" style={{ fontSize: 14 }}>
            <span><b>{fa(d.courses.length)}</b> صنف</span>
            <span><b>{fa(d.students.length)}</b> شاگرد</span>
            <span><b>{fa(d.weekly_reports.length)}</b> گزارش هفته‌وار</span>
            <span><b>{fa(d.exams.length)}</b> امتحان</span>
            <span><b>{fa(d.seminars.length)}</b> سمینار</span>
          </div>
          {courses.length === 0 ? <div className="emptybox">چیزی پیدا نشد.</div> : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>کتاب</th><th>صنف</th><th>استاد</th><th>شاگردان</th><th>گزارش‌ها</th><th>امتحان</th><th>شروع</th></tr></thead>
                <tbody>
                  {courses.map((co) => (
                    <tr key={co.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(co)}>
                      <td><b>{co.book}</b></td><td>{co.class_name || '—'}</td><td>{co.teacher}</td>
                      <td>{fa(co.students.length)}</td><td>{fa(co.reports.length)}</td><td>{fa(co.exams.length)}</td>
                      <td className="muted small">{fdate(co.start_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {d.seminars.length > 0 && (
            <div className="card">
              <h3>سمینارها</h3>
              {d.seminars.map((s) => <div key={s.id} className="small">{fdate(s.seminar_date)} — <b>{s.title}</b>{s.presenter ? ` · ${s.presenter}` : ''}</div>)}
            </div>
          )}
        </>
      )}
      {open && <CourseSheet co={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function CourseSheet({ co, onClose }) {
  const present = co.att.filter((a) => a.present).length;
  return (
    <Sheet onClose={onClose} wide label={co.book}>
      <div className="dhead" style={{ '--sc': 'var(--gold)' }}>
        <h3>{co.book}{co.class_name ? ` · ${co.class_name}` : ''}</h3>
        <div className="muted small">استاد: {co.teacher} · شروع: {fdate(co.start_date)}</div>
      </div>
      <div className="dgrid">
        <div className="dbox"><span className="k">شاگردان</span><span className="val big">{fa(co.students.length)}</span></div>
        <div className="dbox"><span className="k">حاضری ثبت‌شده</span><span className="val big">{co.att.length ? fa(pct(present, co.att.length)) + '٪' : '—'}</span></div>
      </div>
      {co.students.length > 0 && <div className="card"><h3>شاگردان</h3><div className="tags">{co.students.map((s) => <span key={s.id} className="pill" style={{ '--pc': 'var(--gold)' }}>{s.full_name}</span>)}</div></div>}
      {co.reports.length > 0 && (
        <div className="card"><h3>گزارش‌های هفته‌وار</h3>
          {co.reports.map((w) => <div key={w.id} className="small">هفتهٔ {fa(w.week_number)} — {w.lesson_title || '—'}{w.student_attendance_percentage != null ? ` · حاضری ${fa(w.student_attendance_percentage)}` : ''}</div>)}
        </div>
      )}
      {co.exams.length > 0 && (
        <div className="card"><h3>امتحان‌ها</h3>
          {co.exams.map((e) => <div key={e.id} className="small">{fdate(e.exam_date)} — {e.title || 'امتحان'}</div>)}
        </div>
      )}
      <div className="actions"><span /><button className="btn" onClick={onClose}>بستن</button></div>
    </Sheet>
  );
}
