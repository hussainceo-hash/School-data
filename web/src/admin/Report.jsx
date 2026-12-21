import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Donut, Icon, PALETTE, RoundPill, StatusPill, fa, fdate, fdatetime, pct, statusOf } from '../ui.jsx';
import { RoundPicker } from './AdminApp.jsx';

/* ---------- numbers behind the report ---------- */
export function roundCounts(c) {
  const active = c.teachers.filter((t) => t.active);
  const counts = { none: 0, error: 0, revoked: 0, sent: 0, opened: 0, answered: 0 };
  for (const t of active) counts[statusOf(c.invByTeacher.get(t.id))]++;
  const invited = active.length - counts.none;
  return { active, counts, invited };
}

function useReport(c) {
  return useMemo(() => {
    const { active, counts, invited } = roundCounts(c);
    const teacherById = new Map(c.teachers.map((t) => [t.id, t]));
    // everyone who answered this round (also teachers made inactive later)
    const rows = c.invitations
      .filter((i) => i.round_id === c.roundId)
      .map((i) => ({ inv: i, teacher: teacherById.get(i.teacher_id), ans: c.ansByInv.get(i.id) }))
      .filter((x) => x.teacher)
      .sort((a, b) => a.teacher.full_name.localeCompare(b.teacher.full_name, 'fa'));
    const answered = rows.filter((x) => x.ans);
    const perQ = c.questions.map((q) => {
      const vals = answered.map((x) => ({ who: x.teacher.full_name, v: x.ans.data?.[q.id] })).filter((x) => x.v != null && x.v !== '');
      if (q.kind === 'single' || q.kind === 'multi') {
        const tally = q.options.map((o) => ({ label: o, value: 0 }));
        for (const { v } of vals) for (const o of Array.isArray(v) ? v : [v]) {
          const t = tally.find((x) => x.label === o);
          if (t) t.value++;
        }
        return { q, n: vals.length, tally };
      }
      if (q.kind === 'number') {
        const nums = vals.map((x) => ({ ...x, v: Number(x.v) })).filter((x) => Number.isFinite(x.v)).sort((a, b) => b.v - a.v);
        const sum = nums.reduce((s, x) => s + x.v, 0);
        return { q, n: nums.length, nums, sum, avg: nums.length ? sum / nums.length : 0, min: nums.length ? nums[nums.length - 1].v : 0, max: nums.length ? nums[0].v : 0 };
      }
      return { q, n: vals.length, texts: vals };
    });
    const notes = answered.filter((x) => x.ans.note).map((x) => ({ who: x.teacher.full_name, note: x.ans.note }));
    return { active, counts, invited, rows, answered, perQ, notes };
  }, [c]);
}

