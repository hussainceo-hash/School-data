-- دفتر شعبه — زمان‌بندی ارسال خودکار (بعد از ساختن تابع weekly-links این را در SQL Editor اجرا کنید)
-- تابع هر ساعتِ پنج‌شنبه صدا زده می‌شود و خودش فقط در ساعت SEND_HOUR به وقت پسفیک می‌فرستد.
-- سه مقدار پایین را با مقدارهای پروژه‌ی خودتان عوض کنید.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'daftar_project_url');
select vault.create_secret('YOUR-ANON-PUBLIC-KEY', 'daftar_anon_key');
select vault.create_secret('YOUR-CRON-SECRET', 'daftar_cron_secret');   -- همان CRON_SECRET در Secrets تابع

select cron.schedule(
  'daftar-weekly-links',
  '5 * * * 4,5',   -- هر ساعت، دقیقه‌ی ۵، روزهای پنج‌شنبه و جمعه به وقت UTC (پنج‌شنبه‌ی پسفیک را کامل می‌پوشاند)
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'daftar_project_url') || '/functions/v1/weekly-links',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'daftar_anon_key'),
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'daftar_cron_secret')
    ),
    body := '{"mode":"cron"}'::jsonb
  );
  $$
);

-- برای خاموش کردن:  select cron.unschedule('daftar-weekly-links');
