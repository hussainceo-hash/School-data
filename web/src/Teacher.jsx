import { useEffect, useRef, useState } from 'react';
import { sb } from './supabase.js';
import { CloseButton, Icon, fa, fdate } from './ui.jsx';
import { Denied, Offline, isOffline } from './Denied.jsx';

const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

// Which questions the teacher sees right now. A question with show_if appears
// only when the earlier answer matches (e.g. «بلی»), and follow-ups of the same
// question open one at a time: the next one waits until the one before it is
// answered (or is optional).
export function shownQuestions(questions, values) {
  const shown = [];
  const on = new Set();
  for (const q of questions) {
    const c = q.show_if;
    if (c) {
      if (!on.has(c.q)) continue;
      const pv = values[c.q];
      const hit = Array.isArray(pv) ? pv.some((x) => c.in.includes(x)) : c.in.includes(pv);
      if (!hit) continue;
      const prev = shown[shown.length - 1];
      if (prev && prev.show_if && prev.show_if.q === c.q && prev.required && isEmpty(values[prev.id])) continue;
    }
    shown.push(q);
    on.add(q.id);
  }
  return shown;
}

// A teacher's page. The only thing it can do is call two database functions
// with the token from the link; the database checks the token every time.
export default function Teacher({ token }) {
  const [state, setState] = useState({ loading: true });
  const [values, setValues] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [bad, setBad] = useState(null);
  const [done, setDone] = useState(false);
  const seen = useRef(null);

  useEffect(() => {
    let alive = true;
    sb.rpc('q_get_form', { p_token: token }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) return setState(isOffline(error) ? { offline: true } : { denied: true });
      setState({ form: data });
      if (data.answer) {
        setValues(data.answer.data || {});
        setNote(data.answer.note || '');
      }
    });
    return () => { alive = false; };
  }, [token]);

  const shown = state.form ? shownQuestions(state.form.questions, values) : [];
  const shownKey = shown.map((q) => q.id).join(',');
  // bring a newly opened follow-up question into view
  useEffect(() => {
    if (!state.form) return;
    const ids = shownKey.split(',');
    const prev = seen.current;
    seen.current = new Set(ids);
    if (!prev) return;
    const fresh = ids.find((id) => id && !prev.has(id));
    if (!fresh) return;
    requestAnimationFrame(() => {
      const el = document.getElementById('q-' + fresh);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 40) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [shownKey, state.form]);

  if (state.loading) return <div className="denied">در حال بارگذاری…</div>;
  if (state.offline) return <Offline />;
  if (state.denied) return <Denied />;
  const f = state.form;

  if (done) {
    return (
      <div className="center-page">
        <div className="cover-card">
          <div className="orb" />
          <div className="bigicon"><Icon name="heart" /></div>
          <h1 className="glowtxt">سپاس‌گزاریم</h1>
          <p className="muted" style={{ margin: 0 }}>پاسخ شما ثبت شد. تا وقتی این دور باز است، می‌توانید با همان لینک ایمیل پاسخ خود را تغییر دهید.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <CloseButton />
            <button className="btn ghost" onClick={() => setDone(false)}>ویرایش پاسخ</button>
          </div>
        </div>
      </div>
    );
  }

  const set = (id, v) => { setValues((s) => ({ ...s, [id]: v })); setBad(null); };
  const toggle = (id, opt) => {
    const cur = Array.isArray(values[id]) ? values[id] : [];
    set(id, cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt]);
  };

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    // friendly check first; the database checks again
    for (const q of shown) {
      if (q.required && isEmpty(values[q.id])) {
        setBad(q.id);
        document.getElementById('q-' + q.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return setErr('لطفاً به سؤال‌های ستاره‌دار پاسخ دهید.');
      }
    }
    const payload = {};
    for (const q of shown) {
      let v = values[q.id];
      if (v == null || v === '') continue;
      if (q.kind === 'number') {
        const n = Number(String(v).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
        if (!Number.isInteger(n) || n < 0 || n > 100000) {
          setBad(q.id);
          return setErr('عدد واردشده درست نیست.');
        }
        v = n;
      }
      payload[q.id] = v;
    }
    setBusy(true);
    const { error } = await sb.rpc('q_submit_form', { p_token: token, p_data: payload, p_note: note || null });
    setBusy(false);
    if (error) {
      if (/denied/.test(error.message)) return setState({ denied: true });
      const m = error.message.match(/(required|invalid):([0-9a-f-]{36})/);
      if (m) setBad(m[2]);
      return setErr(m?.[1] === 'required' ? 'لطفاً به سؤال‌های ستاره‌دار پاسخ دهید.' : 'یکی از پاسخ‌ها درست نیست؛ لطفاً دوباره بررسی کنید.');
    }
    setDone(true);
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="app">
      <form className="panel tform" onSubmit={submit} noValidate>
        <div className="corner" />
        <div className="phead">
          <div>
            <div className="kicker">پرسش‌نامهٔ استادان</div>
            <h1 className="ptitle">{f.title}</h1>
          </div>
        </div>
        <p className="plead" style={{ whiteSpace: 'pre-line' }}>
          {f.teacher_name ? `سلام ${f.teacher_name} عزیز. ` : ''}
          {f.intro || 'لطفاً به چند سؤال کوتاه زیر پاسخ دهید.'}
        </p>
        {f.answer && (
          <div className="banner">پاسخ قبلی شما ثبت شده است ({fdate(f.answer.updated_at)}). اگر چیزی را تغییر دهید و دوباره بفرستید، پاسخ جدید جایگزین می‌شود.</div>
        )}

        {shown.map((q, i) => (
          <fieldset key={q.id} id={'q-' + q.id} className={'qblock' + (q.show_if ? ' follow' : '') + (bad === q.id ? ' bad' : '')} style={{ margin: 0 }}>
            <legend style={{ display: 'contents' }}>
              <h3><span className="qn">{fa(i + 1)}</span>{q.prompt}{q.required && <span className="req" aria-label="الزامی">*</span>}</h3>
            </legend>
            {q.kind === 'single' && (
              <div className="choices" role="radiogroup">
                {q.options.map((o) => (
                  <label key={o} className={'choice' + (values[q.id] === o ? ' on' : '')}>
                    <input type="radio" name={q.id} checked={values[q.id] === o} onChange={() => set(q.id, o)} />
                    <span className="mark radio" />{o}
                  </label>
                ))}
                {!q.required && values[q.id] && (
                  <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => set(q.id, null)}>پاک کردن انتخاب</button>
                )}
              </div>
            )}
            {q.kind === 'multi' && (
              <div className="choices">
                {q.options.map((o) => {
                  const on = Array.isArray(values[q.id]) && values[q.id].includes(o);
                  return (
                    <label key={o} className={'choice' + (on ? ' on' : '')}>
                      <input type="checkbox" checked={on} onChange={() => toggle(q.id, o)} />
                      <span className="mark box" />{o}
                    </label>
                  );
                })}
              </div>
            )}
            {q.kind === 'number' && (
              <input className="input" inputMode="numeric" style={{ maxWidth: 200 }} value={values[q.id] ?? ''}
                onChange={(e) => set(q.id, e.target.value.replace(/[^0-9۰-۹٠-٩]/g, '').slice(0, 6))} placeholder="مثلاً ۱۲" />
            )}
            {q.kind === 'text' && (
              <input className="input" maxLength={1000} value={values[q.id] ?? ''} onChange={(e) => set(q.id, e.target.value)} />
            )}
          </fieldset>
        ))}

        <div className="qblock">
          <h3>یادداشت <span className="muted small">(اختیاری)</span></h3>
          <textarea className="textarea" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="اگر توضیحی دارید، اینجا بنویسید…" />
        </div>

        {err && <p className="err" role="alert">{err}</p>}
        <div className="submitbar">
          <button className="btn primary big" disabled={busy}>
            <Icon name="send" />{busy ? 'در حال ثبت…' : f.answer ? 'ثبت پاسخ جدید' : 'ثبت پاسخ'}
          </button>
        </div>
      </form>
    </div>
  );
}
