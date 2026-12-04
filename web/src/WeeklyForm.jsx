import { useEffect, useMemo, useState } from 'react';
import { sb } from './supabase.js';
import { ATT, CloseButton, Icon, LEVELS, MODE, dayLabel, fa } from './ui.jsx';
import { Denied } from './Denied.jsx';
import LessonPicker from './LessonPicker.jsx';

// Teacher's weekly evaluation for one class day. Everything is a tap;
// values start from the student's usual attendance and current level.
export default function WeeklyForm({ token }) {
  const [state, setState] = useState({ loading: true });
  const [rows, setRows] = useState({});
  const [cls, setCls] = useState({ lesson: '', rating: null, problems: [], problem_note: '' });
  const [noteOpen, setNoteOpen] = useState({});
  const [bad, setBad] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let alive = true;
    sb.rpc('w_get_form', { p_token: token }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) return setState({ denied: true });
      const r = {};
      for (const s of data.students) {
        const e = s.eval;
        r[s.id] = e
          ? { attendance: e.attendance, level: e.level ?? s.level ?? null, interested: e.interested ?? true, note: e.note ?? '' }
          : { attendance: s.attend_mode, level: s.level ?? null, interested: true, note: '' };
      }
      setRows(r);
      if (data.answer) {
        setCls({ lesson: data.answer.lesson ?? '', rating: data.answer.rating, problems: data.answer.problems ?? [], problem_note: data.answer.problem_note ?? '' });
      }
      setState({ f: data });
    });
    return () => { alive = false; };
  }, [token]);

  const f = state.f;
  const counts = useMemo(() => {
    const c = { in_person: 0, online: 0, absent: 0 };
    for (const r of Object.values(rows)) c[r.attendance]++;
    return c;
  }, [rows]);

  if (state.loading) return <div className="denied">در حال بارگذاری…</div>;
  if (state.denied) return <Denied />;

  if (done) {
    return (
      <div className="center-page">
        <div className="cover-card">
          <div className="orb" />
          <div className="bigicon"><Icon name="check" sw={2.6} /></div>
          <h1 className="glowtxt">ثبت شد</h1>
          <p className="muted" style={{ margin: 0 }}>
            ارزیابی {f.class.name} برای {dayLabel(f.session_date)} ثبت شد. سپاس از زحمت‌تان.
            {done.late && ' (بعد از مهلت ثبت شد.)'}
          </p>
          <p className="muted small" style={{ margin: 0 }}>تا چند روز می‌توانید با همین لینک آن را ویرایش کنید.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <CloseButton />
            <button className="btn ghost" onClick={() => setDone(null)}>ویرایش</button>
          </div>
          <div className="qblock" style={{ textAlign: 'center', alignItems: 'center' }}>
            <h3>آیا صنف جدیدی شروع کرده‌اید؟</h3>
            <button className="btn" onClick={() => { location.hash = '#r=' + token; window.scrollTo({ top: 0 }); }}><Icon name="plus" />بلی، ثبت صنف جدید</button>
          </div>
        </div>
      </div>
    );
  }

  const set = (id, patch) => { setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } })); setBad(null); };
  const allPresent = () => setRows((r) => Object.fromEntries(f.students.map((s) => [s.id, { ...r[s.id], attendance: r[s.id].attendance === 'absent' ? s.attend_mode : r[s.id].attendance }])));

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    for (const s of f.students) {
      const r = rows[s.id];
      if (r.attendance !== 'absent' && !r.level) {
        setBad(s.id);
        document.getElementById('st-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return setErr(`سطح «${s.name}» را انتخاب کنید.`);
      }
    }
    if (!cls.rating) {
      setBad('rating');
      document.getElementById('cls-rating')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return setErr('به صنف امروز یک نمره (۱ تا ۵) بدهید.');
    }
    const evals = f.students.map((s) => {
      const r = rows[s.id];
      return r.attendance === 'absent'
        ? { student_id: s.id, attendance: 'absent', note: r.note || null }
        : { student_id: s.id, attendance: r.attendance, level: r.level, interested: r.interested, note: r.note || null };
    });
    setBusy(true);
    const { data, error } = await sb.rpc('w_submit_form', {
      p_token: token,
      p_class: { lesson: cls.lesson || null, rating: cls.rating, problems: cls.problems, problem_note: cls.problems.length ? cls.problem_note || null : null },
      p_evals: evals,
    });
    setBusy(false);
    if (error) {
      if (/denied/.test(error.message)) return setState({ denied: true });
      const m = error.message.match(/(?:required|invalid):([0-9a-f-]{36})/);
      if (m) {
        setBad(m[1]);
        document.getElementById('st-' + m[1])?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return setErr('چیزی ناقص یا نادرست است؛ لطفاً بخش مشخص‌شده را بررسی کنید.');
    }
    setDone(data || {});
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="app wform">
      <form className="panel tform" onSubmit={submit} noValidate>
        <div className="corner" />
        <div>
          <div className="kicker">ارزیابی هفته‌وار</div>
          <h1 className="ptitle">{f.class.name}</h1>
          <p className="plead">{dayLabel(f.session_date)} · صنف {MODE[f.class.mode]}{f.teacher_name ? ` · ${f.teacher_name}` : ''}</p>
        </div>
        {f.late && <div className="banner">مهلت این ارزیابی گذشته است، ولی هنوز می‌توانید ثبتش کنید.</div>}
        {f.submitted_at && <div className="banner">این ارزیابی قبلاً ثبت شده؛ تغییرات شما جایگزین می‌شود.</div>}

        <div className="row sp small">
          <span className="muted">
            {fa(f.students.length)} شاگرد · <b style={{ color: 'var(--ok)' }}>{fa(counts.in_person)}</b> حضوری · <b style={{ color: 'var(--on)' }}>{fa(counts.online)}</b> آنلاین · <b style={{ color: 'var(--danger)' }}>{fa(counts.absent)}</b> غایب
          </span>
          <button type="button" className="btn ghost sm" onClick={allPresent}>همه حاضر</button>
        </div>
        <p className="muted small" style={{ margin: '-8px 0 0' }}>همه‌چیز از قبل پر شده (حاضری معمول و سطح فعلی)؛ فقط آنچه این هفته فرق دارد را عوض کنید.</p>

        {f.students.length === 0 && <div className="emptybox">برای این صنف هنوز شاگردی ثبت نشده است.</div>}

        {f.students.map((s) => {
          const r = rows[s.id];
          const absent = r.attendance === 'absent';
          return (
            <div key={s.id} id={'st-' + s.id} className={'strow' + (bad === s.id ? ' bad' : '') + (absent ? ' absent' : '')}>
              <div className="sthead">
                <b>{s.name}</b>
                <button type="button" className={'iconbtn' + (r.note ? ' on' : '')} aria-label="یادداشت" title="یادداشت" onClick={() => setNoteOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}><Icon name="edit" /></button>
              </div>
              <div className="seg three" role="radiogroup" aria-label={'حاضری ' + s.name}>
                {Object.entries(ATT).map(([k, v]) => (
                  <button key={k} type="button" role="radio" aria-checked={r.attendance === k} className={r.attendance === k ? 'on' : ''} style={{ '--sc': v.color }} onClick={() => set(s.id, { attendance: k })}>{v.label}</button>
                ))}
              </div>
              {!absent && (
                <>
                  <div className="seg levels" role="radiogroup" aria-label={'سطح ' + s.name}>
                    {LEVELS.slice(1).map((l) => (
                      <button key={l.n} type="button" role="radio" aria-checked={r.level === l.n} title={l.label} className={r.level === l.n ? 'on' : ''} style={{ '--sc': l.color }} onClick={() => set(s.id, { level: l.n })}>
                        <span className="n">{fa(l.n)}</span><span className="t">{l.short}</span>
                      </button>
                    ))}
                  </div>
                  <div className="seg two" role="radiogroup" aria-label={'علاقه ' + s.name}>
                    <button type="button" role="radio" aria-checked={r.interested === true} className={r.interested === true ? 'on' : ''} style={{ '--sc': 'var(--ok)' }} onClick={() => set(s.id, { interested: true })}>علاقه‌مند</button>
                    <button type="button" role="radio" aria-checked={r.interested === false} className={r.interested === false ? 'on' : ''} style={{ '--sc': 'var(--sec-u)' }} onClick={() => set(s.id, { interested: false })}>بی‌علاقه</button>
                  </div>
                </>
              )}
              {(noteOpen[s.id] || r.note) && (
                <input className="input" maxLength={300} placeholder="یادداشت کوتاه (اختیاری)" value={r.note} onChange={(e) => set(s.id, { note: e.target.value })} />
              )}
            </div>
          );
        })}

        <div className="qblock" id="cls-rating" style={bad === 'rating' ? { borderColor: 'var(--danger)' } : undefined}>
          <h3>صنف امروز چطور بود؟ <span className="req">*</span></h3>
          <div className="seg five">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" className={cls.rating === n ? 'on' : ''} style={{ '--sc': n <= 2 ? 'var(--danger)' : n === 3 ? 'var(--sec-x)' : 'var(--ok)' }}
                aria-pressed={cls.rating === n} onClick={() => { setCls((c) => ({ ...c, rating: n })); setBad(null); }}>{fa(n)}</button>
            ))}
          </div>
          <div className="row sp muted small"><span>۱ = خیلی بد</span><span>۵ = عالی</span></div>
        </div>

        <div className="qblock">
          <h3>کدام درس را خواندید؟ <span className="muted small">(اختیاری)</span></h3>
          <LessonPicker value={cls.lesson} className={f.class.name} onChange={(v) => setCls((c) => ({ ...c, lesson: v }))} />
        </div>

        <div className="qblock">
          <h3>مشکلی بود؟ <span className="muted small">(اختیاری)</span></h3>
          <div className="chips">
            {f.problem_options.map((p) => {
              const on = cls.problems.includes(p);
              return (
                <button key={p} type="button" aria-pressed={on} className={'chip' + (on ? ' on' : '')}
                  onClick={() => setCls((c) => ({ ...c, problems: on ? c.problems.filter((x) => x !== p) : [...c.problems, p] }))}>{p}</button>
              );
            })}
          </div>
          {cls.problems.length > 0 && (
            <input className="input" maxLength={500} value={cls.problem_note} onChange={(e) => setCls((c) => ({ ...c, problem_note: e.target.value }))} placeholder="توضیح کوتاه (اختیاری)" />
          )}
        </div>

        {err && <p className="err" role="alert">{err}</p>}
        <div className="submitbar sticky">
          <button className="btn primary big" disabled={busy}><Icon name="send" />{busy ? 'در حال ثبت…' : f.submitted_at ? 'ثبت تغییرات' : 'ثبت ارزیابی'}</button>
        </div>
      </form>
    </div>
  );
}
