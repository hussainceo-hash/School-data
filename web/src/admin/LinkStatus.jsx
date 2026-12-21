import { useState } from 'react';
import { Icon, addDays, dayLabel, fa, weekLabel } from '../ui.jsx';
import SendSheet from './SendSheet.jsx';

// Weekly report links at a glance: not sent / not opened / opened but not answered / answered.
const BOXES = [
  { k: 'none', label: 'لینک نرفته', color: 'var(--sec-u)', act: 'invite', actLabel: 'ارسال' },
  { k: 'unopened', label: 'باز نکرده', color: 'var(--danger)', act: 'reminder', actLabel: 'یادآوری' },
  { k: 'opened', label: 'باز کرده، جواب نداده', color: 'var(--warn)', act: 'reminder', actLabel: 'یادآوری' },
  { k: 'done', label: 'جواب داده', color: 'var(--ok)' },
];

export function linkGroup(r) {
  if (r?.submitted_at) return 'done';
  if (!r || !r.sent_at || r.revoked_at) return 'none';
  return r.opened_at ? 'opened' : 'unopened';
}

// the latest week whose links have gone out (the dashboard shows that one)
export function lastSentWeek(w) {
  const sent = (w.reports || []).filter((r) => r.sent_at && r.week_start <= w.thisWeek).map((r) => r.week_start).sort();
  return sent.length ? sent[sent.length - 1] : w.thisWeek;
}

export default function LinkStatus({ c, week, empty, actions }) {
  const w = c.w;
  const [sheet, setSheet] = useState(null);
  if (!w || !w.reportsReady || !week) return null;

  const weekEnd = addDays(week, 7);
  const reps = new Map((w.reports || []).filter((r) => r.week_start === week).map((r) => [r.teacher_id, r]));
  // teachers who had an approved class in that week, plus anyone who got a link for it
  const hadClass = (t) => w.classes.some((x) => x.teacher_id === t.id && x.active && !x.pending
    && String(x.created_at || '').slice(0, 10) < weekEnd);
  const list = c.teachers.filter((t) => t.active && (reps.has(t.id) || hadClass(t)))
    .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'fa'));
  if (!list.length) {
    return empty ? (
      <div className="card">
        <div className="row sp"><h3>لینک‌های گزارش</h3>{actions}</div>
        <div className="emptybox"><strong>برای این هفته لینکی نیست</strong>در این هفته هیچ استادی صنف فعال نداشت.</div>
      </div>
    ) : null;
  }

  const groups = { none: [], unopened: [], opened: [], done: [] };
  for (const t of list) groups[linkGroup(reps.get(t.id))].push(t);

  const grace = (w.settings?.grace_days ?? 7) * 864e5;
  const deadline = [...reps.values()][0]?.deadline || addDays(week, 8) + 'T08:00:00Z';
  const past = Date.now() > new Date(deadline).getTime();
  const canSend = (t) => {
    const r = reps.get(t.id);
    return week <= w.thisWeek && !r?.submitted_at && (!r || new Date(r.deadline).getTime() + grace > Date.now());
  };

  // this week, before the automatic send: say when the links will go out
  const st = w.settings || {};
  const sendDay = addDays(week, st.report_dow ?? 5);
  const notYet = st.auto_send && week === w.thisWeek && w.today <= sendDay && groups.none.length === list.length;

  function open(ids, kind) {
    setSheet({
      preview: { action: 'preview_reports', teacher_ids: ids, week_start: week, kind },
      send: { action: 'send_reports', teacher_ids: ids, week_start: week, kind },
      note: kind === 'reminder' ? 'یادآوری با لینک تازه؛ لینک قبلی از کار می‌افتد.' : 'هر استاد یک لینک برای گزارش همین هفته می‌گیرد (همهٔ صنف‌هایش در یک فرم).',
    });
  }

  return (
    <div className="card">
      <div className="row sp">
        <div>
          <h3>{actions ? 'لینک‌های گزارش' : `لینک‌های گزارش هفتهٔ ${weekLabel(week)}`}</h3>
          <span className="muted small">{past ? 'مهلت این هفته گذشته است' : `مهلت: پایان ${dayLabel(addDays(week, 7))}`}</span>
        </div>
        {actions}
      </div>
      <div className="lbar" aria-hidden="true">{[...BOXES].reverse().map((b) => groups[b.k].length > 0 && <i key={b.k} style={{ flex: groups[b.k].length, background: b.color }} />)}</div>
      <div className="lstat">
        {BOXES.map((b) => {
          const ts = groups[b.k];
          const ids = b.act ? ts.filter(canSend).map((t) => t.id) : [];
          const err = (t) => reps.get(t.id)?.email_error && !reps.get(t.id)?.sent_at;
          return (
            <div key={b.k} className="box" style={{ '--pc': b.color }}>
              <div className="h"><i />{b.k === 'none' && notYet ? 'هنوز نرفته' : b.label}</div>
              <div className={'n' + (ts.length ? '' : ' zero')}>{fa(ts.length)}</div>
              {b.k === 'none' && notYet && <span className="muted small">ارسال خودکار: {dayLabel(sendDay)}، ساعت {fa(st.send_hour ?? 18)}:۰۰</span>}
              {ts.length === 0 ? <span className="muted small">—</span> : (
                <ul>
                  {ts.map((t) => (
                    <li key={t.id}>
                      {t.full_name}
                      {err(t) && <span className="tag-err" title={reps.get(t.id).email_error}> خطای ایمیل</span>}
                      {b.k === 'none' && reps.get(t.id)?.revoked_at && <span className="muted small"> (لغو شد)</span>}
                      {b.k === 'done' && new Date(reps.get(t.id).submitted_at) > new Date(reps.get(t.id).deadline) && <span className="muted small"> (با تأخیر)</span>}
                      {b.k !== 'done' && reps.get(t.id)?.reminded_at && <span className="muted small"> (یادآوری شد)</span>}
                    </li>
                  ))}
                </ul>
              )}
              {ids.length > 0 && (
                <button className="btn sm" onClick={() => open(ids, b.act)}><Icon name={b.act === 'reminder' ? 'refresh' : 'send'} />{b.actLabel} ({fa(ids.length)})</button>
              )}
            </div>
          );
        })}
      </div>
      {sheet && <SendSheet c={c} {...sheet} onSent={c.reloadW} onClose={() => setSheet(null)} />}
    </div>
  );
}
