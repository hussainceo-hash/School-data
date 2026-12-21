import { useMemo, useState } from 'react';
import { sb } from '../supabase.js';
import { ATT, DAYS, Icon, LEVELS, LevelPill, Menu, MODE, Nums, Page, Sheet, addDays, dayLabel, fa, fdatetime, pct, useUI, weekLabel } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';
import { lastSentWeek } from './LinkStatus.jsx';
import { WSTATUS, analyse, reportRecords, reportStatus, weekClassStats } from './weekly.js';

export function LevelStack({ lv }) {
  const total = lv.reduce((a, b) => a + b, 0);
  if (!total) return <span className="muted small">—</span>;
  return (
    <div className="stack" title={LEVELS.slice(1).map((l) => `${l.short}: ${fa(lv[l.n])}`).join(' · ')}>
      {LEVELS.slice(1).map((l) => lv[l.n] ? <i key={l.n} style={{ width: `${(lv[l.n] / total) * 100}%`, background: l.color }} /> : null)}
    </div>
  );
}

export function AttCell({ att }) {
  const t = att.in_person + att.online + att.absent;
  if (!t) return <span className="muted small">—</span>;
  return <span><b>{fa(att.in_person + att.online)}</b> از {fa(t)}{att.absent > 0 && <span className="small" style={{ color: 'var(--danger)' }}> · {fa(att.absent)} غایب</span>}</span>;
}

export function WeekNav({ w, week, onWeek }) {
  return (
    <div className="weeknav">
      <button className="iconbtn" aria-label="هفتهٔ قبل" title="هفتهٔ قبل" disabled={week <= w.from} onClick={() => onWeek(addDays(week, -7))}><Icon name="prev" /></button>
      <span className="wk">{weekLabel(week)}{week === w.thisWeek && <small>هفتهٔ جاری</small>}</span>
      <button className="iconbtn" aria-label="هفتهٔ بعد" title="هفتهٔ بعد" disabled={week >= w.thisWeek} onClick={() => onWeek(addDays(week, 7))}><Icon name="next" /></button>
    </div>
  );
}

const VIEWS = [['teachers', 'به ترتیب استاد'], ['classes', 'به ترتیب صنف']];

export default function Weekly({ c, sub }) {
  const w = c.w;
  const [ws, setWs] = useState(null);
  const a = useMemo(() => analyse(w, c.teachers), [w, c.teachers]);
  const week = ws || lastSentWeek(w); // the week whose links are out; the running week is empty until Friday
  const view = sub === 'classes' ? 'classes' : 'teachers';

  const stats = weekClassStats(w, a, week);
  const sess = stats.flatMap((x) => x.sess).filter((s) => s.submitted_at);
  const held = sess.filter((s) => s.held !== false).length;
  const att = { in_person: 0, online: 0, absent: 0 };
  for (const x of stats) for (const k in att) att[k] += x.att[k];
  const attT = att.in_person + att.online + att.absent;
  const reps = w.reports.filter((r) => r.week_start === week && (r.submitted_at || (r.sent_at && !r.revoked_at)));
  const got = reps.filter((r) => r.submitted_at).length;

  return (
    <Page title="گزارش‌های هفته‌وار" lead="هر استاد در هفته یک گزارش می‌دهد. روی نام استاد یا صنف بزنید تا جزئیات را ببینید."
      actions={<WeekNav w={w} week={week} onWeek={setWs} />}>
      <Nums items={[
        [<>{fa(got)} <small>از {fa(reps.length)}</small></>, 'گزارش رسیده'],
        [<>{fa(held)}</>, 'درس برگزارشده', sess.length > held ? <span className="muted">{fa(sess.length - held)} درس برگزار نشد</span> : null],
        [attT ? `${fa(pct(att.in_person + att.online, attT))}٪` : '—', 'حاضری شاگردان', attT ? <span className="muted">{fa(att.in_person)} حضوری · {fa(att.online)} آنلاین</span> : null],
        [fa(att.absent), 'شاگرد غایب'],
      ]} />
      <nav className="subtabs" aria-label="نمای گزارش">
        {VIEWS.map(([id, label]) => <button key={id} aria-current={view === id} onClick={() => c.go('weekly', id === 'teachers' ? null : id)}>{label}</button>)}
      </nav>
      {view === 'classes' ? <ByClass a={a} stats={stats} /> : <ByTeacher key={week} c={c} a={a} week={week} />}
      <Punctuality c={c} />
    </Page>
  );
}

