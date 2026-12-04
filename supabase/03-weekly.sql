-- =====================================================================
--  ارزیابی هفته‌وار صنف‌ها — بخش دیتابیس
--  Supabase → SQL Editor → New query → همهٔ این فایل → Run
--  پیش‌نیاز: 01-security.sql و 02-questionnaire.sql اجرا شده باشند.
--  همه در یک تراکنش است؛ اگر خطا بدهد هیچ تغییری اعمال نمی‌شود.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- ۱) تنظیمات و راز داخلی برای کار زمان‌بندی‌شده
-- ---------------------------------------------------------------------
create table if not exists public.w_settings (
  id            int primary key default 1 check (id = 1),
  auto_send     boolean not null default false,   -- روشن فقط بعد از تأیید مدیر
  approved_at   timestamptz,
  approved_by   uuid,
  send_hour     int not null default 18 check (send_hour between 0 and 23),     -- ساعت ارسال در روز صنف
  reminder_hour int not null default 10 check (reminder_hour between 0 and 23), -- ساعت یادآوری بعد از مهلت
  tz            text not null default 'America/Los_Angeles',
  grace_days    int not null default 7 check (grace_days between 0 and 30)     -- تا چند روز بعد از مهلت، لینک هنوز کار کند
);
insert into public.w_settings (id) values (1) on conflict (id) do nothing;

-- راز کار زمان‌بندی‌شده: هیچ کاربری (حتی مدیر) آن را از طریق API نمی‌بیند
create table if not exists public.w_private (
  id          int primary key default 1 check (id = 1),
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into public.w_private (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- ۲) صنف‌ها، شاگردان، جلسه‌ها، ارزیابی‌ها
-- ---------------------------------------------------------------------
create table if not exists public.w_classes (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(btrim(name)) between 1 and 120),
  teacher_id       uuid references public.q_teachers(id) on delete set null,
  mode             text not null default 'in_person' check (mode in ('in_person', 'online')),
  days             smallint[] not null default '{}'
                   check (cardinality(days) <= 2 and days <@ array[0,1,2,3,4,5,6]::smallint[]),  -- 0 = یکشنبه … 6 = شنبه
  active           boolean not null default true,
  legacy_course_id text unique,
  created_at       timestamptz not null default now()
);

create table if not exists public.w_students (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.w_classes(id) on delete cascade,
  full_name         text not null check (length(btrim(full_name)) between 1 and 120),
  attend_mode       text not null default 'in_person' check (attend_mode in ('in_person', 'online')),
  level             smallint check (level between 1 and 5),  -- سطح فعلی (آخرین ارزیابی)
  mentor_count      int check (mentor_count between 0 and 1000),
  mentor_link       text check (mentor_link is null or (length(mentor_link) <= 500 and mentor_link ~* '^https?://')),
  active            boolean not null default true,
  legacy_student_id text unique,
  created_at        timestamptz not null default now()
);
create index if not exists w_students_class on public.w_students (class_id);

-- یک جلسه = یک روز صنف در یک هفته = یک لینک
create table if not exists public.w_sessions (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.w_classes(id) on delete cascade,
  teacher_id   uuid references public.q_teachers(id) on delete set null,
  session_date date not null,
  week_start   date not null,
  deadline     timestamptz not null,
  token_hash   text unique,
  revoked_at   timestamptz,
  sent_at      timestamptz,
  opened_at    timestamptz,
  submitted_at timestamptz,   -- اولین ثبت (برای به‌موقع/دیر)
  updated_at   timestamptz,   -- آخرین ویرایش
  reminded_at  timestamptz,
  email_error  text,
  created_at   timestamptz not null default now(),
  unique (class_id, session_date)
);
create index if not exists w_sessions_week on public.w_sessions (week_start);

create table if not exists public.w_session_answers (
  session_id   uuid primary key references public.w_sessions(id) on delete cascade,
  lesson       text check (lesson is null or length(lesson) <= 300),
  rating       smallint not null check (rating between 1 and 5),
  problems     text[] not null default '{}',
  problem_note text check (problem_note is null or length(problem_note) <= 500)
);

create table if not exists public.w_evals (
  session_id  uuid not null references public.w_sessions(id) on delete cascade,
  student_id  uuid not null references public.w_students(id) on delete cascade,
  attendance  text not null check (attendance in ('in_person', 'online', 'absent')),
  level       smallint check (level between 1 and 5),
  interested  boolean,
  note        text check (note is null or length(note) <= 300),
  primary key (session_id, student_id)
);
create index if not exists w_evals_student on public.w_evals (student_id);

-- ---------------------------------------------------------------------
-- ۳) دسترسی: همه فقط برای دو مدیر؛ w_private برای هیچ‌کس
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['w_settings', 'w_classes', 'w_students', 'w_sessions', 'w_session_answers', 'w_evals', 'w_private']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    if t = 'w_private' then
      execute format('revoke all on public.%I from authenticated', t);
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
    end if;
  end loop;
