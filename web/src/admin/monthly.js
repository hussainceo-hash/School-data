import { DAYS, LOC, addDays, dowOf, fa, pct } from '../ui.jsx';
import { reportStatus } from './weekly.js';

/* ---------- months ---------- */
// A week (Sunday–Saturday) belongs to the month that holds most of its days.
export const monthOfWeek = (ws) => addDays(ws, 3).slice(0, 7);
export const prevMonth = (m) => addDays(m + '-01', -1).slice(0, 7);
export function monthLabel(m) {
  const p = Object.fromEntries(new Intl.DateTimeFormat(LOC, { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .formatToParts(new Date(m + '-15T12:00:00Z')).map((x) => [x.type, x.value]));
  return `${p.month} ${p.year}`;
}
// months in which at least one report link was sent or one report arrived, newest first
export function monthsWithData(w) {
  const s = new Set();
  for (const r of w.reports) if (r.sent_at || r.submitted_at) s.add(monthOfWeek(r.week_start));
  for (const x of w.sessions) if (x.submitted_at) s.add(monthOfWeek(x.week_start));
  return [...s].sort().reverse();
}

/* ---------- all numbers of one month (monthly page and presentation read the same object) ---------- */
export function monthStats(w, a, m) {
  const inMonth = (x) => monthOfWeek(x.week_start) === m;
  const reports = w.reports.filter((r) => inMonth(r) && (r.submitted_at || (r.sent_at && !r.revoked_at)));
  const R = tally(reports);
  const sess = w.sessions.filter((s) => inMonth(s) && s.submitted_at);
  const held = sess.filter((s) => s.held !== false);
  const teacherOf = (s) => s.teacher_id || a.classById.get(s.class_id)?.teacher_id;

  const att = attOf(held, a);
  const weeks = a.weekList.filter((ws) => monthOfWeek(ws) === m && ws <= w.thisWeek).map((ws) => {
    const rs = tally(reports.filter((r) => r.week_start === ws));
    const hs = held.filter((s) => s.week_start === ws);
    return { ws, ...rs, held: hs.length, att: attOf(hs, a) };
  }).filter((x) => x.sent || x.held);

  const byTeacher = [...new Set([...reports.map((r) => r.teacher_id), ...sess.map(teacherOf)])].filter((id) => a.teacherById.get(id)).map((id) => {
    const own = held.filter((s) => teacherOf(s) === id);
    return { t: a.teacherById.get(id), ...tally(reports.filter((r) => r.teacher_id === id)), held: own.length, att: attOf(own, a) };
  }).sort((x, y) => y.missing - x.missing || (x.t.full_name || '').localeCompare(y.t.full_name || '', 'fa'));

  const byClass = w.classes.filter((c) => sess.some((s) => s.class_id === c.id)).map((c) => {
    const mine = sess.filter((s) => s.class_id === c.id);
    const h = mine.filter((s) => s.held !== false);
    const ans = h.map((s) => a.answerBySession.get(s.id)).filter(Boolean);
    const rated = ans.filter((x) => x.rating != null);
    return {
      c, teacher: a.teacherById.get(c.teacher_id), held: h.length, off: mine.length - h.length, att: attOf(h, a),
      lessons: [...new Set(ans.map((x) => x.lesson).filter(Boolean))],
      rating: rated.length ? rated.reduce((n, x) => n + x.rating, 0) / rated.length : null,
    };
  });

  // students: absences and last recorded level in this month
  const heldIds = new Set(held.map((s) => s.id));
  const absentees = [];
  const lv = [0, 0, 0, 0, 0, 0];
  for (const s of w.students) {
    const ev = (a.evalsByStudent.get(s.id) || []).filter((e) => heldIds.has(e.session_id));
    const abs = ev.filter((e) => e.attendance === 'absent').length;
    if (s.active && abs >= 2) absentees.push({ s, abs, total: ev.length, c: a.classById.get(s.class_id) });
    const last = ev.filter((e) => e.level != null).pop();
    if (last) lv[last.level]++;
  }
  absentees.sort((x, y) => y.abs - x.abs);

  const ratings = byClass.filter((x) => x.rating != null);
  const problems = {};
  for (const s of held) for (const p of a.answerBySession.get(s.id)?.problems || []) problems[p] = (problems[p] || 0) + 1;

  // family lessons («درس منزل»): the last answer of each teacher counts
  const home = new Map();
  for (const r of [...reports].sort((x, y) => (x.week_start < y.week_start ? -1 : 1))) {
    if (r.home_lesson) home.set(r.teacher_id, { t: a.teacherById.get(r.teacher_id), students: r.home_students || 0, title: r.home_lesson_title, days: [...(r.home_days || [])].sort((x, y) => DAYS.indexOf(x) - DAYS.indexOf(y)) });
  }

  return {
    m, label: monthLabel(m), R, weeks, sess: sess.length, held: held.length, off: sess.length - held.length, att,
    byTeacher, byClass, absentees, lv, levels: lv.reduce((x, y) => x + y, 0),
    rating: ratings.length ? ratings.reduce((n, x) => n + x.rating, 0) / ratings.length : null,
    problems: Object.entries(problems).sort((x, y) => y[1] - x[1]),
    home: [...home.values()].filter((x) => x.t),
    running: m === monthOfWeek(w.thisWeek),
  };
}

function tally(reports) {
  const R = { sent: reports.length, got: 0, on: 0, late: 0, missing: 0, open: 0 };
  for (const r of reports) {
    const st = reportStatus(r);
    if (st === 'done') { R.on++; R.got++; } else if (st === 'late_done') { R.late++; R.got++; } else if (st === 'late') R.missing++; else R.open++;
  }
  return R;
}
function attOf(sessions, a) {
  const t = { in_person: 0, online: 0, absent: 0 };
  for (const s of sessions) for (const e of a.evalsBySession.get(s.id) || []) t[e.attendance]++;
  const n = t.in_person + t.online + t.absent;
  return { ...t, n, rate: n ? pct(t.in_person + t.online, n) : null };
}

/* ---------- the month in sentences, and what to do next (made from the numbers only) ---------- */
export function monthNotes(s, prev, w) {
  const say = [];
  if (s.R.sent) {
    say.push(`از ${fa(s.R.sent)} لینک گزارش، ${fa(s.R.got)} گزارش رسید (${fa(pct(s.R.got, s.R.sent))}٪)${!s.R.got ? '' : s.R.late ? `؛ ${fa(s.R.on)} سر وقت و ${fa(s.R.late)} با تأخیر` : '؛ همه سر وقت'}.`);
  }
  if (s.sess) say.push(`${fa(s.held)} درس هفتگی برگزار شد${s.off ? ` و ${fa(s.off)} درس برگزار نشد` : ''}.`);
  if (s.att.rate != null) {
    const d = prev?.att.rate != null ? s.att.rate - prev.att.rate : null;
    say.push(`حاضری شاگردان ${fa(s.att.rate)}٪ بود${d == null ? '' : d === 0 ? '، برابر با ماه پیش' : `، ${fa(Math.abs(d))} واحد ${d > 0 ? 'بیشتر' : 'کمتر'} از ماه پیش`}.`);
  }
  if (s.home.length) say.push(`${fa(s.home.length)} استاد درس منزل داشتند، با ${fa(s.home.reduce((n, x) => n + x.students, 0))} شاگرد.`);
  if (s.problems.length) say.push(`مشکل پرتکرار: ${s.problems.slice(0, 2).map(([p, n]) => `${p} (${fa(n)} بار)`).join('، ')}.`);

  const next = [];
  const silent = s.byTeacher.filter((x) => x.missing).map((x) => x.t.full_name);
  if (silent.length) next.push(`پیگیری گزارش‌های ثبت‌نشده: ${list(silent)}.`);
  if (s.absentees.length) next.push(`تماس دربارهٔ غیبت: ${list(s.absentees.map((x) => x.s.full_name))}.`);
  const empty = w.classes.filter((c) => c.active && !c.pending && !w.students.some((x) => x.class_id === c.id && x.active)).map((c) => c.name);
  if (empty.length) next.push(`ثبت شاگردان صنف‌های بی‌شاگرد: ${list(empty)}.`);
  if (s.held && !s.levels) next.push('سطح شاگردان در این ماه ثبت نشده است؛ از استادان خواسته شود بخش «نظر بیشتر» را هم پر کنند.');
  return { say, next };
}
const list = (l, n = 4) => l.slice(0, n).join('، ') + (l.length > n ? ` و ${fa(l.length - n)} مورد دیگر` : '');

/* next automatic send, in the centre's own time zone */
export function nextSend(w) {
  const st = w.settings || {};
  if (!st.auto_send) return null;
  const dow = st.report_dow ?? 5;
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: st.tz || 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
  let day = addDays(w.thisWeek, dow);
  if (w.today > day || (w.today === day && Number(local) >= (st.send_hour ?? 18))) day = addDays(day, 7);
  return { day, dow: DAYS[dowOf(day)], hour: st.send_hour ?? 18 };
}
