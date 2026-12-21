import { useCallback, useEffect, useMemo, useState } from 'react';
import { linkExpired, linkToken, sb } from '../supabase.js';
import { Icon, initial, selectAll } from '../ui.jsx';
import { Denied } from '../Denied.jsx';
import { Login, SetPassword } from './Auth.jsx';
import Dashboard from './Dashboard.jsx';
import Teachers from './Teachers.jsx';
import Survey from './Survey.jsx';
import Admins from './Admins.jsx';
import Classes from './Classes.jsx';
import Weekly from './Weekly.jsx';
import Progress from './Progress.jsx';
import { useWeeklyData } from './weekly.js';

export default function AdminApp({ showLogin, authLink }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(undefined);
  const [pwMode, setPwMode] = useState(authLink);
  const [token, setToken] = useState(linkToken);

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      // A reset link opened a second time comes back as #error_code=otp_expired
      // (the link is single-use). If the first open already signed this browser
      // in, show the new-password form again instead of the panel.
      if (linkExpired && data.session) setPwMode('recovery');
    });
    const { data } = sb.auth.onAuthStateChange((ev, s) => {
      setSession(s ?? null);
      if (ev === 'PASSWORD_RECOVERY') setPwMode('recovery');
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const uid = session?.user?.id;
  useEffect(() => {
    if (!uid) { setProfile(undefined); return; }
    let alive = true;
    sb.from('profiles').select('id,email,full_name,role,status').eq('id', uid).maybeSingle()
      .then(({ data }) => { if (alive) setProfile(data ?? null); });
    return () => { alive = false; };
  }, [uid]);

  // reset / invite link: show the new-password form first; the token is used on save
  if (token) {
    return <SetPassword kind={token.type} tokenHash={token.tokenHash}
      onDone={() => { setToken(null); setPwMode(null); history.replaceState(null, '', location.pathname + '#admin'); }}
      onRestart={() => { setToken(null); setPwMode(null); history.replaceState(null, '', location.pathname + '#admin'); }} />;
  }
  if (session === undefined) return null;
  // not signed in: always offer the sign-in form (teachers never need this page; they use their own links)
  if (!session) return <Login />;
  if (profile === undefined) return <div className="denied">در حال بارگذاری…</div>;
  const isOwner = profile?.role === 'owner';
  const isAdmin = isOwner || (profile?.role === 'deputy' && profile?.status === 'approved');
  if (!isAdmin) {
    return (
      <Denied>
        <button className="btn ghost sm" style={{ marginTop: 12 }} onClick={() => sb.auth.signOut()}>خروج</button>
      </Denied>
    );
  }
  if (pwMode) {
    return <SetPassword kind={pwMode} onDone={() => { setPwMode(null); history.replaceState(null, '', location.pathname + '#admin'); }} />;
  }
  return <Shell profile={profile} isOwner={isOwner} />;
}

/* ---------- data shared by all admin pages ---------- */
function useAdminData() {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      const [teachers, rounds, questions, invitations, answers] = await Promise.all([
        selectAll(() => sb.from('q_teachers').select('*').order('full_name').order('id')),
        selectAll(() => sb.from('q_rounds').select('*').order('created_at', { ascending: false }).order('id')),
        selectAll(() => sb.from('q_questions').select('*').order('position').order('id')),
        selectAll(() => sb.from('q_invitations').select('id,round_id,teacher_id,revoked_at,sent_at,opened_at,answered_at,email_error,created_at').order('id')),
        selectAll(() => sb.from('q_answers').select('*').order('invitation_id')),
      ]);
      setError(null);
      setD({ teachers, rounds, questions, invitations, answers });
    } catch (e) {
      setError(e.message || String(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  // fresh data whenever the admin comes back to this tab/window
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); };
  }, [load]);
  return { d, error, reload: load };
}

const TABS = [
  ['dash', 'داشبورد', 'home'],
  ['weekly', 'ارزیابی هفته', 'clock'],
  ['progress', 'پیشرفت شاگردان', 'up'],
  ['classes', 'صنف‌ها', 'book'],
  ['teachers', 'استادان', 'users'],
  ['survey', 'پرسش‌نامه', 'list'],
  ['admins', 'مدیران', 'shield'],
];

