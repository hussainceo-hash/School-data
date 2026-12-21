import { useCallback, useEffect, useMemo, useState } from 'react';
import { linkExpired, linkToken, sb } from '../supabase.js';
import { Icon, Loading, fa, initial, selectAll } from '../ui.jsx';
import { Denied, Offline } from '../Denied.jsx';
import { Login, SetPassword } from './Auth.jsx';
import Dashboard from './Dashboard.jsx';
import Teachers from './Teachers.jsx';
import Survey from './Survey.jsx';
import Admins from './Admins.jsx';
import Classes from './Classes.jsx';
import Weekly from './Weekly.jsx';
import Progress from './Progress.jsx';
import Monthly from './Monthly.jsx';
import Present from './Present.jsx';
import Students from './Students.jsx';
import Automation from './Automation.jsx';
import Settings from './Settings.jsx';
import { useRefreshOnReturn, useWeeklyData } from './weekly.js';

export default function AdminApp({ showLogin, authLink }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(undefined);
  const [failed, setFailed] = useState(false); // the profile could not be read (no internet): not the same as "no access"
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
      .then(({ data, error }) => { if (!alive) return; setFailed(!!error); if (!error) setProfile(data ?? null); });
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
  if (failed && !profile) return <Offline />;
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
  useRefreshOnReturn(load);
  return { d, error, reload: load };
}

/* ---------- sidebar ---------- */
const NAV = [
  ['نمای کلی', [['dash', 'داشبورد', 'home']]],
  ['گزارش‌دهی', [
    ['weekly', 'گزارش‌های هفته‌وار', 'clock'],
    ['monthly', 'گزارش‌های ماهوار', 'calendar'],
    ['present', 'مرکز ارائهٔ گزارش‌ها', 'screen'],
    ['progress', 'پیشرفت شاگردان', 'chart'],
  ]],
  ['مدیریت آموزشی', [
    ['teachers', 'استادان', 'users'],
    ['students', 'شاگردان', 'cap'],
    ['classes', 'صنف‌ها', 'book'],
  ]],
  ['اتوماسیون', [['automation', 'مدیریت اتوماسیون', 'bolt']]],
  ['پرسش‌نامه‌ها', [['survey', 'پرسش‌نامه‌ها', 'list']]],
  ['تنظیمات', [
    ['admins', 'مدیران و صلاحیت‌ها', 'shield'],
    ['settings', 'تنظیمات سیستم', 'gear'],
  ]],
];
const LABEL = Object.fromEntries(NAV.flatMap(([, l]) => l.map(([id, label]) => [id, label])));
const PAGES = {
  dash: Dashboard, weekly: Weekly, monthly: Monthly, present: Present, progress: Progress, teachers: Teachers,
  students: Students, classes: Classes, automation: Automation, survey: Survey, admins: Admins, settings: Settings,
};

// The open page lives in the address (#admin/students, #admin/survey/send), so the
// browser's back button and a refresh keep the place. Teacher links (#t= #w= #k= #r=) are untouched.
function readPlace() {
  const m = window.location.hash.match(/^#admin\/([a-z]+)(?:\/([\w-]+))?$/);
  return m && PAGES[m[1]] ? { page: m[1], sub: m[2] || null } : { page: 'dash', sub: null };
}
const placeHash = (page, sub) => `#admin/${page}${sub ? '/' + sub : ''}`;

function Shell({ profile, isOwner }) {
  const { d, error, reload } = useAdminData();
  const { w, err: wErr, reload: reloadW } = useWeeklyData();
  const [{ page, sub }, setPlace] = useState(readPlace);
  const [open, setOpen] = useState(false); // phone: drawer
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('side') === 'mini'; } catch { return false; } });
  const [roundId, setRoundId] = useState(null);

  useEffect(() => {
    const on = () => { setPlace(readPlace()); setOpen(false); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => { document.title = `${LABEL[page]} — مرکز آموزشی`; }, [page]);
  useEffect(() => { try { localStorage.setItem('side', mini ? 'mini' : 'full'); } catch { /* private window */ } }, [mini]);
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);

  const go = useCallback((p, s) => { window.location.hash = placeHash(p, s); }, []);

  // default round: the newest open one, else the newest
  useEffect(() => {
    if (!d) return;
    if (roundId && d.rounds.some((r) => r.id === roundId)) return;
    const first = d.rounds.find((r) => r.status === 'open');
    setRoundId((first || d.rounds[0])?.id ?? null);
  }, [d, roundId]);

  const ctx = useMemo(() => {
    if (!d) return null;
    const round = d.rounds.find((r) => r.id === roundId) || null;
    const invByTeacher = new Map(d.invitations.filter((i) => i.round_id === roundId).map((i) => [i.teacher_id, i]));
    const ansByInv = new Map(d.answers.map((a) => [a.invitation_id, a]));
    const questions = d.questions.filter((q) => q.round_id === roundId);
    return { ...d, round, roundId, setRoundId, invByTeacher, ansByInv, questions, reload, go, profile, isOwner, w, wErr, reloadW };
  }, [d, roundId, reload, go, profile, isOwner, w, wErr, reloadW]);

  const pending = w ? w.classes.filter((x) => x.pending).length : 0;
  const Current = PAGES[page];
  const needsWeekly = !['survey', 'admins'].includes(page);

  return (
    <div className={'shell' + (mini ? ' mini' : '') + (open ? ' open' : '')}>
      <aside className="side" aria-label="منوی اصلی">
        <div className="top">
          <div className="mark" aria-hidden="true">آ</div>
          <div><b>مرکز آموزشی</b><small>گزارش و ارزیابی</small></div>
          <button className="sidebtn collapse" title={mini ? 'باز کردن منو' : 'جمع کردن منو'} aria-label={mini ? 'باز کردن منو' : 'جمع کردن منو'} onClick={() => setMini(!mini)}><Icon name="panel" /></button>
        </div>
        <nav>
          {NAV.map(([group, items]) => (
            <div className="grp" key={group}>
              <span>{group}</span>
              {items.map(([id, label, icon]) => (
                <a key={id} className="it" href={placeHash(id)} title={mini ? label : undefined} aria-label={label} aria-current={page === id ? 'page' : undefined} onClick={() => setOpen(false)}>
                  <Icon name={icon} /><span className="lbl">{label}</span>
                  {id === 'classes' && pending > 0 && <span className="cnt" title="در انتظار تأیید">{fa(pending)}</span>}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="foot">
          <div className="avatar" aria-hidden="true">{initial(profile.full_name || profile.email)}</div>
          <div className="nm"><b title={profile.email} dir="auto">{profile.full_name || profile.email}</b>{isOwner ? 'مدیر اصلی' : 'معاون'}</div>
          <button className="sidebtn" title="خروج" aria-label="خروج" onClick={() => sb.auth.signOut()}><Icon name="logout" /></button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />

      <div className="main">
        <div className="mbar">
          <button className="sidebtn" aria-label="باز کردن منو" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="menu" /></button>
          <b>{LABEL[page]}</b>
        </div>
        <main className="inner">
          {error && <div className="banner">داده‌ها خوانده نشد: {error} <button className="btn sm" onClick={reload}><Icon name="refresh" />تلاش دوباره</button></div>}
          {wErr && needsWeekly && <div className="banner">گزارش‌های هفته‌وار خوانده نشد: {wErr} <button className="btn sm" onClick={reloadW}><Icon name="refresh" />تلاش دوباره</button></div>}
          {(!ctx || (needsWeekly && !w)) ? (!error && !(wErr && needsWeekly) && <Loading />) : <Current c={ctx} sub={sub} />}
        </main>
      </div>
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
