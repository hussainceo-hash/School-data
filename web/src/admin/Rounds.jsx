import { useEffect, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, KIND, RoundPill, Sheet, fa, fdate, useUI } from '../ui.jsx';

const SAMPLE = [
  { prompt: 'آیا در خانه صنف (درس منزل) دارید؟', kind: 'single', required: true, options: ['بلی', 'نخیر، ولی می‌خواهم', 'نخیر'] },
  { prompt: 'چند شاگرد دارید؟', kind: 'number', required: true, options: [], show_if: { ref: 0, in: ['بلی'] } },
  { prompt: 'صنف شما در کدام روزها است؟', kind: 'multi', required: false, show_if: { ref: 0, in: ['بلی'] }, options: ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] },
];

const uid = () => crypto.randomUUID();
const norm = (q) => ({ id: q.id, prompt: q.prompt, kind: q.kind, required: q.required, options: [...(q.options || [])], show_if: q.show_if || null });

// Give copied questions new ids and point their conditions at the new ids.
// A sample condition names its parent by index (ref) instead of id.
function remap(base) {
  const ids = base.map(() => uid());
  const old = new Map(base.map((q, i) => [q.id, ids[i]]));
  return base.map((q, i) => {
    const c = q.show_if;
    let show_if = null;
    if (c) {
      const to = c.ref != null ? ids[c.ref] : old.get(c.q);
      if (to) show_if = { q: to, in: c.in };
    }
    return { id: ids[i], prompt: q.prompt, kind: q.kind, required: q.required, options: q.options, show_if };
  });
}

export default function Rounds({ c }) {
  const [creating, setCreating] = useState(false);
  const r = c.round;
  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">پرسش‌نامه‌ها</div>
          <h1 className="ptitle">دورهای پرسش‌نامه</h1>
          <p className="plead">هر دور یک پرسش‌نامه است با لینک‌های جداگانه. سؤال‌ها فقط در حالت «پیش‌نویس» قابل ویرایش‌اند.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />دور جدید</button>
      </div>

      {c.rounds.length === 0 ? (
        <div className="emptybox"><strong>هنوز دوری نساخته‌اید</strong>با «دور جدید» شروع کنید؛ می‌توانید از یک نمونهٔ آماده هم شروع کنید.</div>
      ) : (
        <div className="tiles" style={{ '--cols': 4, fontSize: 14 }}>
          {c.rounds.map((x) => {
            const nq = c.questions.length && x.id === c.roundId ? c.questions.length : null;
            const answered = c.invitations.filter((i) => i.round_id === x.id && i.answered_at).length;
            return (
              <button key={x.id} className="tile" style={{ '--sc': x.status === 'open' ? 'var(--ok)' : x.status === 'closed' ? 'var(--danger)' : 'var(--sec-u)', fontSize: 14, padding: '14px 14px 12px', borderRadius: 16, outline: x.id === c.roundId ? '2px solid var(--gold)' : 'none' }}
                onClick={() => c.setRoundId(x.id)}>
                <div className="tn"><RoundPill s={x.status} />{nq != null && <span className="muted small">{fa(nq)} سؤال</span>}</div>
                <div className="tt" style={{ fontSize: 16 }}>{x.title}</div>
                <div className="muted small">{fdate(x.created_at)} · {fa(answered)} پاسخ</div>
              </button>
            );
          })}
        </div>
      )}

      {r && <RoundEditor key={r.id} c={c} r={r} />}
      {creating && <NewRound c={c} onClose={() => setCreating(false)} />}
    </section>
  );
}