function Shell({ profile, isOwner }) {
  const { d, error, reload } = useAdminData();
  const { w, err: wErr, reload: reloadW } = useWeeklyData();
  const [tab, setTab] = useState('dash');
  const [sview, setSview] = useState('questions');
  // older links to 'rounds' / 'report' open the matching part of the questionnaire tab
  const go = useCallback((t, sub) => {
    const part = t === 'rounds' ? 'questions' : t === 'report' ? 'answers' : t === 'survey' ? sub : null;
    if (part) setSview(part);
    setTab(part ? 'survey' : t);
  }, []);
  const [roundId, setRoundId] = useState(null);

  // default round: the newest open one, else the newest
  useEffect(() => {
    if (!d) return;
    if (roundId && d.rounds.some((r) => r.id === roundId)) return;
    const open = d.rounds.find((r) => r.status === 'open');
    setRoundId((open || d.rounds[0])?.id ?? null);
  }, [d, roundId]);

  const ctx = useMemo(() => {
    if (!d) return null;
    const round = d.rounds.find((r) => r.id === roundId) || null;
    const invByTeacher = new Map(d.invitations.filter((i) => i.round_id === roundId).map((i) => [i.teacher_id, i]));
    const ansByInv = new Map(d.answers.map((a) => [a.invitation_id, a]));
    const questions = d.questions.filter((q) => q.round_id === roundId);
    return { ...d, round, roundId, setRoundId, invByTeacher, ansByInv, questions, reload, go, profile, isOwner, w, wErr, reloadW };
  }, [d, roundId, reload, go, profile, isOwner, w, wErr, reloadW]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logo">آ</div>
          <div><b>مرکز آموزشی</b><small>ارزیابی صنف‌ها</small></div>
        </div>
        <nav className="tabs" aria-label="بخش‌ها">
          {TABS.map(([id, label, icon]) => (
            <button key={id} className="thumb" aria-current={tab === id} onClick={() => setTab(id)}>
              <Icon name={icon} size={15} style={{ verticalAlign: '-2px', marginLeft: 6 }} />{label}
            </button>
          ))}
        </nav>
        <div className="who">
          <div className="avatar" title={profile.email}>{initial(profile.full_name || profile.email)}</div>
          <button className="navbtn" title="خروج" aria-label="خروج" onClick={() => sb.auth.signOut()}><Icon name="logout" size={16} /></button>
        </div>
      </header>

      {error && <div className="banner">خطا در خواندن داده‌ها: {error}. اگر جدول‌ها هنوز ساخته نشده‌اند، اسکریپت <b>02-questionnaire.sql</b> را در Supabase اجرا کنید.</div>}
      {!ctx && !error && <div className="panel"><p className="muted">در حال بارگذاری…</p></div>}
      {ctx && tab === 'dash' && <Dashboard c={ctx} />}
      {ctx && tab === 'weekly' && <Weekly c={ctx} />}
      {ctx && tab === 'progress' && <Progress c={ctx} />}
      {ctx && tab === 'classes' && <Classes c={ctx} />}
      {wErr && ['weekly', 'progress', 'classes'].includes(tab) && <div className="banner">خطا: {wErr}. اسکریپت <b>03-weekly.sql</b> را اجرا کنید.</div>}
      {ctx && tab === 'teachers' && <Teachers c={ctx} />}
      {ctx && tab === 'survey' && <Survey c={ctx} view={sview} setView={setSview} />}
      {ctx && tab === 'admins' && <Admins c={ctx} />}
    </div>
  );
}

export function RoundPicker({ c, label = 'دور' }) {
  if (!c.rounds.length) return null;
  return (
    <label className="row small muted">
      {label}
      <select className="select" style={{ width: 'auto', minWidth: 200 }} value={c.roundId ?? ''} onChange={(e) => c.setRoundId(e.target.value)}>
        {c.rounds.map((r) => (
          <option key={r.id} value={r.id}>{r.title} — {r.status === 'open' ? 'باز' : r.status === 'closed' ? 'بسته' : 'پیش‌نویس'}</option>
        ))}
      </select>
    </label>
  );
}
