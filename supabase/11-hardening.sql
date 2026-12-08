-- ۱۱) سخت‌گیری امنیتی (Supabase Security Advisor) — 8 Dec 2026
-- Safe to run more than once.

-- a) Fixed search_path for helper functions (lint 0011).
alter function public.w_week_start(date)               set search_path = public;
alter function public.w_deadline(date, text)           set search_path = public;
alter function public.w_problem_options()              set search_path = public;
alter function public.w_classes_clear_pending()        set search_path = public;
alter function public.w_report_deadline(date, text)    set search_path = public;

-- b) Trigger function: nobody needs to call it through the API.
--    (Triggers still run; EXECUTE is checked only when the trigger is created.)
revoke execute on function public.protect_profile() from public, anon, authenticated;

-- c) touch_activity updates the caller's own row; useless without a signed-in user.
revoke execute on function public.touch_activity() from public, anon;

-- d) The old version's data is gone and the import button was removed (#2):
--    keep the function for the record, but nobody can call it through the API.
revoke execute on function public.w_import_legacy() from public, anon, authenticated;

-- Left as they are, on purpose:
--  * q_get_form / q_submit_form / w_get_form / w_submit_form / w_get_report /
--    w_submit_report / w_reg_get / w_reg_submit: callable without sign-in by
--    design; each needs a long secret link token.
--  * is_admin / is_owner / is_approved / w_today / w_ensure_week: used by the
--    database rules and the admin pages.
--  * pg_net in schema public: moving it would break the scheduled email jobs.
--  * w_private has no policies on purpose: only the server function reads it.