/* ---------- one row per teacher ---------- */
function ByTeacher({ c, a, week }) {
  const { notify, confirm } = useUI();
  const w = c.w;
  const [sheet, setSheet] = useState(null);
  const [open, setOpen] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const grace = (w.settings?.grace_days ?? 7) * 864e5;

  const repOf = (tid) => w.reports.find((r) => r.teacher_id === tid && r.week_start === week);
  const weekEnd = addDays(week, 7);
  const classesOf = (tid) => w.classes.filter((x) => x.teacher_id === tid && x.active && !x.pending && String(x.created_at || '').slice(0, 10) < weekEnd);
  const list = c.teachers.filter((t) => t.active && (repOf(t.id) || classesOf(t.id).length));
  const canSend = (r) => week <= w.thisWeek && !r?.submitted_at && (!r || new Date(r.deadline).getTime() + grace > Date.now());
  const selectable = list.filter((t) => canSend(repOf(t.id)));
  const toggle = (id) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const sessOf = (tid) => w.sessions.filter((s) => s.week_start === week && s.submitted_at && (s.teacher_id || a.classById.get(s.class_id)?.teacher_id) === tid);

  function openSend(ids, kind = 'invite') {
    setSheet({
      preview: { action: 'preview_reports', teacher_ids: ids, week_start: week, kind },
      send: { action: 'send_reports', teacher_ids: ids, week_start: week, kind },
      note: kind === 'reminder' ? 'یادآوری با لینک تازه؛ لینک قبلی از کار می‌افتد.' : 'هر استاد یک لینک برای گزارش همین هفته می‌گیرد (همهٔ صنف‌هایش در یک فرم)؛ لینک قبلیِ همین هفته از کار می‌افتد.',
    });
  }
  async function revoke(t, r) {
    if (!(await confirm({ title: 'لغو لینک', body: `لینک گزارش این هفتهٔ «${t.full_name}» از کار می‌افتد. بعداً می‌توانید لینک تازه بفرستید.`, ok: 'لغو لینک', danger: true }))) return;
    const { error } = await sb.from('w_reports').update({ revoked_at: new Date().toISOString() }).eq('id', r.id);
    if (error) return notify('خطا: ' + error.message);
    c.reloadW();
  }

  if (!w.reportsReady) return <div className="banner">جدول گزارش‌ها در پایگاه داده نیست؛ فایل <b>10-weekly-report.sql</b> را اجرا کنید.</div>;
  if (!list.length) return <div className="emptybox"><strong>برای این هفته گزارشی نیست</strong>در این هفته هیچ استادی صنف فعال نداشت.</div>;

  const cur = open && list.find((t) => t.id === open);
  return (
    <>
      {selectable.length > 0 && (
        <div className="tools">
          <label className="check small"><input type="checkbox" checked={sel.size === selectable.length} onChange={() => setSel(sel.size === selectable.length ? new Set() : new Set(selectable.map((t) => t.id)))} />انتخاب همهٔ بی‌پاسخ‌ها ({fa(selectable.length)})</label>
          {sel.size > 0 && <button className="btn sm primary" onClick={() => openSend([...sel])}><Icon name="send" />ارسال لینک ({fa(sel.size)})</button>}
        </div>
      )}
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr>{selectable.length > 0 && <th style={{ width: 36 }} aria-label="انتخاب" />}<th>استاد</th><th>وضعیت</th><th className="mh">درس‌ها</th><th className="mh">حاضری</th><th className="mh">درس منزل</th><th style={{ width: 50 }} aria-label="کارها" /></tr></thead>
          <tbody>
            {list.map((t) => {
              const r = repOf(t.id);
              const status = reportStatus(r);
              const ok = canSend(r);
              const ss = sessOf(t.id);
              const att = { in_person: 0, online: 0, absent: 0 };
              for (const s of ss) for (const e of a.evalsBySession.get(s.id) || []) att[e.attendance]++;
              const heldN = ss.filter((s) => s.held !== false).length;
              return (
                <tr key={t.id}>
                  {selectable.length > 0 && <td>{ok && <input type="checkbox" aria-label={'انتخاب ' + t.full_name} checked={sel.has(t.id)} onChange={() => toggle(t.id)} style={{ accentColor: 'var(--gold)' }} />}</td>}
                  <td>{r?.submitted_at ? <button className="namebtn" onClick={() => setOpen(t.id)}>{t.full_name}</button> : <span className="nameline">{t.full_name}</span>}
                    <div className="muted small">{classesOf(t.id).map((x) => x.name).join('، ')}</div></td>
                  <td><span className={'pill ws-' + status} title={r?.email_error || ''}>{WSTATUS[status]}</span>{r?.reminded_at && !r.submitted_at && <div className="muted small">یادآوری شد</div>}</td>
                  <td className="mh">{ss.length ? <>{fa(heldN)} <span className="muted small">از {fa(ss.length)}</span></> : <span className="muted">—</span>}</td>
                  <td className="mh"><AttCell att={att} /></td>
                  <td className="mh small">{r?.home_lesson == null ? <span className="muted">—</span> : r.home_lesson ? `${fa(r.home_students)} شاگرد` : 'نداشت'}</td>
                  <td>
                    <Menu label={'کارهای ' + t.full_name} items={[
                      r?.submitted_at && { label: 'دیدن گزارش', icon: 'eye', onClick: () => setOpen(t.id) },
                      ok && { label: r?.sent_at ? 'ارسال دوبارهٔ لینک' : 'ارسال لینک', icon: 'send', onClick: () => openSend([t.id]) },
                      ok && r?.sent_at && !r.revoked_at && { label: 'یادآوری', icon: 'mail', onClick: () => openSend([t.id], 'reminder') },
                      r?.sent_at && !r.revoked_at && !r.submitted_at && { label: 'لغو لینک', icon: 'ban', danger: true, onClick: () => revoke(t, r) },
                    ]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sheet && <SendSheet c={c} {...sheet} onSent={c.reloadW} onClose={() => { setSheet(null); setSel(new Set()); }} />}
      {cur && <ReportDetail a={a} t={cur} r={repOf(cur.id)} sess={sessOf(cur.id)} onClose={() => setOpen(null)} />}
    </>
  );
}

/* ---------- one row per class ---------- */
function ByClass({ a, stats }) {
  const [detail, setDetail] = useState(null);
  const lvT = [0, 0, 0, 0, 0, 0];
  for (const x of stats) x.lv.forEach((n, i) => { lvT[i] += n; });
  const anyLevel = lvT.some(Boolean);
  if (!stats.length) return <div className="emptybox"><strong>صنف فعالی نیست</strong>از بخش «صنف‌ها» یک صنف بسازید.</div>;
  return (
    <>
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>صنف</th><th>درس این هفته</th><th>حاضری</th>{anyLevel && <th>سطح شاگردان</th>}<th>نظر استاد</th></tr></thead>
          <tbody>
            {stats.map((x) => {
              const s = x.sess.find((y) => y.submitted_at);
              const ans = s && a.answerBySession.get(s.id);
              const isHeld = s && s.held !== false;
              return (
                <tr key={x.c.id}>
                  <td>{isHeld ? <button className="namebtn" onClick={() => setDetail(s)}>{x.c.name}</button> : <span className="nameline">{x.c.name}</span>}
                    <div className="muted small">{a.teacherById.get(x.c.teacher_id)?.full_name || 'بدون استاد'} · {MODE[x.c.mode]}</div></td>
                  <td>{!s ? <span className="muted">هنوز گزارشی نیامده</span> : isHeld ? ans?.lesson || '—' : <span className="pill ws-not_held">برگزار نشد</span>}</td>
                  <td><AttCell att={x.att} /></td>
                  {anyLevel && <td><LevelStack lv={x.lv} /></td>}
                  <td className="small">{ans?.rating != null ? <b>{fa(ans.rating)} از ۵</b> : <span className="muted">—</span>}{ans?.problems?.length ? <div style={{ color: 'var(--warn)' }}>{ans.problems.join('، ')}</div> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {anyLevel && (
        <div className="row small" style={{ gap: 14 }}>
          {LEVELS.slice(1).map((l) => <span key={l.n}><i className="dot" style={{ background: l.color }} />{l.short}: <b>{fa(lvT[l.n])}</b></span>)}
        </div>
      )}
      {detail && (
        <Sheet onClose={() => setDetail(null)} wide label="جزئیات صنف">
          <h2>{a.classById.get(detail.class_id)?.name}</h2>
          <SessionBody a={a} s={detail} />
          <div className="actions"><span /><button className="btn primary" onClick={() => setDetail(null)}>بستن</button></div>
        </Sheet>
      )}
    </>
  );
}

/* ---------- how reliably the teachers report (last 26 weeks) ---------- */
function Punctuality({ c }) {
  const rec = useMemo(() => reportRecords(c.w), [c.w]);
  const rows = c.teachers.filter((t) => rec.has(t.id)).map((t) => ({ t, ...rec.get(t.id) }))
    .sort((x, y) => (y.late + y.missing) - (x.late + x.missing) || (x.t.full_name || '').localeCompare(y.t.full_name || '', 'fa'));
  if (!rows.length) return null;
  return (
    <details className="more">
      <summary>نظم گزارش‌دهی استادان <span className="muted small">(۲۶ هفتهٔ اخیر)</span></summary>
      <div className="in">
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>استاد</th><th>سر وقت</th><th>با تأخیر</th><th>ثبت‌نشده</th><th>در جریان</th><th>درصد سر وقت</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const due = p.on + p.late + p.missing;
                return (
                  <tr key={p.t.id}>
                    <td className="nameline">{p.t.full_name}</td>
                    <td>{fa(p.on)}</td>
                    <td style={p.late ? { color: 'var(--warn)' } : undefined}>{fa(p.late)}</td>
                    <td style={p.missing ? { color: 'var(--danger)' } : undefined}>{fa(p.missing)}</td>
                    <td className="muted">{fa(p.open)}</td>
                    <td>{due ? <b>{fa(pct(p.on, due))}٪</b> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

/* ---------- details ---------- */
function ReportDetail({ a, t, r, sess, onClose }) {
  const list = [...sess].sort((x, y) => (a.classById.get(x.class_id)?.name || '').localeCompare(a.classById.get(y.class_id)?.name || '', 'fa'));
  return (
    <Sheet onClose={onClose} wide label="گزارش استاد">
      <h2>{t.full_name}</h2>
      <p className="muted small" style={{ margin: 0 }}>هفتهٔ {weekLabel(r.week_start)} · ثبت: {fdatetime(r.submitted_at)}{r.updated_at && r.updated_at !== r.submitted_at ? ` · آخرین ویرایش: ${fdatetime(r.updated_at)}` : ''}</p>
      {list.map((s) => (
        <div key={s.id} className="card">
          <div className="row sp"><h3>{a.classById.get(s.class_id)?.name || 'صنف حذف‌شده'}</h3>{s.held === false && <span className="pill ws-not_held">برگزار نشد</span>}</div>
          {s.held !== false && <SessionBody a={a} s={s} short />}
        </div>
      ))}
      <div className="card">
        <h3>درس منزل</h3>
        {r.home_lesson ? <p style={{ margin: 0 }}>{r.home_lesson_title}<br /><span className="muted">{fa(r.home_students)} شاگرد · {[...(r.home_days || [])].sort((x, y) => DAYS.indexOf(x) - DAYS.indexOf(y)).join('، ')}</span></p>
          : <p className="muted" style={{ margin: 0 }}>{r.home_lesson === false ? 'این هفته نداشت.' : 'پاسخی ثبت نشده است.'}</p>}
      </div>
      <div className="actions"><span /><button className="btn primary" onClick={onClose}>بستن</button></div>
    </Sheet>
  );
}

function SessionBody({ a, s, short }) {
  const ans = a.answerBySession.get(s.id);
  const ev = (a.evalsBySession.get(s.id) || []).map((e) => ({ ...e, st: a.studentById.get(e.student_id) })).sort((x, y) => (x.st?.full_name || '').localeCompare(y.st?.full_name || '', 'fa'));
  const detail = ev.some((e) => e.level || e.interested != null || e.note);
  const by = (k) => ev.filter((e) => e.attendance === k).map((e) => e.st?.full_name || '—');
  return (
    <>
      {!short && <p className="muted small" style={{ margin: 0 }}>{a.teacherById.get(s.teacher_id || a.classById.get(s.class_id)?.teacher_id)?.full_name || 'بدون استاد'} · {dayLabel(s.session_date)}</p>}
      <div className="dgrid">
        <div className="dbox wide"><span className="k">درس</span><span className="val" style={{ fontSize: 15 }}>{ans?.lesson || '—'}</span></div>
        {(ans?.rating != null || ans?.problems?.length > 0) && (
          <>
            <div className="dbox"><span className="k">نمرهٔ صنف</span><span className="val" style={{ fontSize: 15 }}>{ans.rating != null ? `${fa(ans.rating)} از ۵` : '—'}</span></div>
            <div className="dbox"><span className="k">مشکلات</span><span className="val" style={{ fontSize: 15 }}>{ans.problems?.length ? ans.problems.join('، ') : 'ندارد'}{ans.problem_note ? ` — ${ans.problem_note}` : ''}</span></div>
          </>
        )}
      </div>
      {ev.length === 0 ? <p className="muted small" style={{ margin: 0 }}>برای این صنف هنگام ثبت گزارش، شاگردی در فهرست نبود.</p> : detail ? (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>شاگرد</th><th>حاضری</th><th>سطح</th></tr></thead>
            <tbody>
              {ev.map((e) => (
                <tr key={e.student_id}>
                  <td>{e.st?.full_name || '—'}{e.note && <div className="muted small">{e.note}</div>}</td>
                  <td><span className="pill" style={{ '--pc': ATT[e.attendance].color }}>{ATT[e.attendance].label}</span></td>
                  <td>{e.level ? <LevelPill n={e.level} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="small" style={{ lineHeight: 2 }}>
          {['in_person', 'online', 'absent'].map((k) => by(k).length > 0 && <div key={k}><b style={{ color: ATT[k].color }}>{ATT[k].label} ({fa(by(k).length)}):</b> {by(k).join('، ')}</div>)}
        </div>
      )}
    </>
  );
}
