import { useEffect, useMemo, useState } from 'react';
import { sb } from './supabase.js';
import { CloseButton, Icon, LEVELS, fa, gdate } from './ui.jsx';
import { Denied, Offline, isOffline } from './Denied.jsx';
import LessonPicker from './LessonPicker.jsx';

const DAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const HOME = 'home';
const toNum = (v) => {
  const t = String(v ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  return t === '' ? null : Number(t);
};
const weekRange = (ws) => {
  const a = new Date(ws + 'T12:00:00Z');
  const b = new Date(a.getTime() + 6 * 864e5);
  return `${gdate(a, { tz: 'UTC' })} تا ${gdate(b, { tz: 'UTC' })}`;
};

// One link per teacher per week.
// Page 1: which classes (and the home lesson) were held this week.
// Then one page per ticked class: who was absent, which book and title; extras optional.
export default function ReportForm({ token }) {
  const [state, setState] = useState({ loading: true });
  const [held, setHeld] = useState({});      // classId | 'home' -> true/false
  const [ans, setAns] = useState({});        // classId -> { absent:[], lesson, rating, problems, problem_note, levels:{} , more }
  const [home, setHome] = useState({ title: '', students: '', days: [] });
  const [step, setStep] = useState(0);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let alive = true;
    sb.rpc('w_get_report', { p_token: token }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) return setState(isOffline(error) ? { offline: true } : { denied: true });
      const h = {};
      const a = {};
      for (const c of data.classes) {
        const x = c.answer;
        if (x && x.held != null) h[c.id] = x.held;
        const levels = {};
        for (const [sid, v] of Object.entries(x?.levels || {})) levels[sid] = v.level;
        a[c.id] = {
          absent: x?.absent || [], lesson: x?.lesson || '', rating: x?.rating ?? null,
          problems: x?.problems || [], problem_note: x?.problem_note || '', levels,
          more: !!(x && (x.rating != null || (x.problems || []).length || Object.keys(levels).length)),
        };
      }
      if (data.home?.held != null) h[HOME] = data.home.held;
      setHeld(h);
      setAns(a);
      setHome({
        title: data.home?.title || '',
        students: data.home?.students ?? (data.home_prev?.students ?? ''),
        days: DAYS.filter((d) => (data.home?.days || data.home_prev?.days || []).includes(d)),
      });
      setState({ f: data });
    });
    return () => { alive = false; };
  }, [token]);

  const f = state.f;
  // the pages after page 1, in order
  const pages = useMemo(() => {
    if (!f) return [];
    const p = f.classes.filter((c) => held[c.id]).map((c) => ({ kind: 'class', c }));
    if (held[HOME]) p.push({ kind: 'home' });
    p.push({ kind: 'end' });
    return p;
  }, [f, held]);

  if (state.loading) return <div className="denied">در حال بارگذاری…</div>;
  if (state.offline) return <Offline />;
  if (state.denied) return <Denied />;

  const go = (n) => { setErr(null); setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const setA = (id, patch) => setAns((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  if (done) {
    return (
      <div className="center-page">
        <div className="cover-card">
          <div className="orb" />
          <div className="bigicon"><Icon name="check" sw={2.6} /></div>
          <h1 className="glowtxt">ثبت شد</h1>
          <p className="muted" style={{ margin: 0 }}>گزارش هفتهٔ {weekRange(f.week_start)} ثبت شد. سپاس از زحمت‌تان.{done.late && ' (بعد از مهلت ثبت شد.)'}</p>
          <p className="muted small" style={{ margin: 0 }}>تا چند روز می‌توانید با همین لینک آن را ویرایش کنید.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <CloseButton />
            <button className="btn ghost" onClick={() => { setDone(null); go(0); }}>ویرایش</button>
          </div>
          <div className="qblock" style={{ textAlign: 'center', alignItems: 'center' }}>
            <h3>آیا صنف جدیدی شروع کرده‌اید؟</h3>
            <button className="btn" onClick={() => { location.hash = '#r=' + token; window.scrollTo({ top: 0 }); }}><Icon name="plus" />بلی، ثبت صنف جدید</button>
          </div>
        </div>
      </div>
    );
  }

  const total = pages.length + 1;
  const page = step === 0 ? null : pages[step - 1];

  function next() {
    if (page?.kind === 'class' && !ans[page.c.id].lesson) return setErr('کتاب و عنوان درس را انتخاب کنید.');
    if (page?.kind === 'home') {
      if (!home.title) return setErr('کتاب و عنوان درس منزل را انتخاب کنید.');
      const n = toNum(home.students);
      if (n == null || !Number.isInteger(n) || n < 0 || n > 1000) return setErr('تعداد شاگردان درس منزل را بنویسید.');
      if (!home.days.length) return setErr('روزهای درس منزل را انتخاب کنید.');
    }
    go(step + 1);
  }

  async function submit() {
    setErr(null);
    const p = {
      classes: f.classes.map((c) => {
        if (!held[c.id]) return { class_id: c.id, held: false };
        const a = ans[c.id];
        const absent = a.absent.filter((id) => c.students.some((s) => s.id === id));
        return {
          class_id: c.id, held: true, absent, lesson: a.lesson,
          rating: a.rating, problems: a.problems, problem_note: a.problems.length ? a.problem_note || null : null,
          levels: Object.entries(a.levels).filter(([sid, lv]) => lv && !absent.includes(sid)).map(([sid, lv]) => ({ student_id: sid, level: lv })),
        };
      }),
      home: held[HOME] ? { held: true, title: home.title, students: toNum(home.students), days: home.days } : { held: false },
    };
    setBusy(true);
    const { data, error } = await sb.rpc('w_submit_report', { p_token: token, p });
    setBusy(false);
    if (error) {
      if (/denied/.test(error.message)) return setState({ denied: true });
      const m = error.message.match(/required_lesson:([0-9a-f-]{36})/);
      if (m) {
        const i = pages.findIndex((x) => x.kind === 'class' && x.c.id === m[1]);
        if (i >= 0) { go(i + 1); return setErr('کتاب و عنوان درس را انتخاب کنید.'); }
      }
      return setErr('چیزی ناقص یا نادرست است؛ لطفاً دوباره بررسی کنید.');
    }
    setDone(data || {});
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="app wform">
      <div className="panel tform">
        <div className="corner" />
        <div>
          <div className="kicker">گزارش هفته‌وار</div>
          <h1 className="ptitle">{step === 0 ? 'این هفته' : page.kind === 'class' ? page.c.name : page.kind === 'home' ? 'درس منزل' : 'ثبت گزارش'}</h1>
          <p className="plead">{f.teacher_name ? `${f.teacher_name} · ` : ''}هفتهٔ {weekRange(f.week_start)}</p>
        </div>
        <div className="rsteps" aria-label={`مرحلهٔ ${fa(step + 1)} از ${fa(total)}`}>
          {Array.from({ length: total }, (_, i) => <span key={i} className={i < step ? 'done' : i === step ? 'on' : ''} />)}
          <b className="muted small">{fa(step + 1)} از {fa(total)}</b>
        </div>
        {f.late && step === 0 && <div className="banner">مهلت این گزارش گذشته است، ولی هنوز می‌توانید ثبتش کنید.</div>}
        {f.submitted_at && step === 0 && <div className="banner">این گزارش قبلاً ثبت شده؛ تغییرات شما جایگزین می‌شود.</div>}

        {step === 0 && (
          <div className="qblock">
            <h3>این هفته کدام صنف‌ها را درس دادید؟</h3>
            <p className="muted small" style={{ margin: 0 }}>روی صنف‌هایی بزنید که این هفته برگزار شد. صنفی که تیک نخورد «برگزار نشد» ثبت می‌شود.</p>
            <div className="picklist">
              {f.classes.map((c) => (
                <label key={c.id} className={'choice pickrow' + (held[c.id] ? ' on' : '')}>
                  <input type="checkbox" checked={!!held[c.id]} onChange={(e) => setHeld((h) => ({ ...h, [c.id]: e.target.checked }))} />
                  <span className="mark box" />
                  <span className="grow1"><b>{c.name}</b><span className="muted small"> · {fa(c.students.length)} شاگرد</span></span>
                </label>
              ))}
              <label className={'choice pickrow' + (held[HOME] ? ' on' : '')}>
                <input type="checkbox" checked={!!held[HOME]} onChange={(e) => setHeld((h) => ({ ...h, [HOME]: e.target.checked }))} />
                <span className="mark box" />
                <span className="grow1"><b>درس منزل</b><span className="muted small"> · درس با فامیل</span></span>
              </label>
            </div>
            {f.classes.length === 0 && <p className="muted small" style={{ margin: 0 }}>هنوز صنفی به نام شما ثبت نشده است. اگر صنف دارید، در آخر فرم «ثبت صنف جدید» را بزنید.</p>}
          </div>
        )}

        {page?.kind === 'class' && (() => {
          const c = page.c;
          const a = ans[c.id];
          const absent = new Set(a.absent);
          const present = c.students.filter((s) => !absent.has(s.id));
          return (
            <>
              <div className="qblock">
                <h3>کی غایب بود؟</h3>
                <p className="muted small" style={{ margin: 0 }}>همه حاضر حساب می‌شوند؛ فقط روی غایب‌ها بزنید.</p>
                {c.students.length === 0 ? <div className="emptybox">برای این صنف شاگردی ثبت نشده است.</div> : (
                  <div className="chips">
                    {c.students.map((s) => {
                      const on = absent.has(s.id);
                      return (
                        <button key={s.id} type="button" aria-pressed={on} className={'chip' + (on ? ' absent' : '')}
                          onClick={() => setA(c.id, { absent: on ? a.absent.filter((x) => x !== s.id) : [...a.absent, s.id] })}>
                          {on && <Icon name="x" size={14} />}{s.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="muted small">{fa(present.length)} حاضر · <span style={{ color: 'var(--danger)' }}>{fa(absent.size)} غایب</span></div>
              </div>

              <div className="qblock">
                <h3>کدام درس را خواندید؟ <span className="req">*</span></h3>
                <LessonPicker key={c.id} idp={'c' + c.id.slice(0, 6)} value={a.lesson} className={c.name} onChange={(v) => { setA(c.id, { lesson: v }); setErr(null); }} />
              </div>

              {!a.more ? (
                <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setA(c.id, { more: true })}>
                  <Icon name="plus" />نظر بیشتر <span className="muted small">(اختیاری: نمره، مشکلات، سطح شاگردان)</span>
                </button>
              ) : (
                <div className="qblock follow">
                  <div className="row sp"><h3>نظر بیشتر <span className="muted small">(اختیاری)</span></h3>
                    <button type="button" className="btn ghost sm" onClick={() => setA(c.id, { more: false, rating: null, problems: [], problem_note: '', levels: {} })}>بستن</button></div>
                  <div className="muted small">صنف این هفته چطور بود؟</div>
                  <div className="seg five">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" className={a.rating === n ? 'on' : ''} aria-pressed={a.rating === n}
                        style={{ '--sc': n <= 2 ? 'var(--danger)' : n === 3 ? 'var(--sec-x)' : 'var(--ok)' }}
                        onClick={() => setA(c.id, { rating: a.rating === n ? null : n })}>{fa(n)}</button>
                    ))}
                  </div>
                  <div className="muted small">مشکلی بود؟</div>
                  <div className="chips">
                    {f.problem_options.map((p) => {
                      const on = a.problems.includes(p);
                      return <button key={p} type="button" aria-pressed={on} className={'chip' + (on ? ' on' : '')} onClick={() => setA(c.id, { problems: on ? a.problems.filter((x) => x !== p) : [...a.problems, p] })}>{p}</button>;
                    })}
                  </div>
                  {a.problems.length > 0 && <input className="input" maxLength={500} placeholder="توضیح کوتاه (اختیاری)" value={a.problem_note} onChange={(e) => setA(c.id, { problem_note: e.target.value })} />}
                  {present.length > 0 && (
                    <>
                      <div className="muted small">سطح شاگردان (هر کدام را که خواستید)</div>
                      <div className="lvlist">
                        {present.map((s) => (
                          <label key={s.id} className="lvline">
                            <span>{s.name}</span>
                            <select className="select" value={a.levels[s.id] || ''} onChange={(e) => setA(c.id, { levels: { ...a.levels, [s.id]: Number(e.target.value) || null } })}>
                              <option value="">—</option>
                              {LEVELS.slice(1).map((l) => <option key={l.n} value={l.n}>{fa(l.n)}. {l.short}</option>)}
                            </select>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          );
        })()}

        {page?.kind === 'home' && (
          <>
            <div className="qblock">
              <h3>کدام درس را با فامیل خواندید؟ <span className="req">*</span></h3>
              <LessonPicker key="home" idp="h" value={home.title} onChange={(v) => { setHome((x) => ({ ...x, title: v })); setErr(null); }} />
            </div>
            <div className="qblock">
              <h3>چند شاگرد در درس منزل دارید؟ <span className="req">*</span></h3>
              <input className="input" inputMode="numeric" style={{ maxWidth: 160 }} placeholder="مثلاً ۱۲" value={home.students}
                onChange={(e) => { const v = e.target.value.replace(/[^0-9۰-۹٠-٩]/g, '').slice(0, 4); setHome((x) => ({ ...x, students: v })); setErr(null); }} />
            </div>
            <div className="qblock">
              <h3>درس منزل در کدام روزها است؟ <span className="req">*</span></h3>
              <div className="chips">
                {DAYS.map((d) => {
                  const on = home.days.includes(d);
                  return <button key={d} type="button" aria-pressed={on} className={'chip' + (on ? ' on' : '')}
                    onClick={() => { setHome((x) => ({ ...x, days: on ? x.days.filter((y) => y !== d) : DAYS.filter((y) => y === d || x.days.includes(y)) })); setErr(null); }}>{d}</button>;
                })}
              </div>
            </div>
          </>
        )}

        {page?.kind === 'end' && (
          <div className="qblock">
            <h3>خلاصهٔ این هفته</h3>
            <div className="sumlist">
              {f.classes.map((c) => {
                const a = ans[c.id];
                return (
                  <div key={c.id} className="sumrow">
                    <b>{c.name}</b>
                    {held[c.id]
                      ? <><span className="small">{a.lesson}</span><span className="small" style={{ color: a.absent.length ? 'var(--danger)' : 'var(--ok)' }}>{a.absent.length ? `${fa(a.absent.length)} غایب` : 'همه حاضر'}</span></>
                      : <span className="muted small">برگزار نشد</span>}
                  </div>
                );
              })}
              <div className="sumrow"><b>درس منزل</b>{held[HOME] ? <><span className="small">{home.title}</span><span className="small">{fa(toNum(home.students))} شاگرد · {home.days.join('، ')}</span></> : <span className="muted small">نداشتم</span>}</div>
            </div>
          </div>
        )}

        {err && <p className="err" role="alert">{err}</p>}
        <div className="row sp">
          {step > 0 ? <button type="button" className="btn ghost" onClick={() => go(step - 1)}>→ قبلی</button> : <span />}
          {page?.kind === 'end'
            ? <button type="button" className="btn primary big" disabled={busy} onClick={submit}><Icon name="send" />{busy ? 'در حال ثبت…' : f.submitted_at ? 'ثبت تغییرات' : 'ثبت گزارش'}</button>
            : <button type="button" className="btn primary big" onClick={next}>
                {step === 0 ? 'بعدی' : pages[step]?.kind === 'class' ? 'صنف بعدی' : 'بعدی'} ←
              </button>}
        </div>
      </div>
    </div>
  );
}
