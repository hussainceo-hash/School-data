-- ۱۱ — نام فرستندهٔ ایمیل‌ها در خود دیتابیس (اگر خالی باشد، SENDER_NAME از Secrets)
alter table public.w_settings add column if not exists sender_name text check (sender_name is null or length(btrim(sender_name)) between 1 and 80);
update public.w_settings set sender_name = 'Quran lessons' where id = 1;
