import { useMemo } from 'react';
import { Icon, LEVELS, Page, fa, fdate, pct, weekLabel } from '../ui.jsx';
import Deck, { DonutSvg, Head } from './Deck.jsx';
import { Diff, useMonth } from './Monthly.jsx';
import { analyse } from './weekly.js';
import { monthLabel, monthStats, monthsWithData } from './monthly.js';

export default function Present({ c, sub }) {
  const months = useMemo(() => monthsWithData(c.w), [c.w]);
  if (sub && months.includes(sub)) return <MonthDeck key={sub} c={c} sub={sub} />;
  return <Library c={c} months={months} />;
}

/* ---------- one ready presentation per month ---------- */
function Library({ c, months }) {
  const rows = useMemo(() => {
    const a = analyse(c.w, c.teachers);
    return months.map((m) => monthStats(c.w, a, m));
  }, [c.w, c.teachers, months]);
  return (
    <Page title="مرکز ارائهٔ گزارش‌ها" lead="برای هر ماه یک ارائهٔ آماده برای جلسهٔ مدیریت؛ از گزارش‌های واقعی استادان و همیشه به‌روز.">
      {rows.length === 0 ? <div className="emptybox"><strong>هنوز ارائه‌ای نیست</strong>بعد از رسیدن اولین گزارش هفته‌وار، ارائهٔ آن ماه خودکار ساخته می‌شود.</div> : (
        <div className="decks">
          {rows.map((s) => (
            <button key={s.m} className="deckcard" onClick={() => c.go('present', s.m)}>
              <span className="face"><small>گزارش ماهوار</small><b>{s.label}</b></span>
              <span className="meta"><span>{fa(s.R.got)} گزارش{s.att.rate != null && ` · حاضری ${fa(s.att.rate)}٪`}</span>{s.running && <span className="pill" style={{ '--pc': 'var(--warn)' }}>ماه جاری</span>}</span>
            </button>
          ))}
        </div>
      )}
    </Page>
  );
}

function MonthDeck({ c, sub }) {
  const { months, m, s, prev, notes } = useMonth(c, sub);
  const slides = useMemo(() => buildSlides(s, prev, notes), [s, prev, notes]);
  return (
    <Page title={`ارائهٔ ${s.label}`} lead={s.running ? 'این ماه هنوز تمام نشده؛ ارائه با رسیدن هر گزارش به‌روز می‌شود.' : null}
      actions={<button className="btn ghost" onClick={() => c.go('present')}>همهٔ ارائه‌ها</button>}>
      <Deck slides={slides} foot={`مرکز آموزشی · گزارش ماهوار ${s.label}`} name={`گزارش ماهوار ${s.label}`} resetKey={m}
        tools={months.length > 1 && <select className="select" aria-label="ماه" value={m} onChange={(e) => c.go('present', e.target.value)}>{months.map((x) => <option key={x} value={x}>{monthLabel(x)}</option>)}</select>} />
    </Page>
  );
}

/* ---------- slides: each title says what the numbers show ---------- */
// at most n rows on a slide, shared evenly so the last slide never holds one lonely row
const chunk = (l, n) => {
  const pages = Math.ceil(l.length / n);
  const per = Math.ceil(l.length / (pages || 1));
  return Array.from({ length: pages }, (_, i) => l.slice(i * per, i * per + per));
};
const rate = (x) => (x == null ? '—' : `${fa(x)}٪`);