end $$;
revoke insert, delete on public.w_settings from authenticated;

-- «force» را از همهٔ جدول‌ها برمی‌داریم: کاربران و استادان هرگز صاحب جدول نیستند،
-- پس امنیتی کم نمی‌شود؛ ولی توابع امن خودِ دیتابیس (که صاحب جدول‌اند) بی‌مشکل کار می‌کنند.
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relforcerowsecurity
  loop
    execute format('alter table public.%I no force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- ۴) زمان: هفته از یکشنبه تا شنبه، به وقت تنظیم‌شده (پیش‌فرض: پاسیفیک)
--    مهلت = پایان شنبه؛ برای صنف روز شنبه، پایان یکشنبه.
-- ---------------------------------------------------------------------
create or replace function public.w_week_start(d date)
returns date language sql immutable as $$ select d - extract(dow from d)::int $$;

create or replace function public.w_deadline(d date, tz text)
returns timestamptz language sql immutable as $$
  select (greatest(public.w_week_start(d) + 7, d + 2)::timestamp) at time zone tz
$$;

-- جلسه‌های روزهای صنف را در یک بازه می‌سازد (اگر نباشند)
create or replace function public.w_ensure_sessions_internal(p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare
  s  public.w_settings;
  n  int;
begin
  select * into s from public.w_settings where id = 1;
  insert into public.w_sessions (class_id, teacher_id, session_date, week_start, deadline)
  select c.id, c.teacher_id, d::date, public.w_week_start(d::date), public.w_deadline(d::date, s.tz)
  from public.w_classes c
  cross join generate_series(p_from, p_to, interval '1 day') d
  where c.active and extract(dow from d)::smallint = any (c.days)
  on conflict (class_id, session_date) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.w_ensure_sessions_internal(date, date) from public, anon, authenticated;

-- برای صفحهٔ «ارزیابی هفته»: فقط مدیران
create or replace function public.w_ensure_week(p_week_start date)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'denied' using errcode = '42501';
  end if;
  if p_week_start is null or p_week_start <> public.w_week_start(p_week_start) then
    raise exception 'invalid week' using errcode = '22023';
  end if;
  return public.w_ensure_sessions_internal(p_week_start, p_week_start + 6);
end $$;
revoke all on function public.w_ensure_week(date) from public, anon;
grant execute on function public.w_ensure_week(date) to authenticated;

-- «امروز» به وقت تنظیم‌شده — برای اینکه صفحهٔ مدیر و سرور یک هفته را ببینند
create or replace function public.w_today()
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone (select tz from public.w_settings where id = 1))::date
$$;
revoke all on function public.w_today() from public, anon;
grant execute on function public.w_today() to authenticated;

-- کار ساعتی: چه لینک‌هایی باید فرستاده شوند و به چه کسانی یادآوری شود.
-- فقط تابع سرور (service_role) می‌تواند آن را صدا بزند.
create or replace function public.w_cron_plan()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s      public.w_settings;
  local  timestamp;
  today  date;
  sends  jsonb := '[]'::jsonb;
  rems   jsonb := '[]'::jsonb;
begin
  select * into s from public.w_settings where id = 1;
  if not s.auto_send or s.approved_at is null then
    return jsonb_build_object('send', sends, 'remind', rems, 'auto', false);
  end if;
  local := now() at time zone s.tz;
  today := local::date;
  perform public.w_ensure_sessions_internal(today - 1, today);

  if extract(hour from local) >= s.send_hour then
    select coalesce(jsonb_agg(x.id), '[]'::jsonb) into sends from (
      select w.id from public.w_sessions w
      join public.w_classes c on c.id = w.class_id and c.active
      join public.q_teachers t on t.id = c.teacher_id and t.active
      where w.session_date between today - 1 and today
        and w.sent_at is null and w.email_error is null and w.revoked_at is null
        and w.submitted_at is null
      limit 200) x;
  end if;

  if extract(hour from local) >= s.reminder_hour then
    select coalesce(jsonb_agg(x.id), '[]'::jsonb) into rems from (
      select w.id from public.w_sessions w
      join public.w_classes c on c.id = w.class_id and c.active
      join public.q_teachers t on t.id = c.teacher_id and t.active
      where w.submitted_at is null and w.reminded_at is null and w.sent_at is not null
        and w.revoked_at is null
        and now() >= w.deadline and now() < w.deadline + interval '3 days'
      limit 200) x;
  end if;

  return jsonb_build_object('send', sends, 'remind', rems, 'auto', true);
end $$;
revoke all on function public.w_cron_plan() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.w_cron_plan() to service_role';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- ۵) فرم استاد با لینک شخصی (بدون حساب)
--    هر توکن فقط صنف و شاگردان همان جلسه را می‌بیند و فقط همان را می‌نویسد.
-- ---------------------------------------------------------------------
create or replace function public.w_find_session(p_token text)
returns public.w_sessions
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  w public.w_sessions;
  s public.w_settings;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    return null;
  end if;
  select * into s from public.w_settings where id = 1;
  select w0.* into w
  from public.w_sessions w0
  join public.w_classes c on c.id = w0.class_id and c.active
  left join public.q_teachers t on t.id = c.teacher_id
  where w0.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and w0.revoked_at is null
    and now() < w0.deadline + make_interval(days => s.grace_days)
    and coalesce(t.active, false);
  if not found then
    return null;
  end if;
  return w;
end $$;
revoke all on function public.w_find_session(text) from public, anon, authenticated;

-- گزینه‌های ثابت «مشکلات»
create or replace function public.w_problem_options()
returns text[] language sql immutable as $$
  select array['اینترنت ضعیف', 'غیبت زیاد', 'بی‌نظمی صنف', 'کمبود وقت', 'کمبود مواد درسی', 'مشکل دیگر']
$$;

create or replace function public.w_get_form(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  w  public.w_sessions;
  c  public.w_classes;
  tn text;
  a  public.w_session_answers;
begin
  w := public.w_find_session(p_token);
  if w.id is null then
    return null;
  end if;
  if w.opened_at is null then
    update public.w_sessions set opened_at = now() where id = w.id;
  end if;
  select * into c from public.w_classes where id = w.class_id;
  select full_name into tn from public.q_teachers where id = c.teacher_id;
  select * into a from public.w_session_answers where session_id = w.id;
  return jsonb_build_object(
    'class', jsonb_build_object('name', c.name, 'mode', c.mode),
    'teacher_name', tn,
    'session_date', w.session_date,
    'deadline', w.deadline,
    'late', now() > w.deadline,
    'problem_options', to_jsonb(public.w_problem_options()),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', st.id, 'name', st.full_name, 'attend_mode', st.attend_mode, 'level', st.level,
               'eval', (select jsonb_build_object('attendance', e.attendance, 'level', e.level, 'interested', e.interested, 'note', e.note)
                        from public.w_evals e where e.session_id = w.id and e.student_id = st.id))
             order by st.full_name)
      from public.w_students st where st.class_id = c.id and st.active), '[]'::jsonb),
    'answer', case when a.session_id is null then null else jsonb_build_object(
      'lesson', a.lesson, 'rating', a.rating, 'problems', to_jsonb(a.problems), 'problem_note', a.problem_note) end,
    'submitted_at', w.submitted_at
  );
