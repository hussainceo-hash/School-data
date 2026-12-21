import { useEffect, useMemo, useState } from 'react';
import { sb } from './supabase.js';
import { ATT, CloseButton, Icon, LevelPill, LEVELS, MODE, dayLabel, fa } from './ui.jsx';
import { Denied, Offline, isOffline } from './Denied.jsx';
import LessonPicker from './LessonPicker.jsx';

const DAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const toNum = (v) => {
  const t = String(v ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  return t === '' ? null : Number(t);
};

// Teacher's weekly evaluation for one class day. Everything is a tap;
// values start from the student's usual attendance and current level.
export default function WeeklyForm({ token }) {
  const [state, setState] = useState({ loading: true });
  const [rows, setRows] = useState({});
  const [cls, setCls] = useState({ lesson: '', rating: null, problems: [], problem_note: '', home_lesson: null, home_lesson_title: '', home_students: '', home_days: [] });
  const [picking, setPicking] = useState(null); // شاگردی که سطحش در حال گزارش است، یا 'choose'
  const [bad, setBad] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let alive = true;
    sb.rpc('w_get_form', { p_token: token }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) return setState(isOffline(error) ? { offline: true } : { denied: true });
      const r = {};
      for (const s of data.students) {
        const e = s.eval;
        // سطح اختیاری است: فقط آنچه استاد در همین جلسه گزارش داده پر می‌شود
        r[s.id] = e
          ? { attendance: e.attendance, level: e.level ?? null, interested: e.interested ?? null, note: e.note ?? '' }
          : { attendance: s.attend_mode, level: null, interested: null, note: '' };
      }
      setRows(r);
      if (data.answer) {
        setCls({ lesson: data.answer.lesson ?? '', rating: data.answer.rating, problems: data.answer.problems ?? [], problem_note: data.answer.problem_note ?? '', home_lesson: data.answer.home_lesson ?? null, home_lesson_title: data.answer.home_lesson_title ?? '', home_students: data.answer.home_students ?? '', home_days: DAYS.filter((d) => (data.answer.home_days ?? []).includes(d)) });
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
  if (state.offline) return <Offline />;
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
    if (!cls.rating) {
      setBad('rating');
      document.getElementById('cls-rating')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return setErr('به صنف امروز یک نمره (۱ تا ۵) بدهید.');
    }
    const evals = f.students.map((s) => {
      const r = rows[s.id];
      return r.attendance === 'absent'
        ? { student_id: s.id, attendance: 'absent', note: r.note || null }
        : { student_id: s.id, attendance: r.attendance, level: r.level ?? null, interested: r.interested ?? null, note: r.note || null };
    });
    setBusy(true);
    const p_class = { lesson: cls.lesson || null, rating: cls.rating, problems: cls.problems, problem_note: cls.problems.length ? cls.problem_note || null : null,
      home_lesson: cls.home_lesson, home_lesson_title: cls.home_lesson ? cls.home_lesson_title || null : null,
      home_students: cls.home_lesson ? toNum(cls.home_students) : null,
      home_days: cls.home_lesson && cls.home_days.length ? cls.home_days : null };
    let { data, error } = await sb.rpc('w_submit_form', { p_token: token, p_class, p_evals: evals });
    // پایگاه داده‌ی قدیمی (پیش از فایل ۰۶) سطح را برای همه‌ی حاضران می‌خواهد:
    // بی‌صدا دوباره می‌فرستیم و برای شاگردانی که استاد سطح نداده، همان سطح قبلی‌شان را می‌گذاریم (مثل نسخه‌ی قبل)
    if (error && /required:[0-9a-f-]{36}/.test(error.message)) {
      const prev = new Map(f.students.map((s) => [s.id, s.level]));
      const evals2 = evals.map((e) => (e.attendance !== 'absent' && e.level == null && prev.get(e.student_id)
        ? { ...e, level: prev.get(e.student_id), interested: e.interested ?? true }
        : e));
      ({ data, error } = await sb.rpc('w_submit_form', { p_token: token, p_class, p_evals: evals2 }));
    }
    setBusy(false);
    if (error) {
      if (/denied/.test(error.message)) return setState({ denied: true });
      const m = error.message.match(/(required|invalid):([0-9a-f-]{36})/);
      if (m) {
        setBad(m[2]);
        // پایگاه داده‌ی قدیمی (پیش از فایل ۰۶) هنوز سطح را برای همه‌ی حاضران می‌خواهد
        if (m[1] === 'required' && !rows[m[2]]?.level) {
          setPicking(m[2]);
          const st = f.students.find((x) => x.id === m[2]);
          document.getElementById('levels')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return setErr(`«${st?.name || ''}» هنوز هیچ سطحی ندارد؛ فعلاً یک بار سطحش را انتخاب کنید.`);
        }
        document.getElementById('st-' + m[2])?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

        <div className="classhead">
          <span className="muted small">حاضری شاگردانِ صنف</span>
          <b>{f.class.name}</b>
          <span className="muted small">فقط شاگردان همین صنف اینجا هستند. هر صنف شما لینک جداگانهٔ خودش را دارد.</span>
        </div>
        <div className="row sp small">
          <span className="muted">
            {fa(f.students.length)} شاگرد · <b style={{ color: 'var(--ok)' }}>{fa(counts.in_person)}</b> حضوری · <b style={{ color: 'var(--on)' }}>{fa(counts.online)}</b> آنلاین · <b style={{ color: 'var(--danger)' }}>{fa(counts.absent)}</b> غایب
          </span>
          <button type="button" className="btn ghost sm" onClick={allPresent}>همه حاضر</button>
        </div>
        <p className="muted small" style={{ margin: '-8px 0 0' }}>حاضری از قبل پر شده (حاضری معمول هر شاگرد)؛ فقط غایب‌ها یا تغییرها را بزنید.</p>

        {f.students.length === 0 && <div className="emptybox">برای این صنف هنوز شاگردی ثبت نشده است.</div>}

        {/* ۱) حاضری: برای همه، ساده و سریع */}
        <div className="attlist">
          {f.students.map((s) => {
            const r = rows[s.id];
            return (
              <div key={s.id} id={'st-' + s.id} className={'attrow' + (bad === s.id ? ' bad' : '') + (r.attendance === 'absent' ? ' absent' : '')}>
                <b className="nm">{s.name}</b>
                <div className="seg three" role="radiogroup" aria-label={'حاضری ' + s.name}>
                  {Object.entries(ATT).map(([k, v]) => (
                    <button key={k} type="button" role="radio" aria-checked={r.attendance === k} className={r.attendance === k ? 'on' : ''} style={{ '--sc': v.color }}
                      onClick={() => set(s.id, k === 'absent' ? { attendance: k, level: null, interested: null } : { attendance: k })}>{v.label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* ۲) سطح شاگردان: اختیاری؛ استاد شاگرد را انتخاب می‌کند، بعد سطحش را */}
        {f.students.length > 0 && (
          <div className="qblock" id="levels">
            <h3>سطح شاگردان <span className="muted small">(اختیاری)</span></h3>
            <p className="muted small" style={{ margin: 0 }}>اگر خواستید سطح یک یا چند شاگرد را گزارش دهید: اول شاگرد را انتخاب کنید، بعد سطحش را.</p>

            {f.students.filter((s) => rows[s.id].level && rows[s.id].attendance !== 'absent' && picking !== s.id).map((s) => {
              const r = rows[s.id];
              return (
                <div key={s.id} className="lvrow">
                  <b>{s.name}</b>
                  <LevelPill n={r.level} />
                  {r.interested != null && <span className="pill" style={{ '--pc': r.interested ? 'var(--ok)' : 'var(--sec-u)' }}>{r.interested ? 'علاقه‌مند' : 'بی‌علاقه'}</span>}
                  <span className="grow1" />
                  <button type="button" className="iconbtn" aria-label={'ویرایش سطح ' + s.name} onClick={() => setPicking(s.id)}><Icon name="edit" /></button>
                  <button type="button" className="iconbtn danger" aria-label={'حذف سطح ' + s.name} onClick={() => set(s.id, { level: null, interested: null, note: '' })}><Icon name="x" /></button>
                </div>
              );
            })}

            {picking === 'choose' && (
              <div className="lvpick">
                <div className="small muted">کدام شاگرد؟</div>
                <div className="chips">
                  {f.students.filter((s) => rows[s.id].attendance !== 'absent' && !rows[s.id].level).map((s) => (
                    <button key={s.id} type="button" className="chip" onClick={() => setPicking(s.id)}>
                      {s.name}{s.level ? <span className="muted small"> · فعلاً {fa(s.level)}</span> : null}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPicking(null)}>انصراف</button>
              </div>
            )}

            {picking && picking !== 'choose' && (() => {
              const s = f.students.find((x) => x.id === picking);
              if (!s) return null;
              const r = rows[s.id];
              return (
                <div className={'lvpick' + (bad === s.id ? ' bad' : '')}>
                  <div className="row sp"><b style={{ fontSize: 17 }}>{s.name}</b>{s.level ? <span className="muted small">سطح قبلی: {fa(s.level)}</span> : null}</div>
                  <div className="seg levels" role="radiogroup" aria-label={'سطح ' + s.name}>
                    {LEVELS.slice(1).map((l) => (
                      <button key={l.n} type="button" role="radio" aria-checked={r.level === l.n} title={l.label} className={r.level === l.n ? 'on' : ''} style={{ '--sc': l.color }}
                        onClick={() => set(s.id, { level: l.n, interested: r.interested ?? true })}>
                        <span className="n">{fa(l.n)}</span><span className="t">{l.short}</span>
                      </button>
                    ))}
                  </div>
                  {r.level && <div className="muted small">{LEVELS[r.level].label}</div>}
                  <div className="seg two" role="radiogroup" aria-label={'علاقه ' + s.name}>
                    <button type="button" role="radio" aria-checked={r.interested === true} className={r.interested === true ? 'on' : ''} style={{ '--sc': 'var(--ok)' }} onClick={() => set(s.id, { interested: true })}>علاقه‌مند</button>
                    <button type="button" role="radio" aria-checked={r.interested === false} className={r.interested === false ? 'on' : ''} style={{ '--sc': 'var(--sec-u)' }} onClick={() => set(s.id, { interested: false })}>بی‌علاقه</button>
                  </div>
                  <input className="input" maxLength={300} placeholder="یادداشت کوتاه (اختیاری)" value={r.note} onChange={(e) => set(s.id, { note: e.target.value })} />
                  <div className="row">
                    <button type="button" className="btn primary sm" disabled={!r.level} onClick={() => setPicking(null)}><Icon name="check" />تمام</button>
                    <button type="button" className="btn ghost sm" onClick={() => { set(s.id, { level: null, interested: null, note: '' }); setPicking(null); }}>انصراف</button>
                  </div>
                </div>
              );
            })()}

            {!picking && f.students.some((s) => rows[s.id].attendance !== 'absent' && !rows[s.id].level) && (
              <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPicking('choose')}><Icon name="plus" />گزارش سطح یک شاگرد</button>
            )}
          </div>
        )}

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

        <div className="qblock" id="cls-home">
          <h3>این هفته درس با فامیل داشتید؟ <span className="muted small">(اختیاری)</span></h3>
          <div className="seg two" role="radiogroup" aria-label="درس با فامیل">
            {[[true, 'بلی'], [false, 'نخیر']].map(([v, t]) => (
              <button key={t} type="button" role="radio" aria-checked={cls.home_lesson === v} className={cls.home_lesson === v ? 'on' : ''}
                style={{ '--sc': v ? 'var(--ok)' : 'var(--sec-u)' }}
                onClick={() => setCls((c) => {
                  const next = { ...c, home_lesson: c.home_lesson === v ? null : v };
                  // «بلی» for the first time: start from last time's students and days
                  if (next.home_lesson === true && c.home_students === '' && !c.home_days.length && f.home_prev) {
                    next.home_students = f.home_prev.students ?? '';
                    next.home_days = f.home_prev.days ?? [];
                  }
                  return next;
                })}>{t}</button>
            ))}
          </div>
          {cls.home_lesson === true && (
            <>
              <div className="homestep">
                <div className="muted small">کدام درس را با فامیل خواندید؟</div>
                <LessonPicker idp="h" value={cls.home_lesson_title} className={f.class.name} onChange={(v) => setCls((c) => ({ ...c, home_lesson_title: v }))} />
              </div>
              <div className="homestep">
                <div className="muted small">چند شاگرد در درس منزل دارید؟</div>
                <input className="input" inputMode="numeric" style={{ maxWidth: 160 }} placeholder="مثلاً ۱۲" value={cls.home_students}
                  onChange={(e) => { const v = e.target.value.replace(/[^0-9۰-۹٠-٩]/g, '').slice(0, 4); setCls((c) => ({ ...c, home_students: v })); }} />
              </div>
              {cls.home_students !== '' && (
                <div className="homestep">
                  <div className="muted small">درس منزل در کدام روزها است؟</div>
                  <div className="chips">
                    {DAYS.map((d) => {
                      const on = cls.home_days.includes(d);
                      return (
                        <button key={d} type="button" aria-pressed={on} className={'chip' + (on ? ' on' : '')}
                          onClick={() => setCls((c) => ({ ...c, home_days: on ? c.home_days.filter((x) => x !== d) : DAYS.filter((x) => x === d || c.home_days.includes(x)) }))}>{d}</button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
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