function RoundEditor({ c, r }) {
  const { notify, confirm } = useUI();
  const [title, setTitle] = useState(r.title);
  const [intro, setIntro] = useState(r.intro || '');
  const [qs, setQs] = useState(() => c.questions.map(norm));
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const editable = r.status === 'draft';
  const answers = c.invitations.filter((i) => i.round_id === r.id && i.answered_at).length;

  // pick up saved questions when nothing is being edited
  useEffect(() => { if (!dirty) setQs(c.questions.map(norm)); }, [c.questions, dirty]);

  const upd = (i, patch) => { setQs((l) => l.map((q, j) => (j === i ? { ...q, ...patch } : q))); setDirty(true); };
  const move = (i, d) => { setQs((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; }); setDirty(true); };
  const del = (i) => { setQs((l) => l.filter((_, j) => j !== i)); setDirty(true); };
  const addQ = () => { setQs((l) => [...l, { id: uid(), prompt: '', kind: 'single', required: true, options: ['', ''] }]); setDirty(true); };

  async function save() {
    setErr(null);
    if (!title.trim()) return setErr('عنوان دور را بنویسید.');
    const clean = [];
    for (const [i, q] of qs.entries()) {
      const prompt = q.prompt.trim();
      if (!prompt) return setErr(`سؤال ${fa(i + 1)} متن ندارد.`);
      let options = [];
      if (q.kind === 'single' || q.kind === 'multi') {
        options = q.options.map((o) => o.trim()).filter(Boolean);
        if (new Set(options).size !== options.length) return setErr(`گزینه‌های سؤال ${fa(i + 1)} تکراری‌اند.`);
        if (options.length < 2) return setErr(`سؤال ${fa(i + 1)} حداقل دو گزینه لازم دارد.`);
      }
      let show_if = null;
      if (q.show_if) {
        const pi = qs.findIndex((x) => x.id === q.show_if.q);
        const par = qs[pi];
        if (!par || pi >= i) return setErr(`شرط سؤال ${fa(i + 1)} باید به یک سؤالِ پیش از آن وصل باشد.`);
        const opts = par.options.map((o) => o.trim());
        const pick = q.show_if.in.filter((o) => opts.includes(o));
        if (!pick.length) return setErr(`برای شرط سؤال ${fa(i + 1)} حداقل یک گزینه انتخاب کنید.`);
        show_if = { q: par.id, in: pick };
      }
      clean.push({ id: q.id, round_id: r.id, position: i + 1, prompt, kind: q.kind, required: q.required, options, show_if });
    }
    setBusy(true);
    const e1 = (await sb.from('q_rounds').update({ title: title.trim(), intro: intro.trim() || null }).eq('id', r.id)).error;
    let e2 = null;
    if (!e1 && editable) {
      const keep = clean.map((q) => q.id);
      const removed = c.questions.filter((q) => !keep.includes(q.id)).map((q) => q.id);
      if (removed.length) e2 = (await sb.from('q_questions').delete().in('id', removed)).error;
      if (!e2 && clean.length) e2 = (await sb.from('q_questions').upsert(clean)).error;
    } else if (!e1) {
      // open or closed round: only the show-conditions can change
      for (const q of clean) {
        const was = c.questions.find((x) => x.id === q.id);
        if (JSON.stringify(was?.show_if || null) === JSON.stringify(q.show_if)) continue;
        e2 = (await sb.from('q_questions').update({ show_if: q.show_if }).eq('id', q.id)).error;
        if (e2) break;
      }
    }
    setBusy(false);
    if (e1 || e2) return setErr((e1 || e2).message);
    setDirty(false);
    notify('ذخیره شد');
    c.reload();
  }

  async function setStatus(status) {
    if (dirty) return setErr('اول تغییرات را ذخیره کنید.');
    const texts = {
      open: ['باز کردن دور', 'بعد از باز کردن، سؤال‌ها دیگر قابل ویرایش نیستند و می‌توانید لینک‌ها را بفرستید.', 'باز شود'],
      closed: ['بستن دور', 'همهٔ لینک‌های این دور فوراً از کار می‌افتند و استادان دیگر نمی‌توانند پاسخ دهند یا پاسخ خود را تغییر دهند.', 'بسته شود'],
    };
    if (status === 'open' && c.questions.length === 0) return setErr('اول حداقل یک سؤال بنویسید و ذخیره کنید.');
    const [t, b, ok] = r.status === 'closed' && status === 'open'
      ? ['باز کردن دوباره', 'لینک‌هایی که قبلاً فرستاده شده دوباره کار می‌کنند (به‌جز لینک‌های لغوشده).', 'باز شود']
      : texts[status];
    if (!(await confirm({ title: t, body: b, ok, danger: status === 'closed' }))) return;
    const patch = { status };
    if (status === 'open' && !r.opened_at) patch.opened_at = new Date().toISOString();
    if (status === 'closed') patch.closed_at = new Date().toISOString();
    const { error } = await sb.from('q_rounds').update(patch).eq('id', r.id);
    if (error) return setErr(error.message);
    notify(status === 'open' ? 'دور باز شد' : 'دور بسته شد');
    c.reload();
  }

  async function removeRound() {
    const ok = await confirm({
      title: 'حذف دور',
      body: `«${r.title}» با همهٔ سؤال‌ها، لینک‌ها${answers ? ` و ${fa(answers)} پاسخ ثبت‌شده` : ''} برای همیشه حذف شود؟`,
      ok: 'حذف شود', danger: true,
    });
    if (!ok) return;
    const { error } = await sb.from('q_rounds').delete().eq('id', r.id);
    if (error) return setErr(error.message);
    notify('دور حذف شد');
    c.setRoundId(null);
    c.reload();
  }

  return (
    <div className="card" style={{ gap: 14 }}>
      <div className="row sp">
        <div className="row"><h3 style={{ fontSize: 20 }}>ویرایش دور</h3><RoundPill s={r.status} /></div>
        <div className="row">
          {r.status === 'draft' && <button className="btn primary sm" onClick={() => setStatus('open')}><Icon name="check" />باز کردن دور</button>}
          {r.status === 'open' && <button className="btn primary sm" onClick={() => c.go('survey', 'send')}><Icon name="send" />فرستادن لینک‌ها</button>}
          {r.status === 'open' && <button className="btn danger sm" onClick={() => setStatus('closed')}><Icon name="lock" />بستن دور</button>}
          {r.status === 'closed' && <button className="btn sm" onClick={() => setStatus('open')}>باز کردن دوباره</button>}
          <button className="iconbtn danger" title="حذف دور" aria-label="حذف دور" onClick={removeRound}><Icon name="trash" /></button>
        </div>
      </div>

      <div className="form">
        <label className="wide">عنوان<input value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} /></label>
        <label className="wide">متن مقدمه (در ایمیل و بالای فرم دیده می‌شود)<textarea value={intro} maxLength={2000} onChange={(e) => { setIntro(e.target.value); setDirty(true); }} placeholder="اختیاری" /></label>
      </div>

      {!editable && <div className="banner">این دور {r.status === 'open' ? 'باز' : 'بسته'} است؛ برای اینکه پاسخ‌ها به‌هم نریزند، سؤال‌ها قفل‌اند (فقط «نمایش» هر سؤال را می‌توانید تغییر دهید). برای پرسش‌نامهٔ تازه، یک «دور جدید» بسازید (می‌توانید سؤال‌های همین دور را کپی کنید).</div>}

      {qs.map((q, i) => (
        <div key={q.id} className="qcard">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <span className="qnum">{fa(i + 1)}</span>
            <div className="grow1" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input className="input" placeholder="متن سؤال، مثلاً: آیا در خانه صنف دارید؟" value={q.prompt} maxLength={500} disabled={!editable} onChange={(e) => upd(i, { prompt: e.target.value })} />
              <div className="row">
                <select className="select" style={{ width: 'auto' }} value={q.kind} disabled={!editable}
                  onChange={(e) => upd(i, { kind: e.target.value, options: ['single', 'multi'].includes(e.target.value) ? (q.options.length ? q.options : ['', '']) : [] })}>
                  {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <label className="check small"><input type="checkbox" checked={q.required} disabled={!editable} onChange={(e) => upd(i, { required: e.target.checked })} />الزامی</label>
              </div>
              <Cond qs={qs} i={i} q={q} upd={upd} />
              {(q.kind === 'single' || q.kind === 'multi') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {q.options.map((o, k) => (
                    <div key={k} className="optrow">
                      <span className={'choice' + ''} style={{ padding: 0, border: 'none', background: 'none' }}><span className={'mark ' + (q.kind === 'single' ? 'radio' : 'box')} /></span>
                      <input className="input" value={o} maxLength={200} placeholder={`گزینهٔ ${fa(k + 1)}`} disabled={!editable}
                        onChange={(e) => upd(i, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} />
                      {editable && <button type="button" className="iconbtn danger" aria-label="حذف گزینه" onClick={() => upd(i, { options: q.options.filter((_, j) => j !== k) })}><Icon name="x" /></button>}
                    </div>
                  ))}
                  {editable && q.options.length < 20 && (
                    <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => upd(i, { options: [...q.options, ''] })}><Icon name="plus" />گزینهٔ دیگر</button>
                  )}
                </div>
              )}
              {q.kind === 'number' && <span className="muted small">استاد یک عدد صحیح (۰ تا ۱۰۰٬۰۰۰) وارد می‌کند؛ در گزارش جمع و میانگین دیده می‌شود.</span>}
              {q.kind === 'text' && <span className="muted small">پاسخ کوتاه نوشتاری (تا ۱۰۰۰ نویسه).</span>}
            </div>
            {editable && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <button type="button" className="iconbtn" aria-label="بالا" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" /></button>
                <button type="button" className="iconbtn" aria-label="پایین" disabled={i === qs.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button>
                <button type="button" className="iconbtn danger" aria-label="حذف سؤال" onClick={() => del(i)}><Icon name="trash" /></button>
              </div>
            )}
          </div>
        </div>
      ))}
      {editable && qs.length < 30 && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={addQ}><Icon name="plus" />سؤال جدید</button>}
      <p className="muted small" style={{ margin: 0 }}>در فرم استاد، زیر سؤال‌ها همیشه یک خانهٔ «یادداشت (اختیاری)» هم هست.</p>

      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions">
        <span className="muted small">{dirty ? 'تغییرات ذخیره نشده‌اند' : ''}</span>
        <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? '…' : 'ذخیرهٔ تغییرات'}</button>
      </div>
    </div>
  );
}

