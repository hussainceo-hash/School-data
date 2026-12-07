import { useState } from 'react';
import { linkExpired, sb } from '../supabase.js';
import { Icon } from '../ui.jsx';

const appUrl = () => window.location.origin + window.location.pathname;

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(linkExpired ? 'این لینک قبلاً باز شده یا کهنه است. «رمز را فراموش کرده‌اید؟» را بزنید و یک لینک تازه بخواهید.' : null);

  async function submit(e) {
    e.preventDefault();
    setErr(null); setMsg(null); setBusy(true);
    if (mode === 'login') {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setErr('ایمیل یا رمز درست نیست.');
    } else {
      // Same message whether or not the address exists.
      // No '#admin' here: Supabase appends '#access_token=...' to this URL, and a
      // second '#' hides the token, so the link would land on the login form.
      await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: appUrl() });
      setMsg('اگر این ایمیل مدیر باشد، لینک بازیابی رمز برایش فرستاده شد.');
    }
    setBusy(false);
  }

  return (
    <div className="center-page">
      <form className="cover-card" onSubmit={submit}>
        <div className="orb" />
        <div className="bigicon"><Icon name="shield" /></div>
        <div>
          <div className="kicker">مرکز آموزشی</div>
          <h1>{mode === 'login' ? 'ورود مدیران' : 'بازیابی رمز'}</h1>
        </div>
        <div className="form">
          <label>ایمیل<input className="ltr" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {mode === 'login' && (
            <label>رمز<input className="ltr" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          )}
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        {msg && <div className="banner">{msg}</div>}
        <button className="btn primary big" disabled={busy} style={{ justifyContent: 'center' }}>
          {busy ? '…' : mode === 'login' ? 'ورود' : 'فرستادن لینک'}
        </button>
        <button type="button" className="btn ghost sm" style={{ alignSelf: 'center', border: 'none' }}
          onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setErr(null); setMsg(null); }}>
          {mode === 'login' ? 'رمز را فراموش کرده‌اید؟' : 'بازگشت به ورود'}
        </button>
      </form>
    </div>
  );
}

export function SetPassword({ kind, tokenHash, onDone, onRestart }) {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  async function submit(e) {
    e.preventDefault();
    if (p1.length < 8) return setErr('رمز باید حداقل ۸ نویسه باشد.');
    if (p1 !== p2) return setErr('دو رمز یکی نیستند.');
    setBusy(true);
    if (tokenHash) {
      // the email link's token is spent here, not when the link was opened
      const { error: vErr } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: kind });
      if (vErr) {
        setBusy(false);
        return setErr(/expired|invalid/i.test(vErr.message)
          ? 'این لینک کهنه شده یا قبلاً با آن رمز گذاشته شده است. یک لینک تازه بخواهید.'
          : 'لینک کار نکرد: ' + vErr.message);
      }
    }
    const { error } = await sb.auth.updateUser({ password: p1 });
    setBusy(false);
    if (error) return setErr('رمز ذخیره نشد: ' + error.message);
    onDone();
  }
  return (
    <div className="center-page">
      <form className="cover-card" onSubmit={submit}>
        <div className="orb" />
        <div className="bigicon"><Icon name="lock" /></div>
        <h1>{kind === 'invite' ? 'خوش آمدید' : 'رمز جدید'}</h1>
        <p className="muted" style={{ margin: 0 }}>{kind === 'invite' ? 'برای ورودهای بعدی یک رمز انتخاب کنید.' : 'رمز جدید خود را وارد کنید.'}</p>
        <div className="form">
          <label>رمز جدید<input className="ltr" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></label>
          <label>تکرار رمز<input className="ltr" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary big" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? '…' : 'ذخیرهٔ رمز'}</button>
        {tokenHash && onRestart && (
          <button type="button" className="btn ghost sm" style={{ alignSelf: 'center', border: 'none' }} onClick={onRestart}>بازگشت به ورود</button>
        )}
      </form>
    </div>
  );
}

export function ChangePassword() {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function submit(e) {
    e.preventDefault();
    setMsg(null);
    if (p1.length < 8) return setMsg({ err: 'رمز باید حداقل ۸ نویسه باشد.' });
    if (p1 !== p2) return setMsg({ err: 'دو رمز یکی نیستند.' });
    setBusy(true);
    const { error } = await sb.auth.updateUser({ password: p1 });
    setBusy(false);
    if (error) return setMsg({ err: error.message });
    setP1(''); setP2('');
    setMsg({ ok: 'رمز شما تغییر کرد.' });
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>تغییر رمز من</h3>
      <div className="form">
        <label>رمز جدید<input className="ltr" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        <label>تکرار رمز<input className="ltr" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></label>
      </div>
      {msg?.err && <p className="err">{msg.err}</p>}
      {msg?.ok && <div className="banner">{msg.ok}</div>}
      <div><button className="btn primary sm" disabled={busy}>ذخیره</button></div>
    </form>
  );
}
