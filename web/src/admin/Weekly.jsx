import { useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '../supabase.js';
import { ATT, DAYS, Icon, LEVELS, LevelPill, MODE, Sheet, addDays, dayLabel, fa, fdatetime, pct, useUI, weekLabel } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';
import LinkStatus from './LinkStatus.jsx';
import { WSTATUS, analyse, reportStatus, sessStatus, weekClassStats } from './weekly.js';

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
  return (
    <span className="small">
      <b style={{ color: 'var(--ok)' }}>{fa(pct(att.in_person, t))}٪</b> حضوری · <b style={{ color: 'var(--on)' }}>{fa(pct(att.online, t))}٪</b> آنلاین · <span style={{ color: 'var(--danger)' }}>{fa(pct(att.absent, t))}٪ غایب</span>
    </span>
  );
}

export default function Weekly({ c }) {
  const { notify, confirm } = useUI();
  const w = c.w;
  const [ws, setWs] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [detail, setDetail] = useState(null);
  const [sel, setSel] = useState(new Set());

  const week = ws || w?.thisWeek;
  const a = useMemo(() => (w ? analyse(w, c.teachers) : null), [w, c.teachers]);

  const tried = useRef(new Set());
  // make sure this (or a future) week has its class-day rows
  useEffect(() => {
    if (!w || !week || week < w.thisWeek) return;
    // any class with a teacher and days but no row yet this week (e.g. a class added after the week was set up)
    const missing = w.classes.filter((x) => x.active && x.teacher_id && x.days.length
      && !w.sessions.some((s) => s.class_id === x.id && s.week_start === week)).map((x) => x.id);
    if (!missing.length) return;
    const key = week + ':' + missing.sort().join(',');
    if (tried.current.has(key)) return; // ask once; nothing new to add means stop
    tried.current.add(key);
    sb.rpc('w_ensure_week', { p_week_start: week }).then(({ error, data }) => { if (!error && data) c.reloadW(); });
  }, [w, week]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!w) return <section className="panel"><p className="muted">در حال بارگذاری…</p></section>;
  const st = w.settings || {};
  const stats = weekClassStats(w, a, week);
  const sessions = stats.flatMap((x) => x.sess);
  const statusOf = (s) => sessStatus(s, w.today);
  const tot = { in_person: 0, online: 0, absent: 0 };
  const lvT = [0, 0, 0, 0, 0, 0];
  for (const x of stats) { for (const k in tot) tot[k] += x.att[k]; x.lv.forEach((n, i) => { lvT[i] += n; }); }
  const doneN = sessions.filter((s) => s.submitted_at).length;
  const lateN = sessions.filter((s) => ['late', 'late_done'].includes(statusOf(s))).length;
  const dueN = sessions.filter((s) => s.session_date <= w.today).length;
  const attT = tot.in_person + tot.online + tot.absent;

  // one weekly report per teacher (10-weekly-report.sql)
  const tchs = c.teachers.filter((t) => t.active && w.classes.some((x) => x.teacher_id === t.id && x.active && !x.pending));
  const repOf = (tid) => (w.reports || []).find((r) => r.teacher_id === tid && r.week_start === week);
  const canSend = (r) => week <= w.thisWeek && !r?.submitted_at && (!r || new Date(r.deadline).getTime() + (st.grace_days ?? 7) * 864e5 > Date.now());
  const selectable = tchs.filter((t) => canSend(repOf(t.id)));
  const toggle = (id) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  function openSend(ids, kind = 'invite') {
    setSheet({
      preview: { action: 'preview_reports', teacher_ids: ids, week_start: week, kind },
      send: { action: 'send_reports', teacher_ids: ids, week_start: week, kind },
      note: kind === 'reminder' ? 'یادآوری با لینک تازه؛ لینک قبلی از کار می‌افتد.' : 'هر استاد یک لینک برای گزارش همین هفته می‌گیرد (همهٔ صنف‌هایش در یک فرم)؛ لینک قبلیِ همین هفته از کار می‌افتد.',
    });
  }

  function approveAuto() {
    setSheet({
      preview: { action: 'preview_report_sample' },
      note: `از این پس هر هفته روز ${DAYS[st.report_dow ?? 5]} ساعت ${fa(st.send_hour ?? 18)}:۰۰ (وقت پاسفیک) همین ایمیل با لینک شخصی برای هر استادی که صنف دارد خودکار فرستاده می‌شود. اگر تا پایان یکشنبه ثبت نکند، یک بار یادآوری می‌گیرد و «دیر» علامت می‌خورد.`,
      confirmLabel: 'تأیید؛ از این پس خودکار بفرست',
      onConfirm: async () => {
        const { error } = await sb.from('w_settings').update({ auto_send: true, approved_at: new Date().toISOString(), approved_by: c.profile.id }).eq('id', 1);
        if (error) throw error;
        notify('ارسال خودکار روشن شد');
        c.reloadW();
      },
    });
  }

  async function setSetting(p) {
    const { error } = await sb.from('w_settings').update(p).eq('id', 1);
    if (error) return notify('خطا: ' + error.message);
    c.reloadW();
  }

  async function revoke(r) {
    const ok = await confirm({ title: 'لغو لینک', body: 'لینک گزارش این هفتهٔ این استاد از کار می‌افتد. بعداً می‌توانید دوباره بفرستید (با لینک تازه).', ok: 'لغو لینک', danger: true });
    if (!ok) return;
    const { error } = await sb.from('w_reports').update({ revoked_at: new Date().toISOString() }).eq('id', r.id);
    if (error) return notify('خطا: ' + error.message);
    c.reloadW();
  }

  const teacherOf = (s) => a.teacherById.get(s.teacher_id || a.classById.get(s.class_id)?.teacher_id);

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">ارزیابی هفته‌وار</div>
          <h1 className="ptitle">هفتهٔ {weekLabel(week)}</h1>
          <p className="plead">{week === w.thisWeek ? 'هفتهٔ جاری' : week > w.thisWeek ? 'هفتهٔ آینده' : 'هفتهٔ گذشته'} · یکشنبه تا شنبه، وقت پاسفیک</p>
        </div>
        <div className="weeknav">
          <button className="iconbtn" aria-label="هفتهٔ قبل" disabled={week <= w.from} onClick={() => { setWs(addDays(week, -7)); setSel(new Set()); }}><Icon name="prev" /></button>
          <button className="btn sm ghost" disabled={week === w.thisWeek} onClick={() => { setWs(null); setSel(new Set()); }}>این هفته</button>
          <button className="iconbtn" aria-label="هفتهٔ بعد" disabled={week >= addDays(w.thisWeek, 7)} onClick={() => { setWs(addDays(week, 7)); setSel(new Set()); }}><Icon name="next" /></button>
        </div>
      </div>

      <LinkStatus c={c} week={week} />

      {/* automation */}
      <div className="card" style={{ borderColor: st.auto_send ? 'var(--ok)' : 'var(--gold)' }}>
        <div className="row sp">
          <div>
            <h3>{st.auto_send ? 'ارسال خودکار روشن است' : 'ارسال خودکار خاموش است'}</h3>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {st.auto_send
                ? `تأییدشده در ${fdatetime(st.approved_at)}. هر هفته روز ${DAYS[st.report_dow ?? 5]} ساعت ${fa(st.send_hour)}:۰۰ برای هر استاد یک لینک گزارش فرستاده می‌شود؛ یادآوری یک‌باره بعد از مهلت (پایان یکشنبه) ساعت ${fa(st.reminder_hour)}:۰۰.`
                : 'یک بار نمونهٔ ایمیل را ببینید و تأیید کنید؛ بعد از آن هر هفته خودکار فرستاده می‌شود. تا آن وقت می‌توانید از جدول زیر دستی بفرستید.'}
            </p>
          </div>
          <div className="row">
            <label className="row small muted">روز ارسال
              <select className="select" style={{ width: 'auto' }} value={st.report_dow ?? 5} onChange={(e) => setSetting({ report_dow: Number(e.target.value) })}>
                {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
              </select>
            </label>
            <label className="row small muted">ساعت ارسال
              <select className="select" style={{ width: 'auto' }} value={st.send_hour ?? 18} onChange={(e) => setSetting({ send_hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fa(h)}:۰۰</option>)}
              </select>
            </label>
            <label className="row small muted">یادآوری
              <select className="select" style={{ width: 'auto' }} value={st.reminder_hour ?? 10} onChange={(e) => setSetting({ reminder_hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fa(h)}:۰۰</option>)}
              </select>
            </label>
            {st.auto_send
              ? <button className="btn" onClick={async () => { if (await confirm({ title: 'خاموش کردن', body: 'ایمیل‌های خودکار و یادآوری‌ها متوقف می‌شوند. برای روشن کردن دوباره باید پیش‌نمایش را تأیید کنید.', ok: 'خاموش شود' })) setSetting({ auto_send: false }); }}>خاموش کردن</button>
              : <button className="btn primary" onClick={approveAuto}><Icon name="eye" />پیش‌نمایش و تأیید</button>}
          </div>
        </div>
      </div>

      <div className="kpis k4">
        <div className="kpi" style={{ '--c': 'var(--ok)' }}><Icon name="check" /><span className="v">{fa(doneN)}<small style={{ fontSize: '0.4em' }}> از {fa(sessions.length)}</small></span><span className="l">روز صنفِ ارزیابی‌شده</span></div>
        <div className="kpi" style={{ '--c': 'var(--danger)' }}><Icon name="clock" /><span className="v">{fa(lateN)}</span><span className="l">دیر (ثبت‌نشده یا با تأخیر)</span></div>
        <div className="kpi" style={{ '--c': 'var(--on)' }}><Icon name="users" /><span className="v">{fa(pct(tot.in_person + tot.online, attT))}٪</span><span className="l">حاضری ({fa(pct(tot.in_person, attT))}٪ حضوری · {fa(pct(tot.online, attT))}٪ آنلاین)</span></div>
        <div className="kpi" style={{ '--c': 'var(--gold)' }}><Icon name="chart" /><span className="v">{fa(dueN - doneN > 0 ? dueN - doneN : 0)}</span><span className="l">روزِ گذشته بدون ارزیابی</span></div>
      </div>

      <div className="card">
        <h3>توزیع سطح‌ها در این هفته</h3>
        <LevelStack lv={lvT} />
        <div className="row small" style={{ gap: 12 }}>
          {LEVELS.slice(1).map((l) => <span key={l.n}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: l.color, marginLeft: 4 }} />{l.short}: <b>{fa(lvT[l.n])}</b></span>)}
        </div>
      </div>

      {/* one report per teacher */}
      <div className="row sp">
        <h3>گزارش استادان <span className="muted small">(یک لینک برای هر استاد در هفته)</span></h3>
        {selectable.length > 0 && (
          <div className="row">
            <button className="btn sm ghost" onClick={() => setSel(sel.size === selectable.length ? new Set() : new Set(selectable.map((t) => t.id)))}>{sel.size === selectable.length ? 'هیچ‌کدام' : 'انتخاب همه'}</button>
            <button className="btn sm primary" disabled={!sel.size} onClick={() => openSend([...sel])}><Icon name="send" />ارسال لینک ({fa(sel.size)})</button>
          </div>
        )}
      </div>
      {!w.reportsReady ? <div className="banner">اسکریپت <b>10-weekly-report.sql</b> را اجرا کنید.</div> : tchs.length === 0 ? <div className="emptybox">هیچ استاد فعالی صنف فعال ندارد.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th /><th>استاد</th><th>صنف‌ها</th><th>وضعیت</th><th>درس منزل</th><th /></tr></thead>
            <tbody>
              {tchs.map((t) => {
                const r = repOf(t.id);
                const status = reportStatus(r);
                const ok = canSend(r);
                const cls = w.classes.filter((x) => x.teacher_id === t.id && x.active && !x.pending);
                return (
                  <tr key={t.id}>
                    <td>{ok && <input type="checkbox" aria-label="انتخاب" checked={sel.has(t.id)} onChange={() => toggle(t.id)} style={{ accentColor: 'var(--ember)' }} />}</td>
                    <td><b>{t.full_name}</b><div className="muted small ltr">{t.email}</div></td>
                    <td className="small">{cls.map((x) => x.name).join('، ')}</td>
                    <td><span className={'pill ws-' + status} title={r?.email_error || ''}>{WSTATUS[status]}</span>{r?.reminded_at && <div className="muted small">یادآوری شد</div>}</td>
                    <td className="small">{r?.home_lesson == null ? '—' : r.home_lesson ? <>{r.home_lesson_title}<div className="muted">{fa(r.home_students)} شاگرد · {(r.home_days || []).join('، ')}</div></> : 'نداشت'}</td>
                    <td>
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        {ok && <button className="iconbtn" title={r?.sent_at ? 'ارسال دوباره' : 'ارسال'} aria-label="ارسال" onClick={() => openSend([t.id])}><Icon name="send" /></button>}
                        {ok && status === 'late' && <button className="iconbtn" title="یادآوری" aria-label="یادآوری" onClick={() => openSend([t.id], 'reminder')}><Icon name="mail" /></button>}
                        {r?.sent_at && !r.revoked_at && !r.submitted_at && <button className="iconbtn danger" title="لغو لینک" aria-label="لغو لینک" onClick={() => revoke(r)}><Icon name="ban" /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* per class: results */}
      <h3>صنف‌ها</h3>
      {stats.length === 0 ? <div className="emptybox">صنف فعالی نیست. از بخش «صنف‌ها» بسازید.</div> : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>صنف</th><th>روز</th><th>وضعیت</th><th>حاضری</th><th>سطح‌ها</th><th>نمره</th><th /></tr></thead>
            <tbody>
              {stats.map((x) => {
                if (!x.sess.length) {
                  return (
                    <tr key={x.c.id}>
                      <td><b>{x.c.name}</b><div className="muted small">{a.teacherById.get(x.c.teacher_id)?.full_name || 'بدون استاد'} · {MODE[x.c.mode]}</div></td>
                      <td colSpan={6} className="muted small">{!x.c.teacher_id ? 'استاد تعیین نشده' : 'هنوز گزارشی برای این هفته نیامده'}</td>
                    </tr>
                  );
                }
                return x.sess.map((s, i) => {
                  const status = statusOf(s);
                  const ev = a.evalsBySession.get(s.id) || [];
                  const att = { in_person: 0, online: 0, absent: 0 };
                  const lv = [0, 0, 0, 0, 0, 0];
                  for (const e of ev) { att[e.attendance]++; if (e.level) lv[e.level]++; }
                  const ans = a.answerBySession.get(s.id);
                  return (
                    <tr key={s.id}>
                      <td>{i === 0 && <><b>{x.c.name}</b><div className="muted small">{teacherOf(s)?.full_name || 'بدون استاد'} · {MODE[x.c.mode]}</div></>}</td>
                      <td className="small">{dayLabel(s.session_date)}</td>
                      <td><span className={'pill ws-' + status} title={s.email_error || ''}>{WSTATUS[status]}</span>{s.reminded_at && <div className="muted small">یادآوری شد</div>}</td>
                      <td><AttCell att={att} /></td>
                      <td><LevelStack lv={lv} /></td>
                      <td>{ans?.rating != null ? <b>{fa(ans.rating)}</b> : '—'}{ans?.problems?.length ? <div className="small" style={{ color: 'var(--warn)' }}>{ans.problems.join('، ')}</div> : null}</td>
                      <td>
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          {s.submitted_at && <button className="iconbtn" title="جزئیات" aria-label="جزئیات" onClick={() => setDetail(s)}><Icon name="eye" /></button>}
                        </div>
                      </td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}

      <Punctuality a={a} />

      {sheet && <SendSheet c={c} {...sheet} onSent={c.reloadW} onClose={() => { setSheet(null); setSel(new Set()); }} />}
      {detail && <SessionDetail a={a} s={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}

export function Punctuality({ a }) {
  const rows = [...a.punctual].sort((x, y) => (y.late + y.missing) - (x.late + x.missing));
  if (!rows.length) return null;
  return (
    <div className="card">
      <h3>استادان: به‌موقع یا دیر <span className="muted small">(۲۶ هفتهٔ اخیر)</span></h3>
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>استاد</th><th>به‌موقع</th><th>با تأخیر</th><th>ثبت‌نشده</th><th>در جریان</th><th>درصد به‌موقع</th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const due = p.on + p.late + p.missing;
              return (
                <tr key={p.teacher.id}>
                  <td><b>{p.teacher.full_name}</b></td>
                  <td style={{ color: 'var(--ok)' }}>{fa(p.on)}</td>
                  <td style={{ color: 'var(--warn)' }}>{fa(p.late)}</td>
                  <td style={{ color: 'var(--danger)' }}>{fa(p.missing)}</td>
                  <td className="muted">{fa(p.open)}</td>
                  <td>{due ? <b>{fa(pct(p.on, due))}٪</b> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SessionDetail({ a, s, onClose }) {
  const c = a.classById.get(s.class_id);
  const ans = a.answerBySession.get(s.id);
  const ev = (a.evalsBySession.get(s.id) || []).map((e) => ({ ...e, st: a.studentById.get(e.student_id) })).sort((x, y) => (x.st?.full_name || '').localeCompare(y.st?.full_name || '', 'fa'));
  return (
    <Sheet onClose={onClose} wide label="جزئیات ارزیابی">
      <h2>{c?.name} · {dayLabel(s.session_date)}</h2>
      <p className="muted small" style={{ margin: 0 }}>ثبت: {fdatetime(s.submitted_at)}{s.updated_at && s.updated_at !== s.submitted_at ? ` · آخرین ویرایش: ${fdatetime(s.updated_at)}` : ''}</p>
      {ans && (
        <div className="dgrid">
          <div className="dbox"><span className="k">نمرهٔ صنف</span><span className="val">{ans.rating != null ? `${fa(ans.rating)} از ۵` : '—'}</span></div>
          <div className="dbox"><span className="k">درس</span><span className="val" style={{ fontSize: 15 }}>{ans.lesson || '—'}</span></div>
          <div className="dbox"><span className="k">درس با فامیل</span><span className="val" style={{ fontSize: 15 }}>{ans.home_lesson == null ? '—' : ans.home_lesson ? `بلی${ans.home_lesson_title ? ' — ' + ans.home_lesson_title : ''}` : 'نخیر'}</span></div>
          {ans.home_lesson && (ans.home_students != null || ans.home_days?.length > 0) && (
            <div className="dbox"><span className="k">درس منزل: شاگردان و روزها</span><span className="val" style={{ fontSize: 15 }}>{ans.home_students != null ? `${fa(ans.home_students)} شاگرد` : '—'}{ans.home_days?.length ? ' · ' + ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].filter((d) => ans.home_days.includes(d)).join('، ') : ''}</span></div>
          )}
          <div className="dbox wide"><span className="k">مشکلات</span><span className="val" style={{ fontSize: 15 }}>{ans.problems?.length ? ans.problems.join('، ') : 'ندارد'}{ans.problem_note ? ` — ${ans.problem_note}` : ''}</span></div>
        </div>
      )}
      {ev.length === 0 ? <div className="emptybox">برای این روز ارزیابی شاگردی ثبت نشده؛ صنف هنگام ثبت، شاگرد فعالی نداشت.</div> : <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>شاگرد</th><th>حاضری</th><th>سطح</th><th>علاقه</th><th>یادداشت</th></tr></thead>
          <tbody>
            {ev.map((e) => (
              <tr key={e.student_id}>
                <td>{e.st?.full_name || '—'}</td>
                <td><span className="pill" style={{ '--pc': ATT[e.attendance].color }}>{ATT[e.attendance].label}</span></td>
                <td>{e.level ? <LevelPill n={e.level} /> : '—'}</td>
                <td>{e.interested == null ? '—' : e.interested ? 'بله' : 'نه'}</td>
                <td className="small">{e.note || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      <div className="actions"><span /><button className="btn primary" onClick={onClose}>بستن</button></div>
    </Sheet>
  );
}
