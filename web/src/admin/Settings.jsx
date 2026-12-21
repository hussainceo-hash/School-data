import { useState } from 'react';
import { sb } from '../supabase.js';
import { Page, useUI } from '../ui.jsx';
import { ChangePassword } from './Auth.jsx';

export default function Settings({ c }) {
  const { notify } = useUI();
  const st = c.w.settings || {};
  const [name, setName] = useState(st.sender_name || '');
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== (st.sender_name || '');

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const { error } = await sb.from('w_settings').update({ sender_name: name.trim() || null }).eq('id', 1);
    setBusy(false);
    if (error) return notify('خطا: ' + error.message);
    notify('ذخیره شد');
    c.reloadW();
  }

  return (
    <Page title="تنظیمات سیستم">
      <form className="card" onSubmit={save}>
        <h3>نام فرستندهٔ ایمیل</h3>
        <p className="muted small" style={{ margin: 0 }}>استادان این نام را بالای همهٔ ایمیل‌ها می‌بینند. اگر خالی باشد، نام پیش‌فرض سرور دیده می‌شود.</p>
        <div className="row">
          <input className="input grow1" style={{ maxWidth: 360 }} aria-label="نام فرستنده" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} dir="auto" />
          <button className="btn primary" disabled={busy || !dirty}>{busy ? '…' : 'ذخیره'}</button>
        </div>
      </form>
      <ChangePassword />
      <p className="muted small" style={{ margin: 0 }}>روز و ساعت ارسال در «مدیریت اتوماسیون» است. هفته از یکشنبه تا شنبه و همهٔ ساعت‌ها به وقت پاسفیک حساب می‌شوند.</p>
    </Page>
  );
}
