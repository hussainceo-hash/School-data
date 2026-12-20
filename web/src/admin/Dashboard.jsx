import { useMemo } from 'react';
import { Donut, Icon, LEVELS, RoundPill, StatusPill, fa, fdate, pct, statusOf, weekLabel } from '../ui.jsx';
import { RoundPicker } from './AdminApp.jsx';
import { analyse, sessStatus, weekClassStats } from './weekly.js';
import { LevelStack } from './Weekly.jsx';
import LinkStatus, { lastSentWeek } from './LinkStatus.jsx';

export function roundCounts(c) {
  const active = c.teachers.filter((t) => t.active);
  const counts = { none: 0, error: 0, revoked: 0, sent: 0, opened: 0, answered: 0 };
  for (const t of active) counts[statusOf(c.invByTeacher.get(t.id))]++;
  const invited = active.length - counts.none;
  return { active, counts, invited };
}

export default function Dashboard({ c }) {
  const { active, counts, invited } = roundCounts(c);
  const r = c.round;
  const waiting = active.filter((t) => ['sent', 'opened', 'error'].includes(statusOf(c.invByTeacher.get(t.id))));
  const parts = [
    { label: 'پاسخ داده', value: counts.answered, color: 'var(--ok)' },
    { label: 'باز کرده', value: counts.opened, color: 'var(--on)' },
    { label: 'ارسال‌شده', value: counts.sent, color: 'var(--gold)' },
    { label: 'خطا / لغو', value: counts.error + counts.revoked, color: 'var(--danger)' },
    { label: 'ارسال‌نشده', value: counts.none, color: 'var(--sec-u)' },
  ];

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">داشبورد</div>
          <h1 className="ptitle glowtxt">این هفته</h1>
          {c.w && <p className="plead">{weekLabel(c.w.thisWeek)}</p>}
        </div>
      </div>
      {c.w && <LinkStatus c={c} week={lastSentWeek(c.w)} />}
      <WeekSummary c={c} />

      <div className="row sp" style={{ marginTop: 8 }}>
        <div>
          <div className="kicker">پرسش‌نامه</div>
          <h2 className="ptitle" style={{ fontSize: 26 }}>{r ? r.title : 'هنوز پرسش‌نامه‌ای نساخته‌اید'}</h2>
          {r && <p className="plead"><RoundPill s={r.status} /> · ساخته‌شده در {fdate(r.created_at)}</p>}
        </div>
        <RoundPicker c={c} />
      </div>

      {!r ? (
        <div className="emptybox">
          پرسش‌نامه جدا از ارزیابی هفته‌وار است: یک دور بسازید، سؤال‌ها را بنویسید، باز کنید و لینک‌ها را بفرستید.
          <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
            <button className="btn primary" onClick={() => c.go('rounds')}><Icon name="plus" />ساخت پرسش‌نامه</button>
            <button className="btn" onClick={() => c.go('teachers')}><Icon name="users" />افزودن استادان</button>
          </div>
        </div>
      ) : (
        <>
          <div className="kpis k4">
            <Kpi c="var(--gold)" icon="users" v={active.length} l="استاد فعال" />
            <Kpi c="var(--sec-m)" icon="send" v={invited} l="لینک فرستاده‌شده" />
            <Kpi c="var(--on)" icon="eye" v={counts.opened + counts.answered} l="باز کرده‌اند" />
            <Kpi c="var(--ok)" icon="check" v={counts.answered} l="پاسخ داده‌اند" />
          </div>

          <div className="grid2">
            <div className="card">
              <h3>وضعیت این دور</h3>
              <div className="row" style={{ gap: 20, alignItems: 'center' }}>
                <Donut parts={parts} total={active.length} size="150px" label={`${fa(pct(counts.answered, active.length))}٪`} />
                <div className="legend" style={{ flexDirection: 'column', fontSize: 14, gap: 6 }}>
                  {parts.map((p) => (
                    <span key={p.label}><i className="dot" style={{ background: p.color }} />{p.label}: <b>{fa(p.value)}</b></span>
                  ))}
                </div>
              </div>
            </div>
            <div className="card">
              <div className="row sp">
                <h3>هنوز پاسخ نداده‌اند <span className="muted">({fa(waiting.length)})</span></h3>
                {waiting.length > 0 && r.status === 'open' && (
                  <button className="btn sm primary" onClick={() => c.go('teachers')}><Icon name="refresh" />ارسال دوباره</button>
                )}
              </div>
              {waiting.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>{counts.answered ? 'همهٔ کسانی که لینک گرفته‌اند پاسخ داده‌اند.' : 'هنوز لینکی فرستاده نشده است.'}</p>
              ) : (
                <div className="tags" style={{ maxHeight: 180, overflow: 'auto' }}>
                  {waiting.map((t) => (
                    <span key={t.id} className="row" style={{ gap: 4 }}>{t.full_name} <StatusPill s={statusOf(c.invByTeacher.get(t.id))} /></span>
                  ))}
                </div>
              )}
              <div className="row" style={{ marginTop: 'auto' }}>
                <button className="btn sm" onClick={() => c.go('report')}><Icon name="chart" />دیدن گزارش</button>
                <button className="btn sm" onClick={() => c.go('rounds')}><Icon name="edit" />سؤال‌ها</button>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Kpi({ c, icon, v, l, raw }) {
  return (
    <div className="kpi" style={{ '--c': c }}>
      <Icon name={icon} />
      <span className="v num">{raw ? v : fa(v)}</span>
      <span className="l">{l}</span>
    </div>
  );
}

function WeekSummary({ c }) {
  const w = c.w;
  const a = useMemo(() => (w ? analyse(w, c.teachers) : null), [w, c.teachers]);
  if (c.wErr) return <div className="banner">ارزیابی هفته‌وار: {c.wErr}. اگر جدول‌ها هنوز ساخته نشده‌اند، اسکریپت <b>03-weekly.sql</b> را اجرا کنید.</div>;
  if (!w) return <p className="muted">در حال بارگذاری…</p>;
  const pendingN = w.classes.filter((x) => x.pending).length;
  const pendingBanner = pendingN > 0 && (
    <div className="banner">{fa(pendingN)} صنف که استادان ثبت کرده‌اند در انتظار تأیید شماست. <button className="btn sm primary" style={{ marginInlineStart: 8 }} onClick={() => c.go('classes')}>بررسی و تأیید</button></div>
  );
  if (!w.classes.some((x) => !x.pending)) {
    return (
      <>
      {pendingBanner}
      <div className="emptybox">
        <strong>از اینجا شروع کنید</strong>
        ۱) «استادان»: نام و ایمیل. ۲) «صنف‌ها»: «درخواست ثبت صنف از استادان» را بفرستید تا خودشان صنف و شاگردانشان را ثبت کنند (یا صنف‌های قبلی را وارد کنید)، بعد تأیید کنید. ۳) «ارزیابی هفته»: پیش‌نمایش ایمیل را ببینید و ارسال خودکار را تأیید کنید.
        <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
          <button className="btn primary" onClick={() => c.go('classes')}><Icon name="book" />صنف‌ها</button>
          <button className="btn" onClick={() => c.go('teachers')}><Icon name="users" />استادان</button>
        </div>
      </div>
      </>
    );
  }
  const stats = weekClassStats(w, a, w.thisWeek);
  const sess = stats.flatMap((x) => x.sess);
  const st = (s) => sessStatus(s, w.today);
  const done = sess.filter((s) => s.submitted_at).length;
  const late = sess.filter((s) => st(s) === 'late').length;
  const att = { in_person: 0, online: 0, absent: 0 };
  const lv = [0, 0, 0, 0, 0, 0];
  for (const x of stats) { for (const k in att) att[k] += x.att[k]; x.lv.forEach((n, i) => { lv[i] += n; }); }
  const attT = att.in_person + att.online + att.absent;
  const alerts = a.absentStreak.length + a.dropped.length;
  return (
    <>
      {pendingBanner}
      {!w.settings?.auto_send && (
        <div className="banner">ارسال خودکار ایمیل‌های هفته‌وار هنوز تأیید نشده. <button className="btn sm primary" style={{ marginInlineStart: 8 }} onClick={() => c.go('weekly')}>پیش‌نمایش و تأیید</button></div>
      )}
      <div className="kpis k4">
        <Kpi c="var(--ok)" icon="check" v={<>{fa(done)}<small style={{ fontSize: '0.4em' }}> از {fa(sess.length)}</small></>} l="روز صنف ارزیابی‌شده" raw />
        <Kpi c="var(--danger)" icon="clock" v={late} l="دیر و ثبت‌نشده" />
        <Kpi c="var(--on)" icon="users" v={`${fa(pct(att.in_person + att.online, attT))}٪`} l={`حاضری · ${fa(pct(att.online, attT))}٪ آنلاین`} raw />
        <Kpi c="var(--gold)" icon="heart" v={a.readyMentors.length} l="آمادهٔ مربی شدن" />
      </div>
      <div className="grid2">
        <div className="card">
          <h3>سطح‌ها در این هفته</h3>
          <LevelStack lv={lv} />
          <div className="row small" style={{ gap: 12 }}>
            {LEVELS.slice(1).map((l) => <span key={l.n}><i className="dot" style={{ background: l.color }} />{l.short}: <b>{fa(lv[l.n])}</b></span>)}
          </div>
          <button className="btn sm" style={{ marginTop: 'auto', alignSelf: 'flex-start' }} onClick={() => c.go('weekly')}><Icon name="chart" />جزئیات هفته</button>
        </div>
        <div className="card">
          <h3>نیاز به توجه <span className="muted">({fa(alerts)})</span></h3>
          {alerts === 0 ? <p className="muted small" style={{ margin: 0 }}>غیبت پیاپی یا افت سطحی دیده نشده.</p> : (
            <div className="hl">
              {a.absentStreak.slice(0, 5).map(({ s, streak }) => <div key={'a' + s.id} className="item"><span>{s.full_name}</span><b style={{ color: 'var(--danger)' }}>{fa(streak)} هفته غایب</b></div>)}
              {a.dropped.slice(0, 5).map(({ s, from, to }) => <div key={'d' + s.id} className="item"><span>{s.full_name}</span><span className="small">{LEVELS[from].short} ← <b style={{ color: LEVELS[to].color }}>{LEVELS[to].short}</b></span></div>)}
            </div>
          )}
          <button className="btn sm" style={{ marginTop: 'auto', alignSelf: 'flex-start' }} onClick={() => c.go('progress')}><Icon name="up" />پیشرفت شاگردان</button>
        </div>
      </div>
    </>
  );
}
