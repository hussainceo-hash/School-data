-- =====================================================================
--  کار ساعتی برای ارسال خودکار لینک‌ها و یادآوری
--  پیش از اجرا: Supabase → Database → Extensions → «pg_cron» و «pg_net» را روشن کنید.
--  بعد این فایل را در SQL Editor اجرا کنید. (چندبار اجرا = بی‌خطر)
--
--  این کار هر ساعت (دقیقهٔ ۷) تابع admin-actions را صدا می‌زند. خودِ تابع تصمیم
--  می‌گیرد چه بفرستد، و تا وقتی ارسال خودکار را در برنامه تأیید نکرده‌اید، هیچ
--  ایمیلی نمی‌فرستد. راز این تماس فقط در دیتابیس است و از بیرون دیده نمی‌شود.
-- =====================================================================

select cron.unschedule(jobid) from cron.job where jobname = 'weekly-eval-tick';

select cron.schedule(
  'weekly-eval-tick',
  '7 * * * *',
  $job$
  select net.http_post(
    url := 'https://ohswpesqcfgfvdohbpmk.supabase.co/functions/v1/admin-actions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select cron_secret from public.w_private where id = 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);

-- برای دیدن نتیجهٔ اجراها:
--   select * from cron.job_run_details order by start_time desc limit 10;
--   select id, status_code, content from net._http_response order by id desc limit 5;
