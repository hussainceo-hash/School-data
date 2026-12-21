import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '../supabase.js';
import { addDays, selectAll, weekStartOf } from '../ui.jsx';

/* ---------- loading ---------- */
export function useWeeklyData(weeks = 26) {
  const [w, setW] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(async () => {
    try {
      const { data: today, error: e0 } = await sb.rpc('w_today');
      if (e0) throw e0;
      const thisWeek = weekStartOf(today);
      const from = addDays(thisWeek, -7 * (weeks - 1));
      const [st, classes, students, sessions, answers, evals] = await Promise.all([
        sb.from('w_settings').select('*').eq('id', 1).maybeSingle(),
        selectAll(() => sb.from('w_classes').select('*').order('name').order('id')),
        selectAll(() => sb.from('w_students').select('*').order('full_name').order('id')),
        selectAll(() => sb.from('w_sessions')
          .select('id,class_id,teacher_id,session_date,week_start,deadline,revoked_at,sent_at,opened_at,submitted_at,updated_at,reminded_at,email_error,held')
          .gte('week_start', from).order('session_date').order('id')),
        selectAll(() => sb.from('w_session_answers').select('session_id,lesson,rating,problems,problem_note,home_lesson,home_lesson_title,home_students,home_days,w_sessions!inner(week_start)')
          .gte('w_sessions.week_start', from).order('session_id')),
        selectAll(() => sb.from('w_evals').select('session_id,student_id,attendance,level,interested,note,w_sessions!inner(week_start)')
          .gte('w_sessions.week_start', from).order('session_id').order('student_id')),
      ]);
      if (st.error) throw st.error;
      // registration links (05-register.sql); an older database simply has none
      const reg = await sb.from('w_reg_links').select('id,teacher_id,created_at,expires_at,revoked_at,sent_at,opened_at,used_at,email_error').order('created_at', { ascending: false }).limit(1000);
      const regLinks = reg.error ? [] : reg.data;
      // weekly reports, one per teacher per week (10-weekly-report.sql)
      const rep = await sb.from('w_reports').select('id,teacher_id,week_start,deadline,revoked_at,sent_at,opened_at,submitted_at,updated_at,reminded_at,email_error,home_lesson,home_lesson_title,home_students,home_days')
        .gte('week_start', from).order('week_start').limit(5000);
      const reports = rep.error ? [] : rep.data;
      setW({ today, thisWeek, from, weeks, settings: st.data, classes, students, sessions, answers, evals, regLinks, regReady: !reg.error, reports, reportsReady: !rep.error });
      setErr(null);
    } catch (e) {
      setErr(e.message || String(e));
    }
  }, [weeks]);
  useEffect(() => { load(); }, [load]);
  useRefreshOnReturn(load);
  return { w, err, reload: load };
}

// Fresh data whenever the admin comes back to this tab/window. The browser
// fires two events for one return, so a second call within 5 seconds is skipped.
export function useRefreshOnReturn(load) {
  const last = useRef(0);
  useEffect(() => {
    const on = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last.current < 5000) return;
      last.current = Date.now();
      load();
    };
    document.addEventListener('visibilitychange', on);
    window.addEventListener('focus', on);
    return () => { document.removeEventListener('visibilitychange', on); window.removeEventListener('focus', on); };
  }, [load]);
}

