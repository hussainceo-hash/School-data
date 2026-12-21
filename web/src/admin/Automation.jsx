import { useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { DAYS, Page, addDays, dayLabel, fa, fdatetime, useUI, weekLabel } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';
import LinkStatus, { lastSentWeek } from './LinkStatus.jsx';
import { WeekNav } from './Weekly.jsx';
import { nextSend } from './monthly.js';

const VIEWS = [['links', 'وضعیت لینک‌ها'], ['history', 'تاریخچهٔ ایمیل‌ها'], ['schedule', 'زمان ارسال']];

export default function Automation({ c, sub }) {
  const view = VIEWS.some(([id]) => id === sub) ? sub : 'links';
  return (
    <Page title="مدیریت اتوماسیون" lead="لینک گزارش هر هفته خودکار برای استادان می‌رود؛ اینجا آن را می‌بینید و تنظیم می‌کنید.">
      <AutoCard c={c} />
      <nav className="subtabs" aria-label="اتوماسیون">
        {VIEWS.map(([id, label]) => <button key={id} aria-current={view === id} onClick={() => c.go('automation', id === 'links' ? null : id)}>{label}</button>)}
      </nav>
      {view === 'links' ? <Links c={c} /> : view === 'history' ? <History c={c} /> : <Schedule c={c} />}
    </Page>
  );
}

/* ---------- on / off + when the next emails leave ---------- */
function AutoCard({ c }) {
  const { notify, confirm } = useUI();
  const st = c.w.settings || {};
  const next = nextSend(c.w);
  const [sheet, setSheet] = useState(null);

  function turnOn() {
    setSheet({
      preview: { action: 'preview_report_sample' },
      note: `از این پس هر هفته روز ${DAYS[st.report_dow ?? 5]} ساعت ${fa(st.send_hour ?? 18)}:۰۰ (وقت پاسفیک) همین ایمیل با لینک شخصی برای هر استادی که صنف دارد خودکار می‌رود. اگر تا پایان یکشنبه ثبت نکند، یک بار یادآوری می‌گیرد.`,
      confirmLabel: 'تأیید؛ از این پس خودکار بفرست',
      onConfirm: async () => {
        const { error } = await sb.from('w_settings').update({ auto_send: true, approved_at: new Date().toISOString(), approved_by: c.profile.id }).eq('id', 1);
        if (error) throw error;
        notify('ارسال خودکار روشن شد');
        c.reloadW();
      },
    });
  }
  async function turnOff() {
    if (!(await confirm({ title: 'خاموش کردن ارسال خودکار', body: 'ایمیل‌های هفته‌وار و یادآوری‌ها متوقف می‌شوند. برای روشن کردن دوباره، نمونهٔ ایمیل را می‌بینید و تأیید می‌کنید.', ok: 'خاموش شود', danger: true }))) return;
    const { error } = await sb.from('w_settings').update({ auto_send: false }).eq('id', 1);
    if (error) return notify('خطا: ' + error.message);
    notify('ارسال خودکار خاموش شد');
    c.reloadW();
  }

  return (
    <div className="card">
      <div className="row sp" style={{ flexWrap: 'nowrap' }}>
        <div>
          <h3>{st.auto_send ? 'ارسال خودکار روشن است' : 'ارسال خودکار خاموش است'}</h3>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            {next ? <>ارسال بعدی: <b style={{ color: 'var(--fg)' }}>{dayLabel(next.day)}، ساعت {fa(next.hour)}:۰۰</b> <span className="small">(وقت پاسفیک)</span></>
              : 'تا روشن نشود، هیچ ایمیل هفته‌واری خودکار نمی‌رود.'}
          </p>
        </div>
        <button className="switch" role="switch" aria-checked={!!st.auto_send} aria-label="ارسال خودکار" onClick={st.auto_send ? turnOff : turnOn} />
      </div>
      {sheet && <SendSheet c={c} {...sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Links({ c }) {
  const [ws, setWs] = useState(null);
  const week = ws || lastSentWeek(c.w);
  return <LinkStatus c={c} week={week} empty actions={<WeekNav w={c.w} week={week} onWeek={setWs} />} />;
}

/* ---------- the last email of every link (there is no separate email log) ---------- */
const TYPES = { report: 'گزارش هفته‌وار', remind: 'یادآوری گزارش', survey: 'پرسش‌نامه', reg: 'ثبت صنف' };

function emailRows(c) {
  const name = new Map(c.teachers.map((t) => [t.id, t.full_name]));
  const round = new Map(c.rounds.map((r) => [r.id, r.title]));
  const out = [];
  const add = (key, type, tid, detail, at, err, opened, done) => out.push({ key, type, who: name.get(tid) || '—', detail, at, err, opened, done });
  for (const r of c.w.reports) {
    const d = 'هفتهٔ ' + weekLabel(r.week_start);
    if (r.sent_at || r.email_error) add('r' + r.id, 'report', r.teacher_id, d, r.sent_at, r.sent_at ? null : r.email_error, r.opened_at, r.submitted_at);
    if (r.reminded_at) add('m' + r.id, 'remind', r.teacher_id, d, r.reminded_at, r.email_error, r.opened_at, r.submitted_at);
  }
  for (const i of c.invitations) if (i.sent_at || i.email_error) add('q' + i.id, 'survey', i.teacher_id, round.get(i.round_id) || '', i.sent_at, i.email_error, i.opened_at, i.answered_at);
  for (const l of c.w.regLinks) if (l.sent_at || l.email_error) add('g' + l.id, 'reg', l.teacher_id, 'لینک ثبت صنف و شاگردان', l.sent_at, l.sent_at ? null : l.email_error, l.opened_at, l.used_at);
  // failed emails without a time first, then newest first
  return out.sort((x, y) => (!x.at ? -1 : !y.at ? 1 : x.at < y.at ? 1 : -1));
}

function History({ c }) {
  const rows = useMemo(() => emailRows(c), [c]);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [max, setMax] = useState(25);
  const bad = rows.filter((r) => r.err).length;
  const list = rows.filter((r) => (type === 'err' ? r.err : !type || r.type === type) && (!q.trim() || r.who.includes(q.trim())));
  if (!rows.length) return <div className="emptybox"><strong>هنوز ایمیلی فرستاده نشده</strong>بعد از اولین ارسال، فهرست اینجا دیده می‌شود.</div>;
  return (
    <>
      <div className="tools">
        <input className="input" placeholder="جستجوی استاد" aria-label="جستجوی استاد" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" aria-label="نوع ایمیل" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">همهٔ ایمیل‌ها</option>
          {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          <option value="err">فقط ناموفق ({fa(bad)})</option>
        </select>
        <span className="muted small end">{fa(list.length)} ایمیل</span>
      </div>
      {list.length === 0 ? <div className="emptybox">ایمیلی با این انتخاب نیست.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>استاد</th><th>ایمیل</th><th className="mh">زمان ارسال</th><th>نتیجه</th></tr></thead>
            <tbody>
              {list.slice(0, max).map((r) => (
                <tr key={r.key}>
                  <td className="nameline">{r.who}</td>
                  <td>{TYPES[r.type]}<div className="muted small">{r.detail}</div></td>
                  <td className="mh small">{r.at ? fdatetime(r.at) : '—'}</td>
                  <td>
                    {r.err ? <><span className="pill" style={{ '--pc': 'var(--danger)' }}>ناموفق</span><div className="small muted ltr" style={{ textAlign: 'right' }}>{r.err.slice(0, 90)}</div></>
                      : r.done ? <span className="pill" style={{ '--pc': 'var(--ok)' }}>جواب داد</span>
                        : r.opened ? <span className="pill" style={{ '--pc': 'var(--warn)' }}>باز کرد</span>
                          : <span className="pill" style={{ '--pc': 'var(--sec-u)' }}>فرستاده شد</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > max && <div><button className="btn sm" onClick={() => setMax(max + 100)}>نمایش بیشتر</button></div>}
      <p className="muted small" style={{ margin: 0 }}>برای هر لینک آخرین ارسال نگه داشته می‌شود؛ ارسال دوباره جای ارسال قبلی را می‌گیرد.</p>
    </>
  );
}

/* ---------- day and hours ---------- */
const GRACE = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30];
function Schedule({ c }) {
  const { notify } = useUI();
  const st = c.w.settings || {};
  const g = st.grace_days ?? 7;
  async function set(p) {
    const { error } = await sb.from('w_settings').update(p).eq('id', 1);
    notify(error ? 'خطا: ' + error.message : 'ذخیره شد');
    c.reloadW();
  }
  const hours = Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fa(h)}:۰۰</option>);
  return (
    <div className="card" style={{ gap: 0 }}>
      <div className="setrow">
        <div className="tx"><b>روز ارسال</b><span>هر هفته در این روز لینک گزارش برای استادان می‌رود.</span></div>
        <select className="select" aria-label="روز ارسال" value={st.report_dow ?? 5} onChange={(e) => set({ report_dow: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}</select>
      </div>
      <div className="setrow">
        <div className="tx"><b>ساعت ارسال</b><span>به وقت پاسفیک</span></div>
        <select className="select" aria-label="ساعت ارسال" value={st.send_hour ?? 18} onChange={(e) => set({ send_hour: Number(e.target.value) })}>{hours}</select>
      </div>
      <div className="setrow">
        <div className="tx"><b>ساعت یادآوری</b><span>یک بار، بعد از پایان مهلت، برای استادانی که جواب نداده‌اند. مهلت این هفته: پایان {dayLabel(addDays(c.w.thisWeek, 7))}.</span></div>
        <select className="select" aria-label="ساعت یادآوری" value={st.reminder_hour ?? 10} onChange={(e) => set({ reminder_hour: Number(e.target.value) })}>{hours}</select>
      </div>
      <div className="setrow">
        <div className="tx"><b>مهلت اضافه</b><span>تا چند روز بعد از پایان مهلت، لینک هنوز کار کند.</span></div>
        <select className="select" aria-label="مهلت اضافه" value={g} onChange={(e) => set({ grace_days: Number(e.target.value) })}>
          {(GRACE.includes(g) ? GRACE : [...GRACE, g].sort((x, y) => x - y)).map((n) => <option key={n} value={n}>{n ? `${fa(n)} روز` : 'ندارد'}</option>)}
        </select>
      </div>
      {st.approved_at && <p className="muted small" style={{ margin: '14px 0 0' }}>نمونهٔ ایمیل در {fdatetime(st.approved_at)} تأیید شده است.</p>}
    </div>
  );
}
