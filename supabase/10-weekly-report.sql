-- ۱۰ — گزارش هفته‌وارِ یکجا برای هر استاد
-- هفته‌ای یک لینک برای هر استاد. صفحهٔ اول: کدام صنف‌ها (و درس منزل) این هفته برگزار شد.
-- بعد برای هر صنف: کی غایب بود، کدام کتاب و عنوان؛ نمره، مشکلات و سطح اختیاری.
-- داده‌ای پاک نمی‌شود. لینک‌های قبلیِ روزانه تا مهلت خودشان کار می‌کنند.
-- اجرا بعد از ۰۹: Supabase → SQL Editor → Run

-- نمره دیگر اجباری نیست
alter table public.w_session_answers alter column rating drop not null;

-- برگزار شد / نشد (null = هنوز معلوم نیست)
alter table public.w_sessions add column if not exists held boolean;

-- روز ارسال گزارش هفته‌وار (۰ = یکشنبه … ۵ = جمعه، ۶ = شنبه)
alter table public.w_settings add column if not exists report_dow smallint not null default 5 check (report_dow between 0 and 6);

create table if not exists public.w_reports (
  id                uuid primary key default gen_random_uuid(),
  teacher_id        uuid not null references public.q_teachers(id) on delete cascade,
  week_start        date not null,
  deadline          timestamptz not null,
  token_hash        text unique,
  revoked_at        timestamptz,
  sent_at           timestamptz,
  opened_at         timestamptz,
  submitted_at      timestamptz,
  updated_at        timestamptz,
  reminded_at       timestamptz,
  email_error       text,
  home_lesson       boolean,
  home_lesson_title text check (home_lesson_title is null or length(home_lesson_title) <= 300),
  home_students     int check (home_students is null or home_students between 0 and 1000),
  home_days         text[] check (home_days is null or home_days <@ array['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه']),
  created_at        timestamptz not null default now(),
  unique (teacher_id, week_start)
);
create index if not exists w_reports_week on public.w_reports (week_start);
alter table public.w_reports enable row level security;
revoke all on public.w_reports from anon;
grant select, insert, update, delete on public.w_reports to authenticated;
drop policy if exists w_reports_admin on public.w_reports;
create policy w_reports_admin on public.w_reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- مهلت گزارش هفته: پایان یکشنبهٔ بعد (به وقت تنظیم‌شده)
create or replace function public.w_report_deadline(p_week date, tz text)
returns timestamptz language sql immutable as $$
  select ((p_week + 8)::timestamp) at time zone tz
$$;

-- گزارش این استاد در این هفته (اگر نباشد ساخته می‌شود)
create or replace function public.w_report_ensure(p_teacher uuid, p_week date)
returns public.w_reports
language plpgsql security definer set search_path = public as $$
declare
  r  public.w_reports;
  tz text;
begin
  if p_week is null or p_week <> public.w_week_start(p_week) then
    raise exception 'invalid week' using errcode = '22023';
  end if;
  select s.tz into tz from public.w_settings s where s.id = 1;
  insert into public.w_reports (teacher_id, week_start, deadline)
  values (p_teacher, p_week, public.w_report_deadline(p_week, tz))
  on conflict (teacher_id, week_start) do nothing;
  select * into r from public.w_reports where teacher_id = p_teacher and week_start = p_week;
  return r;
end $$;
revoke all on function public.w_report_ensure(uuid, date) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.w_report_ensure(uuid, date) to service_role';
  end if;
end $$;

-- یک ردیف برای هر صنف در هر هفته: اولین روز موجود، وگرنه روز اول صنف در آن هفته
create or replace function public.w_class_week_session(p_class uuid, p_week date, p_teacher uuid, p_deadline timestamptz)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid  uuid;
  d    date;
begin
  select w.id into sid from public.w_sessions w
  where w.class_id = p_class and w.week_start = p_week
  order by (w.submitted_at is null), w.session_date limit 1;
  if sid is not null then
    return sid;
  end if;
  select p_week + coalesce(min(x)::int, 0) into d from public.w_classes c, unnest(c.days) x where c.id = p_class;
  insert into public.w_sessions (class_id, teacher_id, session_date, week_start, deadline)
  values (p_class, p_teacher, coalesce(d, p_week), p_week, p_deadline)
  on conflict (class_id, session_date) do nothing
  returning id into sid;
  if sid is null then
    select w.id into sid from public.w_sessions w where w.class_id = p_class and w.session_date = coalesce(d, p_week);
  end if;
  return sid;
