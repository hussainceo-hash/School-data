import { useEffect, useState } from 'react';
import { sb } from './supabase.js';
import { CloseButton, DAYS, Icon, LEVELS, MODE, fa } from './ui.jsx';
import { Denied, Offline, isOffline } from './Denied.jsx';

// A teacher registers a new class with its students. It waits for an admin's approval.
const blank = () => ({ name: '', mode: null, days: [], students: [] });
const newStudent = (mode) => ({ key: crypto.randomUUID(), name: '', attend_mode: mode === 'online' ? 'online' : 'in_person', level: null });

export default function RegisterForm({ token }) {
  const [state, setState] = useState({ loading: true });
  const [v, setV] = useState(blank);
  const [bulk, setBulk] = useState(null);
  const [err, setErr] = useState(null);
  const [bad, setBad] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  async function load() {
    const { data, error } = await sb.rpc('w_reg_get', { p_token: token });
    if (error || !data) return setState(isOffline(error) ? { offline: true } : { denied: true });
    setState({ f: data });
  }
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state.loading) return <div className="denied">در حال بارگذاری…</div>;
  if (state.offline) return <Offline />;
  if (state.denied) return <Denied />;
  const f = state.f;

  if (done) {
    return (
      <div className="center-page">
        <div className="cover-card">
          <div className="orb" />
          <div className="bigicon"><Icon name="check" sw={2.6} /></div>
          <h1 className="glowtxt">ثبت شد</h1>
          <p className="muted" style={{ margin: 0 }}>
            صنف «{done.name}» با {fa(done.students)} شاگرد ثبت شد. بعد از تأیید مدیر، روزهای صنف لینک ارزیابی برایتان ایمیل می‌شود.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <CloseButton />
            <button className="btn ghost" onClick={() => { setDone(null); setV(blank()); load(); window.scrollTo({ top: 0 }); }}>
              <Icon name="plus" />ثبت صنف دیگر
            </button>
          </div>
        </div>
      </div>
    );
  }

  const set = (p) => { setV((x) => ({ ...x, ...p })); setBad(null); setErr(null); };
  const toggleDay = (d) => {
    const has = v.days.includes(d);
    if (!has && v.days.length >= 2) return;
    set({ days: has ? v.days.filter((x) => x !== d) : [...v.days, d].sort() });
  };
  const updSt = (key, p) => set({ students: v.students.map((s) => (s.key === key ? { ...s, ...p } : s)) });
  const addNames = (names) => set({ students: [...v.students, ...names.map((n) => ({ ...newStudent(v.mode), name: n }))] });

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    const go = (id, msg) => { setBad(id); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setErr(msg); };
    if (!v.name.trim()) return go('r-name', 'نام صنف را بنویسید.');
    if (!v.mode) return go('r-mode', 'حضوری یا آنلاین بودن صنف را انتخاب کنید.');
    if (!v.days.length) return go('r-days', 'روز (یا دو روز) صنف را انتخاب کنید.');
    const students = v.students.filter((s) => s.name.trim());
    if (!students.length) return go('r-students', 'دست‌کم یک شاگرد اضافه کنید.');
    setBusy(true);
    const { data, error } = await sb.rpc('w_reg_submit', {
      p_token: token,
      p_class: {
        name: v.name.trim(), mode: v.mode, days: v.days,
        students: students.map((s) => ({ name: s.name.trim().slice(0, 120), attend_mode: s.attend_mode, level: s.level })),
      },
    });
    setBusy(false);
    if (error) {
      if (/denied/.test(error.message)) return setState({ denied: true });
      if (/too_many/.test(error.message)) return setErr('چند صنف شما هنوز در انتظار تأیید است. لطفاً صبر کنید تا مدیر آن‌ها را تأیید کند.');
      return setErr('چیزی ناقص یا نادرست است؛ لطفاً فرم را بررسی کنید.');
    }
    setDone({ name: v.name.trim(), students: data?.students ?? students.length });
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="app wform">
      <form className="panel tform" onSubmit={submit} noValidate>
        <div className="corner" />
        <div>
          <div className="kicker">ثبت صنف جدید</div>
          <h1 className="ptitle">سلام {f.teacher_name}</h1>
          <p className="plead">صنف تازه‌تان را اینجا ثبت کنید. اگر چند صنف دارید، هر کدام را جدا ثبت کنید.</p>
        </div>

        {f.classes.length > 0 && (
          <div className="qblock">
            <h3>صنف‌های شما</h3>
            {f.classes.map((c, i) => (
              <div key={i} className="row sp small">
                <span><b>{c.name}</b> · {MODE[c.mode]} · {c.days.map((d) => DAYS[d]).join('، ') || '—'} · {fa(c.students)} شاگرد</span>
                {c.pending ? <span className="pill" style={{ '--pc': 'var(--gold)' }}>در انتظار تأیید</span> : <span className="pill" style={{ '--pc': 'var(--ok)' }}>فعال</span>}
              </div>
            ))}
          </div>
        )}

        <div className="qblock" id="r-name" style={bad === 'r-name' ? { borderColor: 'var(--danger)' } : undefined}>
          <h3>نام صنف <span className="req">*</span></h3>
          <input className="input" maxLength={120} value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="مثلاً: قرآن · صنف خانگی" />
        </div>

        <div className="qblock" id="r-mode" style={bad === 'r-mode' ? { borderColor: 'var(--danger)' } : undefined}>
          <h3>صنف چطور برگزار می‌شود؟ <span className="req">*</span></h3>
          <div className="seg two">
            {['in_person', 'online'].map((m) => (
              <button key={m} type="button" aria-pressed={v.mode === m} className={v.mode === m ? 'on' : ''} style={{ '--sc': m === 'online' ? 'var(--on)' : 'var(--ok)' }}
                onClick={() => set({ mode: m, students: v.students.map((s) => ({ ...s, attend_mode: m === 'online' ? 'online' : s.attend_mode })) })}>
                {m === 'online' ? 'آنلاین' : 'حضوری'}
              </button>
            ))}
          </div>
          {v.mode === 'in_person' && <p className="muted small" style={{ margin: 0 }}>اگر بعضی شاگردان از خانه آنلاین وصل می‌شوند، پایین برای همان شاگرد «آنلاین» را بزنید.</p>}
        </div>

        <div className="qblock" id="r-days" style={bad === 'r-days' ? { borderColor: 'var(--danger)' } : undefined}>
          <h3>روزهای صنف (۱ یا ۲ روز) <span className="req">*</span></h3>
          <div className="daychips">
            {DAYS.map((d, i) => (
              <button key={i} type="button" className={v.days.includes(i) ? 'on' : ''} aria-pressed={v.days.includes(i)} disabled={!v.days.includes(i) && v.days.length >= 2} onClick={() => toggleDay(i)}>{d}</button>
            ))}
          </div>
        </div>

        <div className="qblock" id="r-students" style={bad === 'r-students' ? { borderColor: 'var(--danger)' } : undefined}>
          <div className="row sp">
            <h3>شاگردان <span className="req">*</span> {v.students.length > 0 && <span className="muted small">({fa(v.students.filter((s) => s.name.trim()).length)})</span>}</h3>
            <button type="button" className="btn ghost sm" onClick={() => setBulk(bulk == null ? '' : null)}>چسباندن فهرست</button>
          </div>
          {bulk != null && (
            <>
              <textarea className="textarea" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="هر سطر یک نام" />
              <button type="button" className="btn sm primary" style={{ alignSelf: 'flex-start' }}
                onClick={() => { const n = bulk.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 100); if (n.length) addNames(n); setBulk(null); }}>افزودن این نام‌ها</button>
            </>
          )}
          {v.students.map((s) => (
            <div key={s.key} className="strow">
              <div className="sthead">
                <input className="input" maxLength={120} value={s.name} placeholder="نام شاگرد" onChange={(e) => updSt(s.key, { name: e.target.value })} />
                <button type="button" className="iconbtn danger" aria-label="حذف" onClick={() => set({ students: v.students.filter((x) => x.key !== s.key) })}><Icon name="trash" /></button>
              </div>
              {v.mode !== 'online' && (
                <div className="seg two">
                  {['in_person', 'online'].map((m) => (
                    <button key={m} type="button" aria-pressed={s.attend_mode === m} className={s.attend_mode === m ? 'on' : ''} style={{ '--sc': m === 'online' ? 'var(--on)' : 'var(--ok)' }}
                      onClick={() => updSt(s.key, { attend_mode: m })}>{m === 'online' ? 'معمولاً آنلاین' : 'معمولاً حضوری'}</button>
                  ))}
                </div>
              )}
              <div className="seg levels" role="radiogroup" aria-label={'سطح ' + s.name}>
                {LEVELS.slice(1).map((l) => (
                  <button key={l.n} type="button" role="radio" aria-checked={s.level === l.n} title={l.label} className={s.level === l.n ? 'on' : ''} style={{ '--sc': l.color }}
                    onClick={() => updSt(s.key, { level: s.level === l.n ? null : l.n })}>
                    <span className="n">{fa(l.n)}</span><span className="t">{l.short}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => set({ students: [...v.students, newStudent(v.mode)] })}><Icon name="plus" />افزودن شاگرد</button>
          <p className="muted small" style={{ margin: 0 }}>سطح اختیاری است؛ اگر هنوز نمی‌دانید خالی بگذارید.</p>
        </div>

        {err && <p className="err" role="alert">{err}</p>}
        <div className="submitbar sticky">
          <button className="btn primary big" disabled={busy}><Icon name="send" />{busy ? 'در حال ثبت…' : 'ثبت صنف'}</button>
        </div>
      </form>
    </div>
  );
}
