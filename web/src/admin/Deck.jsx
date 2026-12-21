import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, fa } from '../ui.jsx';

// Slide deck used by the questionnaire answers and the monthly presentation.
// slides: [{ id, label, cover?, body }]. PDF = the browser's print dialog, one slide per page.
export default function Deck({ slides, foot, name, tools, resetKey }) {
  const [idx, setIdx] = useState(0);
  const [entering, setEntering] = useState(true);
  const [printing, setPrinting] = useState(false);
  const stage = useRef(null);
  const total = slides.length;
  const go = useCallback((n) => {
    setIdx((i) => Math.max(0, Math.min(total - 1, typeof n === 'function' ? n(i) : n)));
    setEntering(false);
    requestAnimationFrame(() => setEntering(true));
  }, [total]);
  useEffect(() => { setIdx(0); }, [resetKey]);
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input,select,textarea') || document.querySelector('.overlay')) return;
      if (e.key === 'ArrowLeft') go((i) => i + 1);
      if (e.key === 'ArrowRight') go((i) => i - 1);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [go]);

  useEffect(() => {
    if (!printing) return undefined;
    const title = document.title;
    const done = () => setPrinting(false);
    document.body.classList.add('printing');
    document.title = name; // the browser offers this as the PDF's file name
    addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 250);
    return () => {
      clearTimeout(t);
      removeEventListener('afterprint', done);
      document.body.classList.remove('printing');
      document.title = title;
    };
  }, [printing, name]);

  const at = Math.min(idx, total - 1);
  const cur = slides[at];
  const inner = (s, i) => (
    <>
      <div className="corner" />
      {s.body}
      {!s.cover && <div className="s-foot fixed"><span>{foot}</span><span><b>{fa(i + 1)}</b> / {fa(total)}</span></div>}
    </>
  );
  return (
    <div className="deckwrap">
      <div className="tools">
        {tools}
        <div className="row end">
          <button className="btn" onClick={() => setPrinting(true)}><Icon name="printer" />PDF / چاپ</button>
          <button className="btn primary" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen?.())}><Icon name="full" />نمایش تمام‌صفحه</button>
        </div>
      </div>
      <div className="stage" ref={stage}>
        <div className={'slide active' + (entering ? ' enter' : '')} key={cur.id + (resetKey || '')}>{inner(cur, at)}</div>
      </div>
      <nav className="nav" aria-label="اسلایدها">
        <button className="navbtn" disabled={at === 0} onClick={() => go(at - 1)} aria-label="اسلاید قبلی"><Icon name="prev" size={16} sw={2.4} /><span className="lbl">قبلی</span></button>
        <div className="thumbs">
          {slides.map((s, i) => (
            <button key={s.id} className="thumb" aria-current={i === at} onClick={() => go(i)}><b>{fa(i + 1)}</b>{s.label}</button>
          ))}
        </div>
        <button className="navbtn" disabled={at === total - 1} onClick={() => go(at + 1)} aria-label="اسلاید بعدی"><span className="lbl">بعدی</span><Icon name="next" size={16} sw={2.4} /></button>
      </nav>
      {printing && createPortal(
        <div className="printdeck">{slides.map((s, i) => <div key={s.id} className="slide active">{inner(s, i)}</div>)}</div>, document.body)}
    </div>
  );
}

export function Head({ kicker, title, lead }) {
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

export function DonutSvg({ parts, total }) {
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
