-- =====================================================================
--  سامانهٔ مدیریت آموزش — اسکریپت امنیتی Supabase
--  Supabase Dashboard → SQL Editor
--
--  بخش ۱ فقط «بررسی» است و چیزی را تغییر نمی‌دهد. اول آن را اجرا کنید.
--  بخش ۲ «سخت‌سازی» است: همهٔ policyهای فعلی این ۸ جدول را پاک می‌کند
--  و policyهای امن را جایگزین می‌کند. قبل از اجرا از دیتابیس بکاپ بگیرید
--  (Database → Backups) و بعد از اجرا برنامه را با یک حساب مدیر و یک
--  حساب استاد امتحان کنید.
-- =====================================================================


-- ============================ بخش ۱: بررسی ============================

-- ۱-الف) RLS روی کدام جدول‌ها خاموش است؟  (rls_enabled باید true باشد)
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;

-- ۱-ب) policyهای فعلی (دنبال using = true یا roles = {anon} یا {public} بگردید)
select tablename, policyname, cmd, roles, qual as using_expr, with_check
from pg_policies where schemaname = 'public'
order by tablename, cmd;

-- ۱-ج) چه کسانی مدیر (owner) هستند؟ فقط باید افراد مورد اعتماد باشند.
select id, email, role, status, created_at
from public.profiles where role = 'owner' or status = 'approved'
order by role, created_at;

-- ۱-د) تعریف تابع touch_activity (باید فقط ردیف خود کاربر را تغییر دهد)
select p.oid::regprocedure as signature, p.prosecdef as security_definer,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'touch_activity';


-- ========================== بخش ۲: سخت‌سازی ==========================
begin;

-- ---------- توابع کمکی (security definer تا با RLS خودِ profiles گیر نکنند)
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'owner');
$$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and (status = 'approved' or role = 'owner'));
$$;

revoke all on function public.is_owner()    from public, anon;
revoke all on function public.is_approved() from public, anon;
grant execute on function public.is_owner()    to authenticated;
grant execute on function public.is_approved() to authenticated;

-- ---------- محافظت از ستون‌های role و status
-- بدون این، هر کاربر تازه می‌تواند از طریق API خودش را owner/approved کند.
create or replace function public.protect_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- اجرا از SQL Editor یا service role (بدون کاربر واردشده): آزاد
  if auth.uid() is null then
    return new;
  end if;
  if public.is_owner() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.role   := 'teacher';
    new.status := 'pending';
  else
    new.id     := old.id;
    new.role   := old.role;
    new.status := old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile
  before insert or update on public.profiles
  for each row execute function public.protect_profile();

-- ---------- پاک کردن همهٔ policyهای قبلی این جدول‌ها
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('profiles','courses','students','attendance','exams',
                               'weekly_reports','seminars','lesson_progress')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ---------- روشن کردن RLS و بستن کامل دسترسی ناشناس (anon)
do $$
declare t text;
begin
  foreach t in array array['profiles','courses','students','attendance','exams',
                           'weekly_reports','seminars','lesson_progress']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- ---------- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_approved());
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_owner())
  with check (id = auth.uid() or public.is_owner());
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.is_owner());

-- ---------- courses: همه (تأییدشده) می‌بینند؛ فقط صاحب صنف یا مدیر تغییر می‌دهد
create policy courses_select on public.courses for select to authenticated
  using (public.is_approved());
create policy courses_insert on public.courses for insert to authenticated
  with check (public.is_approved() and (teacher_id = auth.uid() or public.is_owner()));
create policy courses_update on public.courses for update to authenticated
  using (teacher_id = auth.uid() or public.is_owner())
  with check (teacher_id = auth.uid() or public.is_owner());
create policy courses_delete on public.courses for delete to authenticated
  using (teacher_id = auth.uid() or public.is_owner());

-- ---------- جدول‌های وابسته به صنف (course_id)
do $$
declare t text;
  own text := '(public.is_owner() or (public.is_approved() and exists (
                 select 1 from public.courses c
                 where c.id = course_id and c.teacher_id = auth.uid())))';
begin
  foreach t in array array['students','attendance','exams','weekly_reports','lesson_progress']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_approved())', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check %s', t||'_insert', t, own);
    execute format('create policy %I on public.%I for update to authenticated using %s with check %s', t||'_update', t, own, own);
    execute format('create policy %I on public.%I for delete to authenticated using %s', t||'_delete', t, own);
  end loop;
end $$;

-- ---------- seminars: همه می‌بینند و اضافه می‌کنند؛ فقط مدیر ویرایش/حذف می‌کند
create policy seminars_select on public.seminars for select to authenticated
  using (public.is_approved());
create policy seminars_insert on public.seminars for insert to authenticated
  with check (public.is_approved());
create policy seminars_update on public.seminars for update to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy seminars_delete on public.seminars for delete to authenticated
  using (public.is_owner());

commit;

-- بعد از اجرا: کاربر ناشناس نباید هیچ داده‌ای ببیند، کاربرِ «در انتظار تأیید»
-- فقط پروفایل خودش را می‌بیند، و استاد فقط صنف‌های خودش را تغییر می‌دهد.
