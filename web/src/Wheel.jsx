import { useEffect, useLayoutEffect, useRef } from 'react';

// iPhone-timer-style picker: scroll the list, the row that stops in the middle band is chosen.
// Rows above and below curve away, fade and blur. Arrow keys work too.
// items: [{ key, label, tick? }]  ·  index: chosen row  ·  onChange(index)
export default function Wheel({ items, index, onChange, label, id }) {
  const sc = useRef(null);
  const st = useRef({ idx: index ?? 0, want: null, timer: null, ih: 40 });
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paint = () => {
    const el = sc.current;
    if (!el) return;
    const mid = el.scrollTop / st.current.ih;
    el.querySelectorAll('.it').forEach((n, i) => {
      const d = i - mid, a = Math.max(-1, Math.min(1, d / 3));
      n.style.transform = reduce ? '' : `perspective(600px) rotateX(${-a * 60}deg) scale(${1 - Math.abs(a) * 0.12})`;
      n.style.opacity = String(Math.max(0.25, 1 - Math.abs(d) * 0.26));
      n.style.filter = reduce || Math.abs(d) < 0.5 ? '' : `blur(${Math.min(2.4, (Math.abs(d) - 0.4) * 1.1).toFixed(2)}px)`;
      n.classList.toggle('sel', i === st.current.idx);
    });
  };

  // jump to the chosen row whenever the list or the choice changes from outside
  useLayoutEffect(() => {
    const el = sc.current;
    if (!el) return;
    const first = el.querySelector('.it');
    st.current.ih = first ? first.offsetHeight || 40 : 40;
    const i = Math.max(0, Math.min(items.length - 1, index ?? 0));
    st.current.idx = i;
    el.scrollTop = i * st.current.ih;
    paint();
  }, [items, index]);

  useEffect(() => () => clearTimeout(st.current.timer), []);

  const settle = () => {
    const el = sc.current;
    if (!el) return;
    const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / st.current.ih)));
    st.current.want = null;
    if (i !== st.current.idx) { st.current.idx = i; paint(); onChange?.(i); }
  };
  const onScroll = () => {
    requestAnimationFrame(paint);
    clearTimeout(st.current.timer);
    st.current.timer = setTimeout(settle, 110);
  };
  const go = (i) => {
    i = Math.max(0, Math.min(items.length - 1, i));
    st.current.want = i;
    sc.current?.scrollTo({ top: i * st.current.ih, behavior: reduce ? 'auto' : 'smooth' });
  };
  const onKey = (e) => {
    const cur = st.current.want ?? st.current.idx;
    if (e.key === 'ArrowDown') { e.preventDefault(); go(cur + 1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); go(cur - 1); }
  };

  return (
    <div className="wheel" tabIndex={0} role="listbox" aria-label={label} id={id}
      aria-activedescendant={id ? `${id}-${st.current.idx}` : undefined} onKeyDown={onKey}>
      <div className="band" />
      <div className="sc" ref={sc} onScroll={onScroll}>
        <div className="pad" />
        {items.map((it, i) => (
          <div key={it.key ?? i} id={id ? `${id}-${i}` : undefined} className="it" role="option" aria-selected={i === st.current.idx} onClick={() => go(i)}>
            {it.tick && <span className="tick">✓</span>}{it.label}
          </div>
        ))}
        <div className="pad" />
      </div>
    </div>
  );
}