/* ---------- CSV (opens in Excel with Persian text) ---------- */
function cell(v) {
  let s = v == null ? '' : Array.isArray(v) ? v.join('؛ ') : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formulas
  return '"' + s.replace(/"/g, '""') + '"';
}
function exportCsv(c, rep) {
  const head = ['نام استاد', 'ایمیل', 'وضعیت', 'تاریخ پاسخ', ...c.questions.map((q) => q.prompt), 'یادداشت'];
  const lines = [head.map(cell).join(',')];
  for (const t of rep.active.concat(rep.rows.map((x) => x.teacher).filter((t) => !t.active))) {
    const inv = c.invByTeacher.get(t.id);
    const ans = inv && c.ansByInv.get(inv.id);
    lines.push([
      t.full_name, t.email, STATUS_TXT[statusOf(inv)], ans ? new Date(ans.updated_at).toISOString().slice(0, 16).replace('T', ' ') : '',
      ...c.questions.map((q) => ans?.data?.[q.id]), ans?.note,
    ].map(cell).join(','));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `report-${(c.round.title || 'round').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const STATUS_TXT = { none: 'ارسال‌نشده', error: 'خطای ایمیل', revoked: 'لینک لغوشده', sent: 'ارسال‌شده', opened: 'باز کرده', answered: 'پاسخ داده' };

/* ---------- deck ---------- */
export default function Report({ c }) {
  const rep = useReport(c);
  const r = c.round;
  const slides = useMemo(() => {
    if (!r) return [];
    const s = [{ id: 'cover', label: 'شروع' }, { id: 'overview', label: 'خلاصه' }];
    rep.perQ.forEach((p, i) => s.push({ id: 'q' + i, label: `سؤال ${fa(i + 1)}`, p, i }));
    s.push({ id: 'notes', label: 'یادداشت‌ها' }, { id: 'table', label: 'چه کسی چه گفت' });
    return s;
  }, [r, rep]);
  const [idx, setIdx] = useState(0);
  const [entering, setEntering] = useState(true);
  const stage = useRef(null);
  const go = useCallback((n) => {
    setIdx((i) => Math.max(0, Math.min(slides.length - 1, typeof n === 'function' ? n(i) : n)));
    setEntering(false);
    requestAnimationFrame(() => setEntering(true));
  }, [slides.length]);
  useEffect(() => { setIdx(0); }, [c.roundId]);
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest('input,select,textarea') || document.querySelector('.overlay')) return;
      if (e.key === 'ArrowLeft') go((i) => i + 1);
      if (e.key === 'ArrowRight') go((i) => i - 1);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [go]);

  if (!r) {
    return (
      <section className="panel"><div className="corner" />
        <div className="emptybox"><strong>هنوز دوری نیست</strong>بعد از ساختن یک پرسش‌نامه و رسیدن پاسخ‌ها، گزارش اینجا دیده می‌شود.</div>
      </section>
    );
  }
  const cur = slides[Math.min(idx, slides.length - 1)];
  const total = slides.length;

  return (
    <div className="deckwrap">
      <div className="row sp">
        <RoundPicker c={c} />
        <div className="row">
          <button className="btn primary" onClick={() => exportCsv(c, rep)}><Icon name="download" />خروجی CSV</button>
        </div>
      </div>
      <div className="stage" ref={stage}>
        <div className={'slide active' + (entering ? ' enter' : '')} key={cur.id + c.roundId}>
          <div className="corner" />
          <SlideBody cur={cur} c={c} rep={rep} r={r} />
          {cur.id !== 'cover' && (
            <div style={{ position: 'absolute', insetInline: 'calc(var(--u)*4)', bottom: 'calc(var(--u)*1.6)' }} className="s-foot">
              <span>{r.title}</span><span><b>{fa(idx + 1)}</b> / {fa(total)}</span>
            </div>
          )}
        </div>
      </div>
      <nav className="nav" aria-label="اسلایدها">
        <button className="navbtn" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="اسلاید قبلی"><Icon name="prev" size={16} sw={2.4} /><span className="lbl">قبلی</span></button>
        <div className="thumbs">
          {slides.map((s, i) => (
            <button key={s.id} className="thumb" aria-current={i === idx} onClick={() => go(i)}><b>{fa(i + 1)}</b>{s.label}</button>
          ))}
        </div>
        <button className="navbtn" disabled={idx === total - 1} onClick={() => go(idx + 1)} aria-label="اسلاید بعدی"><span className="lbl">بعدی</span><Icon name="next" size={16} sw={2.4} /></button>
        <button className="navbtn" title="تمام‌صفحه" aria-label="تمام‌صفحه" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen?.())}><Icon name="full" size={16} /></button>
      </nav>
      <div className="keys">با کلیدهای ← → اسلاید عوض می‌شود</div>
    </div>
  );
}

function SlideBody({ cur, c, rep, r }) {
  if (cur.id === 'cover') {
    return (
      <div className="si cover">
        <div className="orb" /><div className="orb orb2" />
        <div className="kicker a" style={{ '--d': 0 }}>گزارش پرسش‌نامه</div>
        <h1 className="a glowtxt" style={{ '--d': 1 }}>{r.title}</h1>
        <p className="sub a" style={{ '--d': 2 }}><RoundPill s={r.status} /></p>
        <div className="row a" style={{ '--d': 3 }}>
          <span className="chipbig"><b>{fa(rep.invited)}</b>دعوت‌شده</span>
          <span className="chipbig"><b>{fa(rep.answered.length)}</b>پاسخ</span>
          <span className="chipbig"><b>{fa(pct(rep.answered.length, rep.invited))}٪</b>نرخ پاسخ</span>
        </div>
        <div className="date a" style={{ '--d': 4 }}>{fdate(new Date())}</div>
      </div>
    );
  }

  if (cur.id === 'overview') {
    const { counts } = rep;
    const parts = [
      { label: 'پاسخ داده', value: counts.answered, color: 'var(--ok)' },
      { label: 'باز کرده', value: counts.opened, color: 'var(--on)' },
      { label: 'ارسال‌شده', value: counts.sent, color: 'var(--gold)' },
      { label: 'خطا / لغو', value: counts.error + counts.revoked, color: 'var(--danger)' },
      { label: 'ارسال‌نشده', value: counts.none, color: 'var(--sec-u)' },
    ];
    return (
      <div className="si">
        <Head kicker="خلاصه" title="چند نفر پاسخ داده‌اند؟" lead={`از ${fa(rep.active.length)} استاد فعال`} />
        <div className="s-body">
          <div className="donutwrap" style={{ flex: 'none' }}>
            <div className="donut pop" style={{ width: 'calc(var(--u)*24)', height: 'calc(var(--u)*24)' }}>
              <DonutSvg parts={parts} total={rep.active.length} />
              <div className="center"><div><b>{fa(pct(counts.answered, rep.active.length))}٪</b><span>پاسخ داده‌اند</span></div></div>
            </div>
            <div className="seclist">
              {parts.map((p, i) => (
                <div key={p.label} className="secrow a" style={{ '--sc': p.color, '--d': i }}>
                  <span className="nm">{p.label}</span>
                  <div className="track"><i style={{ width: pct(p.value, rep.active.length) + '%', '--d': i }} /></div>
                  <span className="ct">{fa(p.value)}<small>نفر</small></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (cur.id === 'notes') {
    return (
      <div className="si">
        <Head kicker="یادداشت‌ها" title="آنچه استادان نوشته‌اند" lead={`${fa(rep.notes.length)} یادداشت`} />
        <div className="s-body">
          {rep.notes.length === 0 ? <div className="emptybox">هنوز یادداشتی نیست.</div> : (
            <div className="texts">{rep.notes.map((n, i) => <div key={i} className="t a" style={{ '--d': Math.min(i, 10) }}><b>{n.who}</b>{n.note}</div>)}</div>
          )}
        </div>
      </div>
    );
  }

  if (cur.id === 'table') {
    return (
      <div className="si">
        <Head kicker="جزئیات" title="چه کسی چه پاسخ داده" lead="برای همهٔ جزئیات، خروجی CSV را بگیرید" />
        <div className="s-body">
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>استاد</th><th>وضعیت</th>{c.questions.map((q, i) => <th key={q.id} title={q.prompt}>{fa(i + 1)}. {q.prompt.length > 26 ? q.prompt.slice(0, 26) + '…' : q.prompt}</th>)}<th>زمان</th></tr></thead>
              <tbody>
                {rep.rows.map(({ inv, teacher, ans }) => (
                  <tr key={inv.id}>
                    <td><b>{teacher.full_name}</b></td>
                    <td><StatusPill s={statusOf(inv)} /></td>
                    {c.questions.map((q) => {
                      const v = ans?.data?.[q.id];
                      return <td key={q.id}>{v == null ? <span className="muted">—</span> : Array.isArray(v) ? v.join('، ') : typeof v === 'number' ? fa(v) : v}</td>;
                    })}
                    <td className="muted">{fdatetime(ans?.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // one question
  const { p, i } = cur;
  const { q } = p;
  const lead = `${fa(p.n)} پاسخ${q.kind === 'multi' ? ' · هر نفر می‌توانست چند گزینه انتخاب کند' : ''}`;
  if (q.kind === 'single' || q.kind === 'multi') {
    const parts = p.tally.map((t, k) => ({ ...t, color: PALETTE[k % PALETTE.length] }));
    const top = Math.max(1, ...parts.map((x) => x.value));
    return (
      <div className="si">
        <Head kicker={`سؤال ${fa(i + 1)}`} title={q.prompt} lead={lead} />
        <div className="s-body">
          <div className="donutwrap" style={{ flex: 'none', gridTemplateColumns: q.kind === 'single' ? 'auto 1fr' : '1fr' }}>
            {q.kind === 'single' && (
              <div className="donut pop" style={{ width: 'calc(var(--u)*22)', height: 'calc(var(--u)*22)' }}>
                <DonutSvg parts={parts} total={p.n} />
                <div className="center"><div><b>{fa(p.n)}</b><span>پاسخ</span></div></div>
              </div>
            )}
            <div className="optbars">
              {parts.map((x, k) => (
                <div key={x.label} className="secrow a" style={{ '--sc': x.color, '--d': k }}>
                  <span className="nm" title={x.label}>{x.label}</span>
                  <div className="track"><i style={{ width: (q.kind === 'single' ? pct(x.value, p.n) : pct(x.value, top)) + '%', '--d': k }} /></div>
                  <span className="ct">{fa(x.value)}<small>{fa(pct(x.value, p.n))}٪</small></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (q.kind === 'number') {
    const top = Math.max(1, p.max);
    return (
      <div className="si">
        <Head kicker={`سؤال ${fa(i + 1)}`} title={q.prompt} lead={lead} />
        <div className="s-body">
          <div className="numstats">
            {[['جمع', p.sum, 'var(--gold)'], ['میانگین', Math.round(p.avg * 10) / 10, 'var(--on)'], ['کمترین', p.min, 'var(--sec-f)'], ['بیشترین', p.max, 'var(--ok)']].map(([l, v, col], k) => (
              <div key={l} className="kpi pop" style={{ '--c': col, '--d': k }}><span className="v num">{fa(p.n ? v : 0)}</span><span className="l">{l}</span></div>
            ))}
          </div>
          <div className="optbars">
            {p.nums.slice(0, 12).map((x, k) => (
              <div key={k} className="secrow a" style={{ '--sc': 'var(--sec-m)', '--d': k }}>
                <span className="nm" title={x.who}>{x.who}</span>
                <div className="track"><i style={{ width: pct(x.v, top) + '%', '--d': k }} /></div>
                <span className="ct">{fa(x.v)}</span>
              </div>
            ))}
            {p.nums.length > 12 && <span className="hint">و {fa(p.nums.length - 12)} نفر دیگر — جزئیات در اسلاید آخر و CSV</span>}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="si">
      <Head kicker={`سؤال ${fa(i + 1)}`} title={q.prompt} lead={lead} />
      <div className="s-body">
        {p.texts.length === 0 ? <div className="emptybox">هنوز پاسخی نیست.</div> : (
          <div className="texts">{p.texts.map((t, k) => <div key={k} className="t a" style={{ '--d': Math.min(k, 10) }}><b>{t.who}</b>{t.v}</div>)}</div>
        )}
      </div>
    </div>
  );
}

function Head({ kicker, title, lead }) {
  return (
    <div className="s-head">
      <div>
        <div className="kicker a">{kicker}</div>
        <h2 className="s-title a" style={{ '--d': 1 }}>{title}</h2>
      </div>
      {lead && <p className="s-lead a" style={{ '--d': 2 }}>{lead}</p>}
    </div>
  );
}

function DonutSvg({ parts, total }) {
  const sum = total || parts.reduce((s, p) => s + p.value, 0);
  const R = 15.915;
  let off = 0;
  return (
    <svg viewBox="0 0 42 42" className="spin">
      <circle cx="21" cy="21" r={R} fill="none" stroke="var(--surface-2)" strokeWidth="5" />
      {sum > 0 && parts.map((p, i) => {
        const len = (p.value / sum) * 100;
        const el = len > 0 ? (
          <circle key={i} className="seg" cx="21" cy="21" r={R} fill="none" stroke={p.color} strokeWidth="5" strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={-off}>
            <title>{`${p.label}: ${fa(p.value)}`}</title>
          </circle>
        ) : null;
        off += len;
        return el;
      })}
    </svg>
  );
}
