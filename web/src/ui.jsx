import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/* ---------- formatting ---------- */
// All dates are Gregorian (Afghan month names: جنوری، فبروری …), clock times in Pacific time.
export const LOC = 'fa-AF-u-ca-gregory';
export const TZ = 'America/Los_Angeles';
// "۳ دسمبر" / "۳ دسمبر ۲۰۲۶" / "۳ دسمبر، ۱۱:۳۰" — day before month, always
export function gdate(d, { tz = TZ, year = false, time = false } = {}) {
  const p = Object.fromEntries(new Intl.DateTimeFormat(LOC, { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month}${year ? ' ' + p.year : ''}${time ? `، ${p.hour}:${p.minute}` : ''}`;
}
export const fa = (n) => (n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('fa-AF'));
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const fdate = (d) => {
  if (!d) return '—';
  try {
    return gdate(new Date(d), { tz: /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? 'UTC' : TZ, year: true });
  } catch {
    return String(d).slice(0, 10);
  }
};
export const fdatetime = (d) => {
  if (!d) return '—';
  try {
    return gdate(new Date(d), { time: true });
  } catch {
    return String(d);
  }
};
export const initial = (name) => (String(name || '؟').trim()[0] || '؟');

/* ---------- icons (stroke icons, 24 grid) ---------- */
const P = {
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  check: 'M20 6 9 17l-5-5',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  plus: 'M12 5v14M5 12h14',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  up: 'm18 15-6-6-6 6',
  down: 'm6 9 6 6 6-6',
  x: 'M18 6 6 18M6 6l12 12',
  ban: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  chart: 'M18 20V10M12 20V4M6 20v-6',
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  archive: 'M21 8v13H3V8M1 3h22v5H1zM10 12h4',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  next: 'm15 6-6 6 6 6',
  prev: 'm9 6 6 6-6 6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  mail: 'M4 4h16v16H4zM22 6l-10 7L2 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  dots: 'M12 5h.01M12 12h.01M12 19h.01',
  calendar: 'M4 6h16v15H4zM4 10.5h16M8 3v4M16 3v4',
  screen: 'M3 4h18v12H3zM12 16v4M8 20h8',
  cap: 'M2 9.5 12 5l10 4.5L12 14zM6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5M22 9.5V15',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  panel: 'M4 4h16v16H4zM15 4v16',
  printer: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z',
  alert: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z',
};
export function Icon({ name, size, sw = 2, ...rest }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={P[name]} />
    </svg>
  );
}

/* ---------- admin page: title row + content ---------- */
export function Page({ title, lead, actions, children }) {
  return (
    <section className="page">
      <header className="pagehead">
        <div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>
        {actions && <div className="row">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
export function Loading() {
  return <div className="skel" role="status" aria-label="در حال بارگذاری"><i /><i /><i /></div>;
}

/* a few numbers in one strip: [value, label, note?] */
export function Nums({ items }) {
  return (
    <div className="nums">
      {items.filter(Boolean).map(([v, l, d], i) => <div key={i}><div className="v num">{v}</div><div className="l">{l}</div>{d && <div className="d">{d}</div>}</div>)}
    </div>
  );
}

/* ---------- «⋯» menu of a table row: [{label, icon, onClick, danger}] ---------- */
export function Menu({ items, label = 'کارهای دیگر' }) {
  const [at, setAt] = useState(null);
  const btn = useRef(null);
  const box = useRef(null);
  const list = items.filter(Boolean);
  useEffect(() => {
    if (!at) return undefined;
    box.current?.querySelector('button')?.focus();
    const off = (e) => { if (e.type !== 'pointerdown' || !box.current?.contains(e.target)) setAt(null); };
    const key = (e) => { if (e.key === 'Escape') { setAt(null); btn.current?.focus(); } };
    document.addEventListener('pointerdown', off);
    window.addEventListener('scroll', off, true);
    window.addEventListener('resize', off);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', off); window.removeEventListener('scroll', off, true);
      window.removeEventListener('resize', off); document.removeEventListener('keydown', key);
    };
  }, [at]);
  if (!list.length) return null;
  const open = () => {
    const r = btn.current.getBoundingClientRect();
    const h = list.length * 40 + 12;
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 210)), top: r.bottom + h > window.innerHeight ? Math.max(8, r.top - h) : r.bottom + 4 });
  };
  return (
    <>
      <button ref={btn} type="button" className="iconbtn" title={label} aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => (at ? setAt(null) : open())}><Icon name="dots" sw={3} /></button>
      {at && createPortal(
        <div ref={box} className="menu" role="menu" style={at}>
          {list.map((x) => (
            <button key={x.label} type="button" role="menuitem" className={x.danger ? 'danger' : ''} onClick={() => { setAt(null); x.onClick(); }}>
              <Icon name={x.icon} />{x.label}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}


export const PALETTE = ['var(--sec-m)', 'var(--on)', 'var(--sec-f)', 'var(--sec-k)', 'var(--sec-x)', 'var(--ember)', 'var(--sec-u)', 'var(--gold)'];

/* ---------- close the page after a form is done ---------- */
// Browsers only let a page close itself in some cases (e.g. opened from an email link).
// If it stays open, say plainly that the work is saved and the tab can be closed.
export function CloseButton({ className = 'btn primary big' }) {
  const [tried, setTried] = useState(false);
  const close = () => {
    try { window.close(); } catch { /* not allowed */ }
    setTimeout(() => setTried(true), 300);
  };
  if (tried) {
    return (
      <div className="closehint" role="status">
        <Icon name="check" sw={2.6} />
        <span>کار شما تمام و ذخیره شده است. اکنون این صفحه را ببندید یا به واتس‌اپ / ایمیل برگردید.</span>
      </div>
    );
  }
  return <button type="button" className={className} style={{ alignSelf: 'center' }} onClick={close}><Icon name="x" sw={2.4} />بستن صفحه</button>;
}

/* ---------- sheets, confirm, toast ---------- */
export function Sheet({ children, onClose, wide, label }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose?.(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={'sheet' + (wide ? ' wide' : '') + (wide === 'xl' ? ' xl' : '')} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  );
}

const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

export function UIProvider({ children }) {
  const [toast, setToast] = useState(null);
  const [dlg, setDlg] = useState(null);
  const timer = useRef(null);
  const notify = useCallback((msg) => {
    clearTimeout(timer.current);
    setToast(msg);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  const confirm = useCallback((opts) => new Promise((resolve) => setDlg({ ...opts, resolve })), []);
  const close = (v) => { dlg?.resolve(v); setDlg(null); };
  return (
    <UICtx.Provider value={{ notify, confirm }}>
      {children}
      {dlg && (
        <Sheet onClose={() => close(false)} label={dlg.title}>
          <h2>{dlg.title}</h2>
          {dlg.body && <div className="muted" style={{ whiteSpace: 'pre-line' }}>{dlg.body}</div>}
          <div className="actions">
            <button className="btn ghost" onClick={() => close(false)}>انصراف</button>
            <button className={'btn ' + (dlg.danger ? 'danger' : 'primary')} onClick={() => close(true)} autoFocus>{dlg.ok || 'تأیید'}</button>
          </div>
        </Sheet>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </UICtx.Provider>
  );
}

/* ---------- status of one teacher in one round ---------- */
export const STATUS = {
  none: { label: 'ارسال‌نشده', cls: 'st-none' },
  error: { label: 'خطای ایمیل', cls: 'st-error' },
  revoked: { label: 'لینک لغوشده', cls: 'st-revoked' },
  sent: { label: 'ارسال‌شده', cls: 'st-sent' },
  opened: { label: 'باز کرده', cls: 'st-opened' },
  answered: { label: 'پاسخ داده', cls: 'st-answered' },
};
export function statusOf(inv) {
  if (!inv) return 'none';
  if (inv.answered_at) return 'answered';
  if (inv.revoked_at) return 'revoked';
  if (inv.email_error && !inv.sent_at) return 'error';
  if (inv.opened_at) return 'opened';
  if (inv.sent_at) return 'sent';
  return inv.email_error ? 'error' : 'none';
}
export function StatusPill({ s }) {
  const v = STATUS[s];
  return <span className={'pill ' + v.cls}>{v.label}</span>;
}

export const ROUND_STATUS = {
  draft: { label: 'پیش‌نویس', cls: 'rs-draft' },
  open: { label: 'باز', cls: 'rs-open' },
  closed: { label: 'بسته', cls: 'rs-closed' },
};
export function RoundPill({ s }) {
  const v = ROUND_STATUS[s] || ROUND_STATUS.draft;
  return <span className={'pill ' + v.cls}>{v.label}</span>;
}

export const KIND = {
  single: 'یک گزینه (دایره‌ای)',
  multi: 'چند گزینه (چک‌باکس)',
  number: 'عدد',
  text: 'متن کوتاه',
};

/* ---------- weekly evaluation vocabulary ---------- */
export const LEVELS = [
  null,
  { n: 1, short: 'ضعیف', label: 'ضعیف / تنبل', color: 'var(--danger)' },
  { n: 2, short: 'متوسط', label: 'متوسط', color: 'var(--sec-u)' },
  { n: 3, short: 'علاقه‌مند', label: 'علاقه‌مند ولی هنوز توانا نیست', color: 'var(--sec-x)' },
  { n: 4, short: 'توانا', label: 'توانا', color: 'var(--ok)' },
  { n: 5, short: 'مربی', label: 'مربی (شاگردان خودش را درس می‌دهد)', color: 'var(--ember)' },
];
export function LevelPill({ n, short = true }) {
  if (!n) return <span className="pill" style={{ '--pc': 'var(--muted)' }}>نامعلوم</span>;
  const l = LEVELS[n];
  return <span className="pill" style={{ '--pc': l.color }}>{fa(n)} · {short ? l.short : l.label}</span>;
}
export const ATT = {
  in_person: { label: 'حضوری', color: 'var(--ok)' },
  online: { label: 'آنلاین', color: 'var(--on)' },
  absent: { label: 'غایب', color: 'var(--danger)' },
};
export const MODE = { in_person: 'حضوری', online: 'آنلاین' };
export const DAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

/* ---------- plain dates (YYYY-MM-DD), weeks start on Sunday ---------- */
const D0 = (s) => new Date(s + 'T12:00:00Z');
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D0(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekStartOf = (s) => addDays(s, -D0(s).getUTCDay());
export const dowOf = (s) => D0(s).getUTCDay();
export const dayLabel = (s) => `${DAYS[dowOf(s)]} ${gdate(D0(s), { tz: 'UTC' })}`;
export const weekLabel = (ws) => {
  const a = gdate(D0(ws), { tz: 'UTC' });
  const b = gdate(D0(addDays(ws, 6)), { tz: 'UTC', year: true });
  return `${a} تا ${b}`;
};

/* ---------- read past Supabase's 1000-row page size ---------- */
export async function selectAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/* ---------- small line chart for a student's level over weeks ---------- */
export function Spark({ points, w = 120, h = 30 }) {
  // points: [{x: index, y: 1..5 | null}]
  const pts = points.filter((p) => p.y != null);
  if (pts.length === 0) return <span className="muted small">—</span>;
  const n = Math.max(1, points.length - 1);
  const X = (i) => 4 + ((w - 8) * i) / n;
  const Y = (v) => h - 4 - ((h - 8) * (v - 1)) / 4;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const col = !prev ? 'var(--gold)' : last.y > prev.y ? 'var(--ok)' : last.y < prev.y ? 'var(--danger)' : 'var(--gold)';
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ direction: 'ltr', overflow: 'visible' }} aria-hidden="true">
      {[1, 3, 5].map((v) => <line key={v} x1="0" x2={w} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeDasharray="2 3" />)}
      <path d={d} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p) => <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r="2.4" fill={LEVELS[p.y].color} />)}
    </svg>
  );
}