// «فقط وقتی نشان بده که…»: the question appears only after a chosen answer
// to an earlier choice question. Can be changed even while the round is open.
function Cond({ qs, i, q, upd }) {
  const parents = qs.slice(0, i).map((x, k) => ({ x, k })).filter(({ x }) => (x.kind === 'single' || x.kind === 'multi') && x.options.some((o) => o.trim()));
  if (!parents.length && !q.show_if) return null;
  const c = q.show_if;
  const par = c && qs.find((x) => x.id === c.q);
  const setParent = (id) => {
    if (!id) return upd(i, { show_if: null });
    const p = qs.find((x) => x.id === id);
    const first = p.options.map((o) => o.trim()).filter(Boolean)[0];
    upd(i, { show_if: { q: id, in: first ? [first] : [] } });
  };
  const toggle = (o) => upd(i, { show_if: { ...c, in: c.in.includes(o) ? c.in.filter((x) => x !== o) : [...c.in, o] } });
  return (
    <div className="condrow small">
      <span className="muted">نمایش:</span>
      <select className="select" value={c?.q || ''} onChange={(e) => setParent(e.target.value)}>
        <option value="">همیشه</option>
        {parents.map(({ x, k }) => <option key={x.id} value={x.id}>فقط وقتی پاسخ سؤال {fa(k + 1)} این باشد…</option>)}
      </select>
      {par && par.options.map((o) => o.trim()).filter(Boolean).map((o) => (
        <label key={o} className="check small"><input type="checkbox" checked={c.in.includes(o)} onChange={() => toggle(o)} />{o}</label>
      ))}
      {c && !par && <span className="err small" style={{ margin: 0 }}>سؤالِ شرط حذف شده؛ شرط را دوباره انتخاب کنید.</span>}
    </div>
  );
}