end $$;

create or replace function public.w_submit_form(p_token text, p_class jsonb, p_evals jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  w        public.w_sessions;
  st       record;
  e        jsonb;
  att      text;
  lvl      smallint;
  intr     boolean;
  nt       text;
  rating   int;
  probs    text[];
  lesson   text;
  pnote    text;
  seen     int := 0;
begin
  w := public.w_find_session(p_token);
  if w.id is null then
    raise exception 'denied' using errcode = '42501';
  end if;
  if p_class is null or jsonb_typeof(p_class) <> 'object' or p_evals is null or jsonb_typeof(p_evals) <> 'array'
     or jsonb_array_length(p_evals) > 300 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  -- سؤال‌های صنف
  if coalesce(jsonb_typeof(p_class -> 'rating'), '') <> 'number' then
    raise exception 'required:rating' using errcode = '22023';
  end if;
  rating := (p_class ->> 'rating')::numeric;
  if rating not between 1 and 5 or (p_class ->> 'rating')::numeric <> rating then
    raise exception 'invalid:rating' using errcode = '22023';
  end if;
  lesson := nullif(btrim(coalesce(p_class ->> 'lesson', '')), '');
  if lesson is not null and length(lesson) > 300 then raise exception 'invalid:lesson' using errcode = '22023'; end if;
  pnote := nullif(btrim(coalesce(p_class ->> 'problem_note', '')), '');
  if pnote is not null and length(pnote) > 500 then raise exception 'invalid:problem_note' using errcode = '22023'; end if;
  if p_class ? 'problems' and jsonb_typeof(p_class -> 'problems') <> 'null' then
    if jsonb_typeof(p_class -> 'problems') <> 'array' then raise exception 'invalid:problems' using errcode = '22023'; end if;
    select coalesce(array_agg(distinct x), '{}') into probs from jsonb_array_elements_text(p_class -> 'problems') x;
    if not probs <@ public.w_problem_options() then raise exception 'invalid:problems' using errcode = '22023'; end if;
  else
    probs := '{}';
  end if;

  -- هر شاگرد فعال این صنف باید ارزیابی داشته باشد؛ شاگرد صنف دیگر پذیرفته نمی‌شود
  for st in select id from public.w_students where class_id = w.class_id and active
  loop
    select x into e from jsonb_array_elements(p_evals) x where x ->> 'student_id' = st.id::text limit 1;
    if e is null then
      raise exception 'required:%', st.id using errcode = '22023';
    end if;
    seen := seen + 1;
    att := e ->> 'attendance';
    if att is null or att not in ('in_person', 'online', 'absent') then
      raise exception 'invalid:%', st.id using errcode = '22023';
    end if;
    if att = 'absent' then
      lvl := null; intr := null;
    else
      if coalesce(jsonb_typeof(e -> 'level'), '') <> 'number' or coalesce(jsonb_typeof(e -> 'interested'), '') <> 'boolean' then
        raise exception 'required:%', st.id using errcode = '22023';
      end if;
      if (e ->> 'level')::numeric not in (1, 2, 3, 4, 5) then
        raise exception 'invalid:%', st.id using errcode = '22023';
      end if;
      lvl := (e ->> 'level')::smallint;
      intr := (e ->> 'interested')::boolean;
    end if;
    nt := nullif(btrim(coalesce(e ->> 'note', '')), '');
    if nt is not null and length(nt) > 300 then
      raise exception 'invalid:%', st.id using errcode = '22023';
    end if;
    insert into public.w_evals (session_id, student_id, attendance, level, interested, note)
    values (w.id, st.id, att, lvl, intr, nt)
    on conflict (session_id, student_id) do update
      set attendance = excluded.attendance, level = excluded.level, interested = excluded.interested, note = excluded.note;
  end loop;
  if jsonb_array_length(p_evals) > seen then
    -- شناسه‌ای فرستاده شده که شاگرد فعال این صنف نیست
    if exists (select 1 from jsonb_array_elements(p_evals) x
               where not exists (select 1 from public.w_students s2
                                 where s2.id::text = x ->> 'student_id' and s2.class_id = w.class_id and s2.active)) then
      raise exception 'invalid:student' using errcode = '22023';
    end if;
  end if;

  insert into public.w_session_answers (session_id, lesson, rating, problems, problem_note)
  values (w.id, lesson, rating, probs, pnote)
  on conflict (session_id) do update
    set lesson = excluded.lesson, rating = excluded.rating, problems = excluded.problems, problem_note = excluded.problem_note;

  update public.w_sessions
    set submitted_at = coalesce(submitted_at, now()), updated_at = now(), opened_at = coalesce(opened_at, now())
    where id = w.id;

  -- سطح فعلی هر شاگرد = سطح در آخرین جلسهٔ ارزیابی‌شده
  update public.w_students s set level = x.level
  from (
    select distinct on (e2.student_id) e2.student_id, e2.level
    from public.w_evals e2 join public.w_sessions s2 on s2.id = e2.session_id
    where e2.level is not null
      and e2.student_id in (select id from public.w_students where class_id = w.class_id)
    order by e2.student_id, s2.session_date desc
  ) x
  where s.id = x.student_id;

  return jsonb_build_object('ok', true, 'late', now() > w.deadline);
end $$;

revoke all on function public.w_get_form(text) from public;
revoke all on function public.w_submit_form(text, jsonb, jsonb) from public;
grant execute on function public.w_get_form(text) to anon, authenticated;
grant execute on function public.w_submit_form(text, jsonb, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- ۶) وارد کردن صنف‌ها و شاگردان نسخهٔ قبلی (فقط مدیران، چندبار اجرا = بی‌خطر)
-- ---------------------------------------------------------------------
create or replace function public.w_import_legacy()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  nc int;
  ns int;
begin
  if not public.is_admin() then
    raise exception 'denied' using errcode = '42501';
  end if;
  insert into public.w_classes (name, teacher_id, legacy_course_id)
  select left(btrim(co.book || coalesce(' · ' || nullif(btrim(co.class_name), ''), '')), 120),
         (select t.id from public.q_teachers t join public.profiles p on lower(p.email) = lower(t.email)
          where p.id = co.teacher_id limit 1),
         co.id::text
  from public.courses co
  where coalesce(btrim(co.book), '') <> ''
  on conflict (legacy_course_id) do nothing;
  get diagnostics nc = row_count;

  insert into public.w_students (class_id, full_name, legacy_student_id)
  select c.id, left(btrim(s.full_name), 120), s.id::text
  from public.students s
  join public.w_classes c on c.legacy_course_id = s.course_id::text
  where coalesce(btrim(s.full_name), '') <> ''
  on conflict (legacy_student_id) do nothing;
  get diagnostics ns = row_count;

  return jsonb_build_object('classes', nc, 'students', ns);
end $$;
revoke all on function public.w_import_legacy() from public, anon;
grant execute on function public.w_import_legacy() to authenticated;

commit;
