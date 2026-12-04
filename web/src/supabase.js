import { createClient } from '@supabase/supabase-js';

// The URL and the publishable key are public by design; all protection is in
// the database rules (supabase/*.sql) and the admin-actions server function.
export const SUPABASE_URL = 'https://ohswpesqcfgfvdohbpmk.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X9dV5uZ5lak0iJJ4hFUOTw_76aGrxTQ';

// Read before the client clears an invite/recovery link from the address bar.
export const initialHash = typeof window !== 'undefined' ? window.location.hash : '';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