end $$;
revoke all on function public.w_class_week_session(uuid, date, uuid, timestamptz) from public, anon, authenticated;

-- از این پس «ارزیابی هفته» برای هر صنف فقط یک ردیف در هفته می‌سازد
create or replace function public.w_ensure_sessions_internal(p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare
  s  public.w_settings;
  n  int;
begin
  select * into s from public.w_settings where id = 1;
  insert into public.w_sessions (class_id, teacher_id, session_date, week_start, deadline)
  select c.id, c.teacher_id, x.d, public.w_week_start(x.d), public.w_report_deadline(public.w_week_start(x.d), s.tz)
  from public.w_classes c
  cross join lateral (
    select min(d0)::date as d from generate_series(p_from, p_to, interval '1 day') d0
    where extract(dow from d0)::smallint = any (c.days)
    group by public.w_week_start(d0::date)
  ) x
  where c.active and not coalesce(c.pending, false)
    and not exists (select 1 from public.w_sessions w2 where w2.class_id = c.id and w2.week_start = public.w_week_start(x.d))
  on conflict (class_id, session_date) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.w_ensure_sessions_internal(date, date) from public, anon, authenticated;

-- لینک گزارش هفته: معتبر تا مهلت + روزهای اضافه
create or replace function public.w_find_report(p_token text)
returns public.w_reports
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  r public.w_reports;
  s public.w_settings;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    return null;
  end if;
  select * into s from public.w_settings where id = 1;
  select r0.* into r
  from public.w_reports r0
  join public.q_teachers t on t.id = r0.teacher_id and t.active
  where r0.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and r0.revoked_at is null
    and now() < r0.deadline + make_interval(days => s.grace_days);
  if not found then
    return null;
  end if;
  return r;
end $$;
revoke all on function public.w_find_report(text) from public, anon, authenticated;

create or replace function public.w_get_report(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r  public.w_reports;
  tn text;
  hp jsonb;
begin
  r := public.w_find_report(p_token);
  if r.id is null then
    return null;
  end if;
  if r.opened_at is null then
    update public.w_reports set opened_at = now() where id = r.id;
  end if;
  select full_name into tn from public.q_teachers where id = r.teacher_id;
  select jsonb_build_object('students', r2.home_students, 'days', to_jsonb(r2.home_days)) into hp
  from public.w_reports r2
  where r2.teacher_id = r.teacher_id and r2.week_start < r.week_start and r2.home_lesson
    and (r2.home_students is not null or r2.home_days is not null)
  order by r2.week_start desc limit 1;
  return jsonb_build_object(
    'teacher_name', tn,
    'week_start', r.week_start,
    'deadline', r.deadline,
    'late', now() > r.deadline,
    'submitted_at', r.submitted_at,
    'problem_options', to_jsonb(public.w_problem_options()),
    'home', jsonb_build_object('held', r.home_lesson, 'title', r.home_lesson_title,
                               'students', r.home_students, 'days', to_jsonb(r.home_days)),
    'home_prev', hp,
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'mode', c.mode,
        'students', coalesce((
          select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'attend_mode', st.attend_mode, 'level', st.level)
                           order by st.full_name)
          from public.w_students st where st.class_id = c.id and st.active), '[]'::jsonb),
        'answer', (
          select jsonb_build_object(
            'held', w.held, 'lesson', a.lesson, 'rating', a.rating, 'problems', to_jsonb(coalesce(a.problems, '{}')),
            'problem_note', a.problem_note,
            'absent', coalesce((select jsonb_agg(e.student_id) from public.w_evals e where e.session_id = w.id and e.attendance = 'absent'), '[]'::jsonb),
            'levels', coalesce((select jsonb_object_agg(e.student_id, jsonb_build_object('level', e.level, 'interested', e.interested))
                                from public.w_evals e where e.session_id = w.id and e.level is not null), '{}'::jsonb))
          from public.w_sessions w left join public.w_session_answers a on a.session_id = w.id
          where w.class_id = c.id and w.week_start = r.week_start and w.held is not null
          order by w.session_date limit 1))
        order by c.name, c.id)
      from public.w_classes c
      where c.teacher_id = r.teacher_id and c.active and not coalesce(c.pending, false)), '[]'::jsonb)
  );
