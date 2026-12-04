import { Donut, Icon, RoundPill, StatusPill, fa, fdate, pct, statusOf } from '../ui.jsx';
import { RoundPicker } from './AdminApp.jsx';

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
          <h1 className="ptitle glowtxt">{r ? r.title : 'هنوز پرسش‌نامه‌ای نساخته‌اید'}</h1>
          {r && <p className="plead"><RoundPill s={r.status} /> · ساخته‌شده در {fdate(r.created_at)}</p>}
        </div>
        <RoundPicker c={c} />
      </div>

      {!r ? (
        <div className="emptybox">
          <strong>از اینجا شروع کنید</strong>
          ۱) در «استادان» نام و ایمیل استادان را وارد کنید. ۲) در «پرسش‌نامه‌ها» یک دور بسازید و سؤال‌ها را بنویسید. ۳) دور را باز کنید و لینک‌ها را بفرستید.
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

function Kpi({ c, icon, v, l }) {
  return (
    <div className="kpi" style={{ '--c': c }}>
      <Icon name={icon} />
      <span className="v num">{fa(v)}</span>
      <span className="l">{l}</span>
    </div>
  );
}
