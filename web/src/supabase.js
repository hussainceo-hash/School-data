import { createClient } from '@supabase/supabase-js';

// The URL and the publishable key are public by design; all protection is in
// the database rules (supabase/*.sql) and the admin-actions server function.
export const SUPABASE_URL = 'https://ohswpesqcfgfvdohbpmk.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X9dV5uZ5lak0iJJ4hFUOTw_76aGrxTQ';

// Read before the client clears an invite/recovery link from the address bar.
export const initialHash = typeof window !== 'undefined' ? window.location.hash : '';

// Reset / invite emails link to  <site>?token_hash=…&type=recovery|invite
// (see the Supabase email templates). Opening the link does NOT use the token;
// it is spent only when the new password is saved (verifyOtp), so opening the
// email link twice, or a mail scanner opening it first, does no harm.
const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
export const linkToken = /^(recovery|invite)$/.test(q.get('type') || '') && q.get('token_hash')
  ? { tokenHash: q.get('token_hash'), type: q.get('type') }
  : null;
// An old-style link that was already used or is too old comes back as #error_code=otp_expired.
export const linkExpired = /error_code=otp_expired|error=access_denied/.test(initialHash);

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