end $$;

-- p: {"classes":[{"class_id","held","absent":[ids],"lesson","rating","problems","problem_note","levels":[{"student_id","level","interested"}]}],
--     "home":{"held","title","students","days"}}
create or replace function public.w_submit_report(p_token text, p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r      public.w_reports;
  c      record;
  x      jsonb;
  v_held boolean;
  sid    uuid;
  lesson text;
  rating int;
  probs  text[];
  pnote  text;
  absent text[];
  lv     jsonb;
  st     record;
  att    text;
  lvl    smallint;
  intr   boolean;
  home   boolean;
  htitle text;
  hcount int;
  hdays  text[];
  n      numeric;
begin
  r := public.w_find_report(p_token);
  if r.id is null then
    raise exception 'denied' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'classes') <> 'array'
     or jsonb_array_length(p -> 'classes') > 50 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  -- درس منزل (یک «صنف» در صفحهٔ اول): اگر بلی، کتاب·عنوان، تعداد و روزها لازم است
  home := null; htitle := null; hcount := null; hdays := null;
  if jsonb_typeof(p -> 'home') = 'object' and coalesce(jsonb_typeof(p -> 'home' -> 'held'), 'null') <> 'null' then
    if jsonb_typeof(p -> 'home' -> 'held') <> 'boolean' then raise exception 'invalid:home' using errcode = '22023'; end if;
    home := (p -> 'home' ->> 'held')::boolean;
    if home then
      htitle := nullif(btrim(coalesce(p -> 'home' ->> 'title', '')), '');
      if htitle is null then raise exception 'required:home_title' using errcode = '22023'; end if;
      if length(htitle) > 300 then raise exception 'invalid:home_title' using errcode = '22023'; end if;
      if jsonb_typeof(p -> 'home' -> 'students') <> 'number' then raise exception 'required:home_students' using errcode = '22023'; end if;
      n := (p -> 'home' ->> 'students')::numeric;
      if n < 0 or n > 1000 or n <> trunc(n) then raise exception 'invalid:home_students' using errcode = '22023'; end if;
      hcount := n::int;
      if jsonb_typeof(p -> 'home' -> 'days') <> 'array' or jsonb_array_length(p -> 'home' -> 'days') = 0 then
        raise exception 'required:home_days' using errcode = '22023';
      end if;
      select array_agg(distinct d) into hdays from jsonb_array_elements_text(p -> 'home' -> 'days') d;
      if not hdays <@ array['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'] then
        raise exception 'invalid:home_days' using errcode = '22023';
      end if;
    end if;
  end if;

  -- هر صنفِ فعالِ این استاد باید «برگزار شد / نشد» داشته باشد
  for c in select * from public.w_classes
           where teacher_id = r.teacher_id and active and not coalesce(pending, false)
  loop
    select e into x from jsonb_array_elements(p -> 'classes') e where e ->> 'class_id' = c.id::text limit 1;
    if x is null or jsonb_typeof(x -> 'held') <> 'boolean' then
      raise exception 'required:%', c.id using errcode = '22023';
    end if;
    v_held := (x ->> 'held')::boolean;
    sid := public.w_class_week_session(c.id, r.week_start, r.teacher_id, r.deadline);

    if not v_held then
      delete from public.w_evals where session_id = sid;
      delete from public.w_session_answers where session_id = sid;
    else
      lesson := nullif(btrim(coalesce(x ->> 'lesson', '')), '');
      if lesson is null then raise exception 'required_lesson:%', c.id using errcode = '22023'; end if;
      if length(lesson) > 300 then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
      rating := null;
      if coalesce(jsonb_typeof(x -> 'rating'), 'null') <> 'null' then
        if jsonb_typeof(x -> 'rating') <> 'number' or (x ->> 'rating')::numeric not in (1, 2, 3, 4, 5) then
          raise exception 'invalid:%', c.id using errcode = '22023';
        end if;
        rating := (x ->> 'rating')::int;
      end if;
      probs := '{}';
      if coalesce(jsonb_typeof(x -> 'problems'), 'null') <> 'null' then
        if jsonb_typeof(x -> 'problems') <> 'array' then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
        select coalesce(array_agg(distinct e), '{}') into probs from jsonb_array_elements_text(x -> 'problems') e;
        if not probs <@ public.w_problem_options() then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
      end if;
      pnote := nullif(btrim(coalesce(x ->> 'problem_note', '')), '');
      if pnote is not null and length(pnote) > 500 then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
      absent := '{}';
      if coalesce(jsonb_typeof(x -> 'absent'), 'null') <> 'null' then
        if jsonb_typeof(x -> 'absent') <> 'array' then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
        select coalesce(array_agg(e), '{}') into absent from jsonb_array_elements_text(x -> 'absent') e;
      end if;
      if exists (select 1 from unnest(absent) a
                 where not exists (select 1 from public.w_students s2 where s2.id::text = a and s2.class_id = c.id and s2.active)) then
        raise exception 'invalid:%', c.id using errcode = '22023';
      end if;

      insert into public.w_session_answers (session_id, lesson, rating, problems, problem_note)
      values (sid, lesson, rating, probs, pnote)
      on conflict (session_id) do update
        set lesson = excluded.lesson, rating = excluded.rating, problems = excluded.problems, problem_note = excluded.problem_note;

      delete from public.w_evals e using public.w_students s3
        where e.session_id = sid and s3.id = e.student_id and not s3.active;
      for st in select * from public.w_students where class_id = c.id and active
      loop
        att := case when st.id::text = any (absent) then 'absent' else st.attend_mode end;
        lvl := null; intr := null;
        if att <> 'absent' and jsonb_typeof(x -> 'levels') = 'array' then
          select e into lv from jsonb_array_elements(x -> 'levels') e where e ->> 'student_id' = st.id::text limit 1;
          if lv is not null then
            if coalesce(jsonb_typeof(lv -> 'level'), 'null') <> 'null' then
              if jsonb_typeof(lv -> 'level') <> 'number' or (lv ->> 'level')::numeric not in (1, 2, 3, 4, 5) then
                raise exception 'invalid:%', c.id using errcode = '22023';
              end if;
              lvl := (lv ->> 'level')::smallint;
            end if;
            if coalesce(jsonb_typeof(lv -> 'interested'), 'null') <> 'null' then
              if jsonb_typeof(lv -> 'interested') <> 'boolean' then raise exception 'invalid:%', c.id using errcode = '22023'; end if;
              intr := (lv ->> 'interested')::boolean;
            end if;
          end if;
        end if;
        insert into public.w_evals (session_id, student_id, attendance, level, interested)
        values (sid, st.id, att, lvl, intr)
        on conflict (session_id, student_id) do update
          set attendance = excluded.attendance, level = excluded.level, interested = excluded.interested;
      end loop;
    end if;

    update public.w_sessions
      set held = v_held, teacher_id = r.teacher_id,
          submitted_at = coalesce(submitted_at, now()), updated_at = now(), opened_at = coalesce(opened_at, now())
      where id = sid;

    -- روزهای دیگرِ همین صنف در همین هفته که خالی‌اند، دیگر لازم نیستند
    delete from public.w_sessions w
      where w.class_id = c.id and w.week_start = r.week_start and w.id <> sid
        and w.submitted_at is null
        and not exists (select 1 from public.w_session_answers a where a.session_id = w.id)
        and not exists (select 1 from public.w_evals e where e.session_id = w.id);

    -- سطح فعلی هر شاگرد = سطح در آخرین جلسهٔ ارزیابی‌شده
    update public.w_students s set level = q.level
    from (
      select distinct on (e2.student_id) e2.student_id, e2.level
      from public.w_evals e2 join public.w_sessions s2 on s2.id = e2.session_id
      where e2.level is not null and e2.student_id in (select id from public.w_students where class_id = c.id)
      order by e2.student_id, s2.session_date desc
    ) q
    where s.id = q.student_id;
  end loop;

  update public.w_reports
    set home_lesson = home, home_lesson_title = htitle, home_students = hcount, home_days = hdays,
        submitted_at = coalesce(submitted_at, now()), updated_at = now(), opened_at = coalesce(opened_at, now())
    where id = r.id;

  return jsonb_build_object('ok', true, 'late', now() > r.deadline);
