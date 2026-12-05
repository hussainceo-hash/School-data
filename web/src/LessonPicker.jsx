import { useMemo, useState } from 'react';
import Wheel from './Wheel.jsx';
import { BOOKS } from './books.js';
import { Icon } from './ui.jsx';

const SEP = ' · ';

// Two steps on iPhone-style wheels: 1) the book, 2) the lesson title.
// The answer is stored as one text, "book · title", in the same `lesson` field as before.
export default function LessonPicker({ value, onChange, className, idp = 'w' }) {
  const parsed = useMemo(() => {
    for (let b = 0; b < BOOKS.length; b++) {
      const pre = BOOKS[b].title + SEP;
      if (value && value.startsWith(pre)) {
        const t = BOOKS[b].lessons.indexOf(value.slice(pre.length));
        if (t >= 0) return { b, t };
      }
    }
    return null;
  }, [value]);
  // the class name usually starts with its book ("معارف اسلامی ۱ · الف")
  const guess = useMemo(() => {
    let best = -1;
    BOOKS.forEach((b, i) => { if (className && className.startsWith(b.title) && (best < 0 || b.title.length > BOOKS[best].title.length)) best = i; });
    return Math.max(0, best);
  }, [className]);

  const [manual, setManual] = useState(!!value && !parsed);
  const [step, setStep] = useState(parsed ? 2 : 1);
  const [bi, setBi] = useState(parsed ? parsed.b : guess);
  const [ti, setTi] = useState(parsed ? parsed.t : 0);
  const bookItems = useMemo(() => BOOKS.map((b) => ({ key: b.title, label: b.title })), []);
  const titleItems = useMemo(() => BOOKS[bi].lessons.map((l, i) => ({ key: l + i, label: l })), [bi]);
  const pick = (b, t) => onChange(BOOKS[b].title + SEP + BOOKS[b].lessons[t]);

  if (manual) {
    return (
      <>
        <input className="input" maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} placeholder="مثلاً: درس هفتم" />
        <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => { setManual(false); setStep(1); }}>انتخاب از فهرست کتاب‌ها</button>
      </>
    );
  }

  return (
    <>
      <div className="wsteps" aria-hidden="true"><span className="on" /><span className={step === 2 ? 'on' : ''} /></div>
      {step === 1 ? (
        <>
          <div className="muted small" style={{ textAlign: 'center' }}>۱. کتاب</div>
          <Wheel id={idp + "book"} label="کتاب" items={bookItems} index={bi} onChange={(i) => { setBi(i); setTi(0); }} />
          <div className="muted small" style={{ textAlign: 'center' }}>{BOOKS[bi].lessons.length.toLocaleString('fa-AF')} عنوان</div>
          <button type="button" className="btn primary" style={{ justifyContent: 'center' }} onClick={() => { setStep(2); pick(bi, ti); }}>بعدی ← عنوان درس</button>
        </>
      ) : (
        <>
          <div className="muted small" style={{ textAlign: 'center' }}>۲. عنوان درس · {BOOKS[bi].title}</div>
          <Wheel id={idp + "title"} label="عنوان درس" items={titleItems} index={ti} onChange={(i) => { setTi(i); pick(bi, i); }} />
          {value && (
            <div className="wpick">
              <span>درس: {value}</span>
              <button type="button" className="iconbtn" aria-label="پاک کردن درس" onClick={() => { onChange(''); setStep(1); }}><Icon name="x" /></button>
            </div>
          )}
          <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setStep(1)}>→ تغییر کتاب</button>
        </>
      )}
      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setManual(true)}>درس در فهرست نیست؟ دستی بنویسید</button>
    </>
  );
}
