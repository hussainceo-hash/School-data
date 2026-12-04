import { useEffect, useState } from 'react';
import { sb } from '../supabase.js';
import { Icon, Sheet, fa, useUI } from '../ui.jsx';

export async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('admin-actions', { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context.json();
      if (j?.error) msg = j.error;
    } catch { /* keep generic message */ }
    if (/Failed to send a request|FunctionsFetchError/i.test(msg)) {
      msg = 'تابع admin-actions در Supabase پیدا نشد یا در دسترس نیست. راهنمای نصب را ببینید.';
    }
    throw new Error(msg);
  }
  return data;
}

// Shows exactly who gets an email and what it looks like; sends only after "confirm".
// Questionnaire: pass teacherIds. Weekly: pass preview/send request bodies (+ onSent, note).
export default function SendSheet({ c, teacherIds, preview, send: sendReq, note, onSent, onConfirm, confirmLabel, onClose }) {
  const pvBody = preview || { action: 'preview_invites', round_id: c.roundId, teacher_ids: teacherIds };
  const sendBody = sendReq || { action: 'send_invites', round_id: c.roundId, teacher_ids: teacherIds };
  const pvKey = JSON.stringify(pvBody);
  const { notify } = useUI();
  const [pv, setPv] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);

  useEffect(() => {
    callAdmin(JSON.parse(pvKey))
      .then(setPv)
      .catch((e) => setErr(e.message));
  }, [pvKey]);

  async function send() {
    setBusy(true); setErr(null);
    if (onConfirm) {
      try { await onConfirm(); onClose(); } catch (e) { setErr(e.message); setBusy(false); }
      return;
    }
    try {
      const r = await callAdmin(sendBody);
      setResults(r.results);
      const ok = r.results.filter((x) => x.ok).length;
      notify(`${fa(ok)} ایمیل فرستاده شد`);
      if (onSent) onSent(); else c.reload();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  }

  const name = (id) => pv?.recipients.find((r) => r.id === id)?.full_name ?? c.teachers.find((t) => t.id === id)?.full_name ?? id;

  return (
    <Sheet onClose={busy ? undefined : onClose} wide label="پیش‌نمایش ایمیل">
      <h2>پیش‌نمایش و تأیید ارسال</h2>
      {!pv && !err && <p className="muted">در حال آماده‌سازی پیش‌نمایش…</p>}
      {err && <p className="err" role="alert">{err}</p>}

      {pv && !results && (
        <>
          <div className="dgrid">
            <div className="dbox"><span className="k">فرستنده</span><span className="val ltr" style={{ fontSize: 14 }}>{pv.sender.name} &lt;{pv.sender.email || '—'}&gt;</span></div>
            <div className="dbox"><span className="k">موضوع</span><span className="val" style={{ fontSize: 15 }}>{pv.subject}</span></div>
            {(!onConfirm || pv.recipients.length > 0) && <div className="dbox wide">
              <span className="k">گیرندگان ({fa(pv.recipients.length)}) — {note || 'هر نفر لینک شخصی و تازهٔ خودش را می‌گیرد؛ لینک قبلی او از کار می‌افتد.'}</span>
              <div className="reclist">
                {pv.recipients.map((r) => <span key={r.id}>{r.full_name}{r.detail ? ` · ${r.detail}` : ''} <span className="ltr muted">{r.email}</span></span>)}
              </div>
              {pv.skipped > 0 && <span className="small" style={{ color: 'var(--warn)' }}>{fa(pv.skipped)} مورد کنار گذاشته شد (صنف یا استاد غیرفعال / بدون استاد).</span>}
            </div>}
            {onConfirm && note && !pv.recipients.length && <div className="dbox wide"><span className="k">{note}</span></div>}
          </div>
          <iframe className="preview-frame" title="نمونهٔ ایمیل" sandbox="" srcDoc={pv.html} />
          {!pv.ready && <p className="err">کلید Brevo یا ایمیل فرستنده در Secrets تنظیم نشده؛ ارسال ممکن نیست.</p>}
          <div className="actions">
            <button className="btn ghost" onClick={onClose} disabled={busy}>انصراف</button>
            <button className="btn primary" onClick={send} disabled={busy || !pv.ready || (!onConfirm && !pv.recipients.length)}>
              <Icon name="send" />{busy ? 'در حال انجام…' : confirmLabel || `تأیید و ارسال ${fa(pv.recipients.length)} ایمیل`}
            </button>
          </div>
        </>
      )}

      {results && (
        <>
          <div className="banner">{fa(results.filter((r) => r.ok).length)} از {fa(results.length)} ایمیل فرستاده شد.</div>
          {results.some((r) => !r.ok) && (
            <div className="card">
              <h3>ناموفق</h3>
              {results.filter((r) => !r.ok).map((r) => (
                <div key={r.id} className="small"><b>{name(r.id)}</b>: <span className="muted ltr">{r.error}</span></div>
              ))}
            </div>
          )}
          <div className="actions"><span /><button className="btn primary" onClick={onClose}>بستن</button></div>
        </>
      )}
      {err && !pv && <div className="actions"><span /><button className="btn" onClick={onClose}>بستن</button></div>}
    </Sheet>
  );
}