end $$;

revoke all on function public.w_get_report(text) from public;
revoke all on function public.w_submit_report(text, jsonb) from public;
grant execute on function public.w_get_report(text) to anon, authenticated;
grant execute on function public.w_submit_report(text, jsonb) to anon, authenticated;

-- «ثبت صنف جدید» در آخر فرم: لینک گزارش هفته هم استاد را می‌شناسد
create or replace function public.w_teacher_from_token(p_token text)
returns uuid
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  tid uuid;
  w   public.w_sessions;
  r   public.w_reports;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    return null;
  end if;
  select l.teacher_id into tid
  from public.w_reg_links l
  join public.q_teachers t on t.id = l.teacher_id and t.active
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and l.revoked_at is null and now() < l.expires_at;
  if tid is not null then
    return tid;
  end if;
  r := public.w_find_report(p_token);
  if r.id is not null then
    return r.teacher_id;
  end if;
  w := public.w_find_session(p_token);
  if w.id is null then
    return null;
  end if;
  select coalesce(w.teacher_id, c.teacher_id) into tid
  from public.w_classes c join public.q_teachers t on t.id = coalesce(w.teacher_id, c.teacher_id) and t.active
  where c.id = w.class_id;
  return tid;
end $$;
revoke all on function public.w_teacher_from_token(text) from public, anon, authenticated;

