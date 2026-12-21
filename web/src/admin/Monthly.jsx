import { useMemo } from 'react';
import { Icon, LEVELS, Nums, Page, fa, pct, weekLabel } from '../ui.jsx';
import { LevelStack } from './Weekly.jsx';
import { analyse } from './weekly.js';
import { monthLabel, monthNotes, monthStats, monthsWithData, prevMonth } from './monthly.js';

// month in the address (#admin/monthly/2026-12), else the newest month with reports
export function useMonth(c, sub) {
  const w = c.w;
  return useMemo(() => {
    const months = monthsWithData(w);
    const m = months.includes(sub) ? sub : months[0] || null;
    if (!m) return { months, m: null };
    const a = analyse(w, c.teachers);
    const s = monthStats(w, a, m);
    const p = months.includes(prevMonth(m)) ? monthStats(w, a, prevMonth(m)) : null;
    return { months, m, s, prev: p, notes: monthNotes(s, p, w) };
  }, [w, c.teachers, sub]);
}

export function Diff({ now, was, unit = '' }) {
  if (now == null || was == null) return null;
  const d = now - was;
  if (!d) return <span className="muted">برابر با ماه پیش</span>;
  return <span className={d > 0 ? 'up' : 'down'}>{fa(Math.abs(d))}{unit} {d > 0 ? 'بیشتر' : 'کمتر'} از ماه پیش</span>;
}

export default function Monthly({ c, sub }) {
  const { months, m, s, prev, notes } = useMonth(c, sub);
  if (!m) {
    return (
      <Page title="گزارش‌های ماهوار">
        <div className="emptybox"><strong>هنوز گزارشی نرسیده</strong>بعد از رسیدن اولین گزارش هفته‌وار استادان، خلاصهٔ ماه اینجا خودکار ساخته می‌شود.</div>
      </Page>
    );
  }
  return (
    <Page title="گزارش‌های ماهوار" lead="از گزارش‌های هفته‌وار استادان خودکار ساخته می‌شود."
      actions={<>
        <select className="select" style={{ width: 'auto' }} aria-label="ماه" value={m} onChange={(e) => c.go('monthly', e.target.value)}>{months.map((x) => <option key={x} value={x}>{monthLabel(x)}</option>)}</select>
        <button className="btn primary" onClick={() => c.go('present', m)}><Icon name="screen" />ارائهٔ این ماه</button>
      </>}>
      <Nums items={[
        [<>{fa(s.R.got)} <small>از {fa(s.R.sent)}</small></>, 'گزارش رسیده', prev && <Diff now={pct(s.R.got, s.R.sent)} was={pct(prev.R.got, prev.R.sent)} unit="٪" />],
        [fa(s.held), 'درس برگزارشده', prev && <Diff now={s.held} was={prev.held} />],
        [s.att.rate == null ? '—' : `${fa(s.att.rate)}٪`, 'حاضری شاگردان', prev && <Diff now={s.att.rate} was={prev.att.rate} unit="٪" />],
        [fa(s.home.length), 'استاد با درس منزل', s.home.length > 0 && <span className="muted">{fa(s.home.reduce((n, x) => n + x.students, 0))} شاگرد</span>],
      ]} />

      <div className="grid2">
        <div className="card">
          <h3>خلاصهٔ {s.label}{s.running && <span className="muted small"> · ماه هنوز تمام نشده</span>}</h3>
          <ul className="plain">{notes.say.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div className="card">
          <h3>کارهای پیشنهادی</h3>
          {notes.next.length ? <ul className="plain">{notes.next.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="calm"><Icon name="check" />کار مانده‌ای دیده نشد.</p>}
        </div>
      </div>

      <h2 className="sec">هفته به هفته</h2>
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>هفته</th><th>گزارش رسیده</th><th style={{ width: '26%' }} aria-label="نمودار" /><th>درس</th><th>حاضری</th></tr></thead>
          <tbody>
            {s.weeks.map((x) => (
              <tr key={x.ws}>
                <td className="nameline">{weekLabel(x.ws)}</td>
                <td>{fa(x.got)} <span className="muted small">از {fa(x.sent)}</span></td>
                <td><div className="bar"><i style={{ width: pct(x.got, x.sent) + '%' }} /></div></td>
                <td>{fa(x.held)}</td>
                <td>{x.att.rate == null ? '—' : `${fa(x.att.rate)}٪`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="sec">استادان</h2>
      <div className="tblwrap">
        <table className="tbl">
          <thead><tr><th>استاد</th><th>گزارش رسیده</th><th>سر وقت</th><th>ثبت‌نشده</th><th>درس</th><th>حاضری</th></tr></thead>
          <tbody>
            {s.byTeacher.map((x) => (
              <tr key={x.t.id}>
                <td className="nameline">{x.t.full_name}</td>
                <td>{fa(x.got)} <span className="muted small">از {fa(x.sent)}</span></td>
                <td>{fa(x.on)}</td>
                <td style={x.missing ? { color: 'var(--danger)', fontWeight: 700 } : undefined}>{fa(x.missing)}</td>
                <td>{fa(x.held)}</td>
                <td>{x.att.rate == null ? '—' : `${fa(x.att.rate)}٪`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {s.byClass.length > 0 && (
        <>
          <h2 className="sec">صنف‌ها</h2>
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>صنف</th><th>درس برگزارشده</th><th>حاضری</th><th>درس‌های خوانده‌شده</th></tr></thead>
              <tbody>
                {s.byClass.map((x) => (
                  <tr key={x.c.id}>
                    <td><span className="nameline">{x.c.name}</span><div className="muted small">{x.teacher?.full_name || 'بدون استاد'}</div></td>
                    <td>{fa(x.held)}{x.off > 0 && <span className="small" style={{ color: 'var(--warn)' }}> · {fa(x.off)} برگزار نشد</span>}</td>
                    <td>{x.att.rate == null ? '—' : `${fa(x.att.rate)}٪`}</td>
                    <td className="small">{x.lessons.join('، ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(s.levels > 0 || s.absentees.length > 0) && (
        <div className="grid2">
          {s.levels > 0 && (
            <div className="card">
              <h3>سطح شاگردان</h3>
              <LevelStack lv={s.lv} />
              <div className="row small" style={{ gap: 12 }}>{LEVELS.slice(1).map((l) => <span key={l.n}><i className="dot" style={{ background: l.color }} />{l.short}: <b>{fa(s.lv[l.n])}</b></span>)}</div>
            </div>
          )}
          {s.absentees.length > 0 && (
            <div className="card">
              <h3>غایب، دو بار یا بیشتر</h3>
              <div className="hl">{s.absentees.map((x) => <div key={x.s.id} className="item"><span>{x.s.full_name} <span className="muted small">{x.c?.name}</span></span><b style={{ color: 'var(--danger)' }}>{fa(x.abs)} بار</b></div>)}</div>
            </div>
          )}
        </div>
      )}
    </Page>
  );
}