function buildSlides(s, prev, notes) {
  const out = [];
  out.push({
    id: 'cover', label: 'شروع', cover: true, body: (
      <div className="si cover navy">
        <div className="org"><i>آ</i>مرکز آموزشی</div>
        <h1 className="a" style={{ '--d': 1 }}>گزارش ماهوار</h1>
        <p className="sub a" style={{ '--d': 2 }}>{s.label} · برای جلسهٔ مدیریت</p>
        <p className="sub a" style={{ '--d': 3 }}>تهیه‌شده در {fdate(new Date())}</p>
      </div>
    ),
  });

  out.push({
    id: 'sum', label: 'خلاصه', body: (
      <div className="si">
        <Head kicker="خلاصهٔ ماه" title={`${s.label} در یک نگاه`} />
        <div className="s-body">
          <div className="sgrid" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
            {[
              [<>{fa(s.R.got)} <small>از {fa(s.R.sent)}</small></>, 'گزارش رسیده', prev && <Diff now={pct(s.R.got, s.R.sent)} was={pct(prev.R.got, prev.R.sent)} unit="٪" />],
              [fa(s.held), 'درس برگزارشده', prev && <Diff now={s.held} was={prev.held} />],
              [rate(s.att.rate), 'حاضری شاگردان', prev && <Diff now={s.att.rate} was={prev.att.rate} unit="٪" />],
              [fa(s.home.length), 'استاد با درس منزل', null],
            ].map(([v, l, d], i) => <div key={l} className="sbig a" style={{ '--d': i + 1 }}><div className="v">{v}</div><div className="l">{l}</div>{d && <div className="l">{d}</div>}</div>)}
          </div>
          <ul className="slist">{notes.say.map((t, i) => <li key={t} className="a" style={{ '--d': i + 4 }}>{t}</li>)}</ul>
        </div>
      </div>
    ),
  });

  if (s.weeks.length) {
    out.push({
      id: 'weeks', label: 'گزارش‌دهی', body: (
        <div className="si">
          <Head kicker="گزارش‌دهی استادان" title={s.R.missing ? `${fa(s.R.missing)} گزارش از مهلت گذشته و نرسیده است` : s.R.open ? `${fa(s.R.open)} گزارش هنوز در مهلت است` : 'همهٔ گزارش‌ها رسیده است'} lead={`${fa(s.R.on)} گزارش سر وقت · ${fa(s.R.late)} با تأخیر`} />
          <div className="s-body">
            <div className="vbars">
              {s.weeks.map((x, i) => (
                <div key={x.ws}>
                  <b>{fa(x.got)}<small> از {fa(x.sent)}</small></b>
                  <div className="col"><i className="grow" style={{ height: pct(x.got, x.sent) + '%', '--d': i }} /></div>
                  <span>{weekLabel(x.ws).replace(/ \S+$/, '')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ),
    });
  }

  if (s.att.n) {
    const parts = [
      { label: 'حضوری', value: s.att.in_person, color: 'var(--gold)' },
      { label: 'آنلاین', value: s.att.online, color: 'var(--on)' },
      { label: 'غایب', value: s.att.absent, color: 'var(--danger)' },
    ];
    out.push({
      id: 'att', label: 'حاضری', body: (
        <div className="si">
          <Head kicker="حاضری شاگردان" title={`${fa(s.att.rate)}٪ حاضری در ${fa(s.held)} درس`} lead={prev?.att.rate != null ? `ماه پیش: ${fa(prev.att.rate)}٪` : null} />
          <div className="s-body">
            <div className="donutwrap" style={{ flex: 'none' }}>
              <div className="donut pop" style={{ width: 'calc(var(--u)*24)', height: 'calc(var(--u)*24)' }}>
                <DonutSvg parts={parts} total={s.att.n} />
                <div className="center"><div><b>{fa(s.att.rate)}٪</b><span>حاضری</span></div></div>
              </div>
              <div className="seclist">
                {parts.map((p, i) => (
                  <div key={p.label} className="secrow a" style={{ '--sc': p.color, '--d': i }}>
                    <span className="nm">{p.label}</span>
                    <div className="track"><i style={{ width: pct(p.value, s.att.n) + '%', '--d': i }} /></div>
                    <span className="ct">{fa(p.value)}<small>{fa(pct(p.value, s.att.n))}٪</small></span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ),
    });
  }

  chunk(s.byClass, 8).forEach((rows, i, all) => out.push({
    id: 'cls' + i, label: all.length > 1 ? `صنف‌ها ${fa(i + 1)}` : 'صنف‌ها', body: (
      <div className="si">
        <Head kicker="صنف‌ها" title={`${fa(s.byClass.length)} صنف در این ماه گزارش داشتند`} lead={s.off ? `${fa(s.off)} درس برگزار نشد` : null} />
        <div className="s-body">
          <table className="stbl">
            <thead><tr><th>صنف</th><th>استاد</th><th>درس</th><th>حاضری</th><th className="mh">آخرین درس</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.c.id}><td><b>{x.c.name}</b></td><td>{x.teacher?.full_name || '—'}</td><td>{fa(x.held)}</td><td>{rate(x.att.rate)}</td><td className="cut mh">{x.lessons[x.lessons.length - 1] || '—'}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    ),
  }));

  chunk(s.byTeacher, 8).forEach((rows, i, all) => out.push({
    id: 'tch' + i, label: all.length > 1 ? `استادان ${fa(i + 1)}` : 'استادان', body: (
      <div className="si">
        <Head kicker="استادان" title={`${fa(s.byTeacher.filter((x) => x.sent && x.got === x.sent).length)} استاد همهٔ گزارش‌هایشان را فرستادند`} lead={`از ${fa(s.byTeacher.length)} استاد`} />
        <div className="s-body">
          <table className="stbl">
            <thead><tr><th>استاد</th><th>گزارش رسیده</th><th>سر وقت</th><th>ثبت‌نشده</th><th>درس</th><th>حاضری</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.t.id}><td><b>{x.t.full_name}</b></td><td>{fa(x.got)} از {fa(x.sent)}</td><td>{fa(x.on)}</td><td style={x.missing ? { color: 'var(--danger)', fontWeight: 700 } : undefined}>{fa(x.missing)}</td><td>{fa(x.held)}</td><td>{rate(x.att.rate)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    ),
  }));

  if (s.absentees.length) {
    out.push({
      id: 'abs', label: 'غیبت‌ها', body: (
        <div className="si">
          <Head kicker="نیازمند توجه" title={`${fa(s.absentees.length)} شاگرد دو بار یا بیشتر غایب ${s.absentees.length === 1 ? 'بود' : 'بودند'}`} lead={s.absentees.length > 8 ? 'هشت نفر با بیشترین غیبت' : null} />
          <div className="s-body">
            <table className="stbl">
              <thead><tr><th>شاگرد</th><th>صنف</th><th>غیبت</th></tr></thead>
              <tbody>{s.absentees.slice(0, 8).map((x) => <tr key={x.s.id}><td><b>{x.s.full_name}</b></td><td>{x.c?.name || '—'}</td><td>{fa(x.abs)} از {fa(x.total)} درس</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      ),
    });
  }

  if (s.levels) {
    const top = Math.max(...s.lv);
    out.push({
      id: 'lv', label: 'سطح شاگردان', body: (
        <div className="si">
          <Head kicker="سطح شاگردان" title={`${fa(s.lv[4] + s.lv[5])} شاگرد «توانا» یا «مربی» هستند`} lead={`از ${fa(s.levels)} شاگرد ارزیابی‌شده`} />
          <div className="s-body"><div className="optbars">
            {LEVELS.slice(1).reverse().map((l, i) => (
              <div key={l.n} className="secrow a" style={{ '--sc': l.color, '--d': i }}>
                <span className="nm">{l.short}</span><div className="track"><i style={{ width: pct(s.lv[l.n], top) + '%', '--d': i }} /></div><span className="ct">{fa(s.lv[l.n])}</span>
              </div>
            ))}
          </div></div>
        </div>
      ),
    });
  }

  if (s.home.length) {
    out.push({
      id: 'home', label: 'درس منزل', body: (
        <div className="si">
          <Head kicker="درس منزل" title={`${fa(s.home.reduce((n, x) => n + x.students, 0))} نفر در خانه‌ها درس خواندند`} lead={`${fa(s.home.length)} استاد`} />
          <div className="s-body">
            <table className="stbl">
              <thead><tr><th>استاد</th><th>درس</th><th>شاگرد</th><th className="mh">روزها</th></tr></thead>
              <tbody>{s.home.slice(0, 8).map((x) => <tr key={x.t.id}><td><b>{x.t.full_name}</b></td><td className="cut">{x.title}</td><td>{fa(x.students)}</td><td className="mh">{x.days.join('، ')}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      ),
    });
  }

  out.push({
    id: 'next', label: 'ماه آینده', body: (
      <div className="si">
        <Head kicker="برای ماه آینده" title={notes.next.length ? 'کارهای پیشنهادی' : 'کار مانده‌ای دیده نشد'} />
        <div className="s-body">
          {notes.next.length > 0 && <ul className="slist big">{notes.next.map((t, i) => <li key={t} className="a" style={{ '--d': i + 1 }}>{t}</li>)}</ul>}
          {notes.next.length === 0 && <p className="s-lead"><Icon name="check" /> همهٔ گزارش‌ها رسیده و غیبت پیاپی ثبت نشده است.</p>}
        </div>
      </div>
    ),
  });
  return out;
}
