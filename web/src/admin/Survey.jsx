import { useState } from 'react';
import { Icon, RoundPill, fa, statusOf } from '../ui.jsx';
import { RoundPicker } from './AdminApp.jsx';
import Rounds from './Rounds.jsx';
import Report from './Report.jsx';
import SendSheet from './SendSheet.jsx';

// One tab for questionnaires: 1) write the questions, 2) send to the teachers, 3) see the answers.
const VIEWS = [
  ['questions', '۱. سؤال‌ها', 'edit'],
  ['send', '۲. ارسال برای استادان', 'send'],
  ['answers', '۳. جواب‌ها', 'chart'],
];

export default function Survey({ c, view, setView }) {
  return (
    <>
      <nav className="subtabs" aria-label="پرسش‌نامه">
        {VIEWS.map(([id, label, icon]) => (
          <button key={id} aria-current={view === id} onClick={() => setView(id)}><Icon name={icon} size={15} />{label}</button>
        ))}
      </nav>
      {view === 'send' ? <SurveySend c={c} /> : view === 'answers' ? <Report c={c} /> : <Rounds c={c} />}
    </>
  );
}

const BOXES = [
  { k: 'none', label: 'لینک نرفته', icon: 'mail', color: 'var(--sec-u)', act: 'ارسال' },
  { k: 'sent', label: 'باز نکرده', icon: 'send', color: 'var(--danger)', act: 'ارسال دوباره' },
  { k: 'opened', label: 'باز کرده، جواب نداده', icon: 'eye', color: 'var(--warn)', act: 'ارسال دوباره' },
  { k: 'answered', label: 'جواب داده', icon: 'check', color: 'var(--ok)' },
];

function SurveySend({ c }) {
  const [sheet, setSheet] = useState(null);
  const r = c.round;
  const active = c.teachers.filter((t) => t.active).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'fa'));
  const st = (t) => statusOf(c.invByTeacher.get(t.id));
  const groups = { none: [], sent: [], opened: [], answered: [] };
  for (const t of active) {
    const s = st(t);
    groups[s === 'answered' || s === 'opened' || s === 'sent' ? s : 'none'].push(t);
  }
  const waiting = active.filter((t) => st(t) !== 'answered');
  const isOpen = r?.status === 'open';

  return (
    <section className="panel">
      <div className="corner" />
      <div className="phead">
        <div>
          <div className="kicker">پرسش‌نامه</div>
          <h1 className="ptitle">ارسال برای استادان</h1>
          <p className="plead">{r ? <>{r.title} · <RoundPill s={r.status} /></> : 'هنوز دوری نساخته‌اید'}</p>
        </div>
        <RoundPicker c={c} />
      </div>

      {!r ? (
        <div className="emptybox"><strong>اول سؤال‌ها را بنویسید</strong>در «۱. سؤال‌ها» یک دور تازه بسازید و باز کنید؛ بعد از اینجا برای همه می‌فرستید.</div>
      ) : (
        <>
          {r.status === 'draft' && <div className="banner">این دور هنوز «پیش‌نویس» است. در «۱. سؤال‌ها» آن را باز کنید تا بتوانید بفرستید.</div>}
          {r.status === 'closed' && <div className="banner">این دور بسته است؛ لینک‌ها دیگر کار نمی‌کنند. برای سؤال تازه، یک دور تازه بسازید.</div>}
          {isOpen && (
            <div className="card row sp" style={{ borderColor: 'var(--gold)' }}>
              <span>{waiting.length ? <>به <b>{fa(waiting.length)}</b> استاد که هنوز جواب نداده‌اند یک ایمیل با لینک شخصی می‌رود. پیش از ارسال، نمونهٔ ایمیل را می‌بینید.</> : 'همهٔ استادان جواب داده‌اند.'}</span>
              {waiting.length > 0 && <button className="btn primary" onClick={() => setSheet(waiting.map((t) => t.id))}><Icon name="send" />ارسال برای همه ({fa(waiting.length)})</button>}
            </div>
          )}
          <div className="card">
            <h3>وضعیت لینک‌ها</h3>
            <div className="lstat">
              {BOXES.map((b) => {
                const ts = groups[b.k];
                return (
                  <div key={b.k} className="box" style={{ '--pc': b.color }}>
                    <div className="h"><Icon name={b.icon} />{b.label}</div>
                    <div className="n">{fa(ts.length)}</div>
                    {ts.length === 0 ? <span className="muted small">—</span> : (
                      <ul>
                        {ts.map((t) => (
                          <li key={t.id}>
                            {t.full_name}
                            {st(t) === 'error' && <span className="tag-err" title={c.invByTeacher.get(t.id)?.email_error || ''}> خطای ایمیل</span>}
                            {st(t) === 'revoked' && <span className="muted small"> (لغو شد)</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {isOpen && b.act && ts.length > 0 && (
                      <button className="btn sm" onClick={() => setSheet(ts.map((t) => t.id))}><Icon name={b.k === 'none' ? 'send' : 'refresh'} />{b.act} ({fa(ts.length)})</button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="muted small" style={{ margin: 0 }}>«ارسال دوباره» یک لینک تازه می‌فرستد و لینک قبلی از کار می‌افتد؛ جوابی که ثبت شده باشد می‌ماند.</p>
          </div>
        </>
      )}
      {sheet && <SendSheet c={c} teacherIds={sheet} onSent={c.reload} onClose={() => setSheet(null)} />}
    </section>
  );
}