function NewRound({ c, onClose }) {
  const { notify } = useUI();
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState(c.rounds.length ? c.rounds[0].id : 'sample');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  async function create(e) {
    e.preventDefault();
    if (!title.trim()) return setErr('عنوان را بنویسید.');
    setBusy(true);
    let base = [];
    let intro = null;
    if (from === 'sample') base = remap(SAMPLE);
    else if (from !== 'empty') {
      const { data } = await sb.from('q_questions').select('id,prompt,kind,required,options,show_if').eq('round_id', from).order('position');
      base = remap(data || []);
      intro = c.rounds.find((x) => x.id === from)?.intro ?? null;
    }
    const { data: round, error } = await sb.from('q_rounds').insert({ title: title.trim(), intro }).select().single();
    if (error) { setBusy(false); return setErr(error.message); }
    if (base.length) {
      const { error: e2 } = await sb.from('q_questions').insert(base.map((q, i) => ({ ...q, round_id: round.id, position: i + 1 })));
      if (e2) { setBusy(false); return setErr(e2.message); }
    }
    setBusy(false);
    notify('دور ساخته شد');
    c.setRoundId(round.id);
    c.reload();
    onClose();
  }

  return (
    <Sheet onClose={onClose} label="دور جدید">
      <form onSubmit={create} style={{ display: 'contents' }}>
        <h2>دور جدید</h2>
        <div className="form">
          <label className="wide">عنوان<input autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً: پرسش‌نامهٔ درس منزل — قوس ۱۴۰۵" /></label>
          <label className="wide">سؤال‌ها از کجا؟
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {c.rounds.map((x) => <option key={x.id} value={x.id}>کپی از «{x.title}»</option>)}
              <option value="sample">نمونهٔ آماده (درس منزل)</option>
              <option value="empty">خالی</option>
            </select>
          </label>
        </div>
        {err && <p className="err">{err}</p>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>انصراف</button><button className="btn primary" disabled={busy}>ساختن</button></div>
      </form>
    </Sheet>
  );
}