-- کار ساعتی: در روز گزارش، یک گزارش برای هر استادی که صنف فعال دارد؛ یادآوری بعد از مهلت.
-- لینک‌های روزانهٔ قدیمی دیگر فرستاده نمی‌شوند.
create or replace function public.w_cron_plan()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s      public.w_settings;
  local  timestamp;
  today  date;
  wk     date;
  t      record;
  sends  jsonb := '[]'::jsonb;
  rems   jsonb := '[]'::jsonb;
begin
  select * into s from public.w_settings where id = 1;
  if not s.auto_send or s.approved_at is null then
    return jsonb_build_object('send', '[]'::jsonb, 'remind', '[]'::jsonb, 'reports_send', sends, 'reports_remind', rems, 'auto', false);
  end if;
  local := now() at time zone s.tz;
  today := local::date;
  wk := public.w_week_start(today);

  if extract(dow from today)::int >= s.report_dow and extract(hour from local) >= s.send_hour then
    for t in select distinct q.id from public.q_teachers q
             join public.w_classes c on c.teacher_id = q.id and c.active and not coalesce(c.pending, false)
             where q.active
    loop
      perform public.w_report_ensure(t.id, wk);
    end loop;
    select coalesce(jsonb_agg(x.id), '[]'::jsonb) into sends from (
      select r.id from public.w_reports r join public.q_teachers q on q.id = r.teacher_id and q.active
      where r.week_start = wk and r.sent_at is null and r.email_error is null and r.revoked_at is null and r.submitted_at is null
      limit 200) x;
  end if;

  if extract(hour from local) >= s.reminder_hour then
    select coalesce(jsonb_agg(x.id), '[]'::jsonb) into rems from (
      select r.id from public.w_reports r join public.q_teachers q on q.id = r.teacher_id and q.active
      where r.submitted_at is null and r.reminded_at is null and r.sent_at is not null and r.revoked_at is null
        and now() >= r.deadline and now() < r.deadline + interval '3 days'
      limit 200) x;
  end if;

  return jsonb_build_object('send', '[]'::jsonb, 'remind', '[]'::jsonb, 'reports_send', sends, 'reports_remind', rems, 'auto', true);
end $$;
revoke all on function public.w_cron_plan() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.w_cron_plan() to service_role';
  end if;
end $$;
