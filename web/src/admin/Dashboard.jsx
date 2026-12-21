import { useMemo } from 'react';
import { Icon, Nums, Page, addDays, dayLabel, fa, fdate, pct, statusOf, weekLabel } from '../ui.jsx';
import { analyse, weekClassStats } from './weekly.js';
import LinkStatus, { lastSentWeek } from './LinkStatus.jsx';
import { monthLabel, monthOfWeek, monthsWithData, nextSend } from './monthly.js';

export default function Dashboard({ c }) {
  const w = c.w;
  const a = useMemo(() => analyse(w, c.teachers), [w, c.teachers]);
  const week = lastSentWeek(w);
  const todo = useMemo(() => todos(c, a, week), [c, a, week]);
  const next = nextSend(w);
  const months = monthsWithData(w);

  if (!w.classes.length) return <Start c={c} />;

  const stats = weekClassStats(w, a, week);
  const sess = stats.flatMap((x) => x.sess).filter((s) => s.submitted_at);
  const held = sess.filter((s) => s.held !== false).length;
  const att = { in_person: 0, online: 0, absent: 0 };
  for (const x of stats) for (const k in att) att[k] += x.att[k];
  const n = att.in_person + att.online + att.absent;

  return (
    <Page title="داشبورد" lead={`${dayLabel(w.today)}`}>
      <LinkStatus c={c} week={week} />

      <div className="grid2 wide-first">
        <div className="card">
          <h3>نیاز به کار شما {todo.length > 0 && <span className="muted">({fa(todo.length)})</span>}</h3>
          {todo.length === 0 ? <p className="calm"><Icon name="check" />کار مانده‌ای نیست.</p> : (
            <ul className="todo">
              {todo.map((t) => (
                <li key={t.k} style={{ '--pc': t.color }}>
                  <span className="ic"><Icon name={t.icon} /></span>
                  <div className="tx"><b>{t.title}</b>{t.sub && <span>{t.sub}</span>}</div>
                  <button className="btn sm" onClick={() => c.go(...t.to)}>{t.act}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <h3>خودکار انجام می‌شود</h3>
          <ul className="todo">
            <li style={{ '--pc': next ? 'var(--ok)' : 'var(--sec-u)' }}>
              <span className="ic"><Icon name="send" /></span>
              <div className="tx"><b>ارسال بعدی لینک‌ها</b><span>{next ? `${dayLabel(next.day)}، ساعت ${fa(next.hour)}:۰۰` : 'ارسال خودکار خاموش است'}</span></div>
              <button className="btn sm" onClick={() => c.go('automation')}>تنظیم</button>
            </li>
            {months[0] && (
              <li style={{ '--pc': 'var(--gold)' }}>
                <span className="ic"><Icon name="screen" /></span>
                <div className="tx"><b>ارائهٔ {monthLabel(months[0])}</b><span>{months[0] === monthOfWeek(w.thisWeek) ? 'با هر گزارش به‌روز می‌شود' : 'آماده است'}</span></div>
                <button className="btn sm" onClick={() => c.go('present', months[0])}>دیدن</button>
              </li>
            )}
          </ul>
        </div>
      </div>

      <h2 className="sec">نتیجهٔ درس‌ها <small>هفتهٔ {weekLabel(week)}</small></h2>
      <Nums items={[
        [fa(held), 'درس برگزارشده', sess.length > held ? <span className="muted">{fa(sess.length - held)} درس برگزار نشد</span> : null],
        [n ? `${fa(pct(att.in_person + att.online, n))}٪` : '—', 'حاضری شاگردان', n ? <span className="muted">{fa(att.in_person)} حضوری · {fa(att.online)} آنلاین</span> : null],
        [fa(att.absent), 'شاگرد غایب'],
        [fa(w.students.filter((s) => s.active).length), 'شاگرد فعال', <span key="c" className="muted">در {fa(w.classes.filter((x) => x.active && !x.pending).length)} صنف</span>],
      ]} />
    </Page>
  );
}

/* ---------- only things the admin has to do; nothing to do = an empty list ---------- */
function todos(c, a, week) {
  const w = c.w;
  const out = [];
  const names = (l, k = 3) => l.slice(0, k).join('، ') + (l.length > k ? ` و ${fa(l.length - k)} نفر دیگر` : '');
  const pending = w.classes.filter((x) => x.pending);
  if (pending.length) out.push({ k: 'pending', icon: 'book', color: 'var(--warn)', title: `${fa(pending.length)} صنف منتظر تأیید`, sub: names(pending.map((x) => x.name)), act: 'بررسی', to: ['classes'] });

  if (!w.settings?.auto_send) out.push({ k: 'auto', icon: 'bolt', color: 'var(--danger)', title: 'ارسال خودکار خاموش است', sub: 'لینک‌های هفته‌وار خودکار نمی‌رود', act: 'روشن کردن', to: ['automation'] });

  const since = addDays(w.today, -14);
  const failed = [
    ...w.reports.filter((r) => r.week_start === week && r.email_error && !r.sent_at).map((r) => r.teacher_id),
    ...c.invitations.filter((i) => i.round_id === c.roundId && statusOf(i) === 'error').map((i) => i.teacher_id),
    ...w.regLinks.filter((l) => l.email_error && !l.sent_at && !l.revoked_at && String(l.created_at) > since).map((l) => l.teacher_id),
  ];
  const failedNames = [...new Set(failed)].map((id) => a.teacherById.get(id)?.full_name).filter(Boolean);
  if (failedNames.length) out.push({ k: 'mail', icon: 'alert', color: 'var(--danger)', title: `ایمیل به ${fa(failedNames.length)} استاد نرسید`, sub: names(failedNames), act: 'دیدن', to: ['automation', 'history'] });

  const noClass = c.teachers.filter((t) => t.active && !w.classes.some((x) => x.teacher_id === t.id && (x.active || x.pending)));
  if (noClass.length) out.push({ k: 'noclass', icon: 'users', color: 'var(--sec-u)', title: `${fa(noClass.length)} استاد هنوز صنف ندارند`, sub: names(noClass.map((t) => t.full_name)), act: 'دیدن', to: ['teachers'] });

  const empty = w.classes.filter((x) => x.active && !x.pending && !w.students.some((s) => s.class_id === x.id && s.active));
  if (empty.length) out.push({ k: 'empty', icon: 'cap', color: 'var(--sec-u)', title: `${fa(empty.length)} صنف شاگرد ثبت‌شده ندارد`, sub: names(empty.map((x) => x.name), 2), act: 'تکمیل', to: ['classes'] });

  if (a.absentStreak.length) out.push({ k: 'absent', icon: 'cap', color: 'var(--danger)', title: `${fa(a.absentStreak.length)} شاگرد دو هفته یا بیشتر غایب`, sub: names(a.absentStreak.map((x) => x.s.full_name)), act: 'دیدن', to: ['progress'] });

  if (c.round?.status === 'open') {
    const wait = c.invitations.filter((i) => i.round_id === c.roundId && ['sent', 'opened'].includes(statusOf(i))).length;
    if (wait) out.push({ k: 'survey', icon: 'list', color: 'var(--gold)', title: `${fa(wait)} استاد به پرسش‌نامه جواب نداده‌اند`, sub: c.round.title, act: 'یادآوری', to: ['survey', 'send'] });
  }
  return out;
}

function Start({ c }) {
  return (
    <Page title="داشبورد" lead={fdate(new Date())}>
      <div className="card">
        <h3>از اینجا شروع کنید</h3>
        <ul className="todo">
          <li style={{ '--pc': 'var(--gold)' }}><span className="ic"><b>{fa(1)}</b></span><div className="tx"><b>استادان را اضافه کنید</b><span>نام و ایمیل هر استاد</span></div><button className="btn sm primary" onClick={() => c.go('teachers')}>استادان</button></li>
          <li style={{ '--pc': 'var(--gold)' }}><span className="ic"><b>{fa(2)}</b></span><div className="tx"><b>صنف‌ها را بگیرید</b><span>لینک «ثبت صنف» را بفرستید تا خودشان صنف و شاگردانشان را بنویسند، بعد تأیید کنید</span></div><button className="btn sm" onClick={() => c.go('classes')}>صنف‌ها</button></li>
          <li style={{ '--pc': 'var(--gold)' }}><span className="ic"><b>{fa(3)}</b></span><div className="tx"><b>ارسال خودکار را روشن کنید</b><span>هر هفته لینک گزارش خودش می‌رود</span></div><button className="btn sm" onClick={() => c.go('automation')}>اتوماسیون</button></li>
        </ul>
      </div>
    </Page>
  );
}