/* ---------- session status ---------- */
export const WSTATUS = {
  upcoming: 'روز صنف نرسیده',
  unsent: 'لینک نرفته',
  error: 'خطای ایمیل',
  revoked: 'لینک لغوشده',
  sent: 'باز نکرده',
  opened: 'باز کرده، جواب نداده',
  done: 'جواب داده',
  late_done: 'جواب با تأخیر',
  late: 'مهلت گذشته',
  not_held: 'برگزار نشد',
};
/* ---------- indexes + analysis ---------- */
export function analyse(w, teachers) {
  const classById = new Map(w.classes.map((c) => [c.id, c]));
  const studentById = new Map(w.students.map((s) => [s.id, s]));
  const teacherById = new Map(teachers.map((t) => [t.id, t]));
  const sessionById = new Map(w.sessions.map((s) => [s.id, s]));
  const answerBySession = new Map(w.answers.map((a) => [a.session_id, a]));
  const evalsBySession = new Map();
  const evalsByStudent = new Map();
  for (const e of w.evals) {
    const s = sessionById.get(e.session_id);
    if (!s) continue;
    const row = { ...e, session_date: s.session_date, week_start: s.week_start };
    (evalsBySession.get(e.session_id) || evalsBySession.set(e.session_id, []).get(e.session_id)).push(row);
    (evalsByStudent.get(e.student_id) || evalsByStudent.set(e.student_id, []).get(e.student_id)).push(row);
  }
  for (const l of evalsByStudent.values()) l.sort((a, b) => (a.session_date < b.session_date ? -1 : 1));

  const weekList = [];
  for (let ws = w.from; ws <= w.thisWeek; ws = addDays(ws, 7)) weekList.push(ws);

  // per student, per week: last level that week, and whether they were absent in every evaluated session
  const series = new Map();
  for (const s of w.students) {
    const ev = evalsByStudent.get(s.id) || [];
    const byWeek = weekList.map((ws) => {
      const list = ev.filter((e) => e.week_start === ws);
      if (!list.length) return { ws, level: null, evaluated: false, absentAll: false, present: 0, total: 0, interested: null };
      const lv = list.filter((e) => e.level != null);
      const present = list.filter((e) => e.attendance !== 'absent').length;
      const intr = list.filter((e) => e.interested != null);
      return {
        ws, evaluated: true, level: lv.length ? lv[lv.length - 1].level : null,
        absentAll: present === 0, present, total: list.length,
        interested: intr.length ? intr[intr.length - 1].interested : null,
      };
    });
    series.set(s.id, byWeek);
  }

  // highlights
  const absentStreak = [];
  const dropped = [];
  const readyMentors = [];
  for (const s of w.students.filter((x) => x.active)) {
    const byWeek = series.get(s.id);
    let streak = 0;
    for (let i = byWeek.length - 1; i >= 0; i--) {
      if (!byWeek[i].evaluated) continue; // class not evaluated that week: no information
      if (byWeek[i].absentAll) streak++;
      else break;
    }
    if (streak >= 2) absentStreak.push({ s, streak });
    const levels = (evalsByStudent.get(s.id) || []).filter((e) => e.level != null);
    // dropped: the most recent change of level was downward, and it happened in the last 4 weeks
    if (levels.length >= 2) {
      const b = levels[levels.length - 1].level;
      let i = levels.length - 1;
      while (i > 0 && levels[i - 1].level === b) i--;
      if (i > 0 && levels[i - 1].level > b && levels[i].week_start >= addDays(w.thisWeek, -21)) {
        dropped.push({ s, from: levels[i - 1].level, to: b, date: levels[i].session_date });
      }
    }
    const last3 = levels.slice(-3);
    if (s.level !== 5 && last3.length === 3 && last3.every((e) => e.level === 4 && e.interested === true)) readyMentors.push({ s });
  }
  absentStreak.sort((a, b) => b.streak - a.streak);

  return { classById, studentById, teacherById, sessionById, answerBySession, evalsBySession, evalsByStudent, weekList, series, absentStreak, dropped, readyMentors };
}

/* per class, for one week */
export function weekClassStats(w, a, ws) {
  const out = [];
  for (const c of w.classes) {
    const sess = w.sessions.filter((s) => s.class_id === c.id && s.week_start === ws).sort((x, y) => (x.session_date < y.session_date ? -1 : 1));
    if (!sess.length && !c.active) continue;
    const att = { in_person: 0, online: 0, absent: 0 };
    const lv = [0, 0, 0, 0, 0, 0];
    let ratingSum = 0;
    let ratingN = 0;
    for (const s of sess) {
      for (const e of a.evalsBySession.get(s.id) || []) {
        att[e.attendance]++;
        if (e.level) lv[e.level]++;
      }
      const ans = a.answerBySession.get(s.id);
      if (ans && ans.rating != null) { ratingSum += ans.rating; ratingN++; }
    }
    out.push({ c, sess, att, lv, rating: ratingN ? ratingSum / ratingN : null });
  }
  return out;
}

/* weekly report of one teacher: same status names as a session */
export function reportStatus(r) {
  if (!r) return 'unsent';
  const now = Date.now();
  if (r.submitted_at) return new Date(r.submitted_at) > new Date(r.deadline) ? 'late_done' : 'done';
  if (now > new Date(r.deadline).getTime()) return 'late';
  if (r.revoked_at) return 'revoked';
  if (r.email_error && !r.sent_at) return 'error';
  if (r.opened_at) return 'opened';
  if (r.sent_at) return 'sent';
  return 'unsent';
}

/* how each teacher has kept up with the weekly reports: Map teacher_id → {on, late, missing, open} */
export function reportRecords(w) {
  const out = new Map();
  for (const r of w.reports) {
    if (!r.submitted_at && (!r.sent_at || r.revoked_at)) continue;
    const p = out.get(r.teacher_id) || { on: 0, late: 0, missing: 0, open: 0 };
    const st = reportStatus(r);
    p[st === 'done' ? 'on' : st === 'late_done' ? 'late' : st === 'late' ? 'missing' : 'open']++;
    out.set(r.teacher_id, p);
  }
  return out;
}
