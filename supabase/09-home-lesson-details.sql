-- ۰۹ — درس منزل در فرم هفته‌وار: اگر «بلی»، تعداد شاگردان و روزهای درس منزل هم (اختیاری)
-- به این ترتیب استاد همه‌چیز را از همان یک لینک هفته‌وار می‌فرستد. داده‌ای پاک یا عوض نمی‌شود.
-- اجرا بعد از ۰۷: Supabase → SQL Editor → Run

alter table public.w_session_answers add column if not exists home_students int
  check (home_students is null or home_students between 0 and 1000);
alter table public.w_session_answers add column if not exists home_days text[]
  check (home_days is null or home_days <@ array['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه']);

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
      'lesson', a.lesson, 'rating', a.rating, 'problems', to_jsonb(a.problems), 'problem_note', a.problem_note,
      'home_lesson', a.home_lesson, 'home_lesson_title', a.home_lesson_title,
      'home_students', a.home_students, 'home_days', to_jsonb(a.home_days)) end,
    -- last answer of this class with a home lesson, to prefill students and days
    'home_prev', (select jsonb_build_object('students', a2.home_students, 'days', to_jsonb(a2.home_days))
                  from public.w_session_answers a2 join public.w_sessions s2 on s2.id = a2.session_id
                  where s2.class_id = w.class_id and s2.id <> w.id and a2.home_lesson
                    and (a2.home_students is not null or a2.home_days is not null)
                  order by s2.session_date desc limit 1),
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
  home     boolean;
  htitle   text;
  hcount   int;
  hdays    text[];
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
  -- درس با فامیل (اختیاری): بلی / نخیر، و اگر بلی، کتاب · عنوان
  home := null; htitle := null; hcount := null; hdays := null;
  if coalesce(jsonb_typeof(p_class -> 'home_lesson'), 'null') <> 'null' then
    if jsonb_typeof(p_class -> 'home_lesson') <> 'boolean' then raise exception 'invalid:home_lesson' using errcode = '22023'; end if;
    home := (p_class ->> 'home_lesson')::boolean;
    if home then
      htitle := nullif(btrim(coalesce(p_class ->> 'home_lesson_title', '')), '');
      if htitle is not null and length(htitle) > 300 then raise exception 'invalid:home_lesson' using errcode = '22023'; end if;
      if coalesce(jsonb_typeof(p_class -> 'home_students'), 'null') <> 'null' then
        if jsonb_typeof(p_class -> 'home_students') <> 'number'
           or (p_class ->> 'home_students')::numeric not between 0 and 1000
           or (p_class ->> 'home_students')::numeric <> trunc((p_class ->> 'home_students')::numeric) then
          raise exception 'invalid:home_students' using errcode = '22023';
        end if;
        hcount := (p_class ->> 'home_students')::int;
      end if;
      if coalesce(jsonb_typeof(p_class -> 'home_days'), 'null') <> 'null' then
        if jsonb_typeof(p_class -> 'home_days') <> 'array' then raise exception 'invalid:home_days' using errcode = '22023'; end if;
        select array_agg(distinct x) into hdays from jsonb_array_elements_text(p_class -> 'home_days') x;
        if hdays is not null and not hdays <@ array['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'] then
          raise exception 'invalid:home_days' using errcode = '22023';
        end if;
      end if;
    end if;
  end if;
  if p_class ? 'problems' and jsonb_typeof(p_class -> 'problems') <> 'null' then
    if jsonb_typeof(p_class -> 'problems') <> 'array' then raise exception 'invalid:problems' using errcode = '22023'; end if;
    select coalesce(array_agg(distinct x), '{}') into probs from jsonb_array_elements_text(p_class -> 'problems') x;
    if not probs <@ public.w_problem_options() then raise exception 'invalid:problems' using errcode = '22023'; end if;
  else
    probs := '{}';
  end if;

  -- هر شاگرد فعال این صنف باید حاضری داشته باشد (سطح اختیاری)؛ شاگرد صنف دیگر پذیرفته نمی‌شود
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
    lvl := null; intr := null;
    if att <> 'absent' then
      -- سطح و علاقه اختیاری است: فقط اگر استاد گزارش داده باشد بررسی و ثبت می‌شود
      if coalesce(jsonb_typeof(e -> 'level'), 'null') <> 'null' then
        if jsonb_typeof(e -> 'level') <> 'number' or (e ->> 'level')::numeric not in (1, 2, 3, 4, 5) then
          raise exception 'invalid:%', st.id using errcode = '22023';
        end if;
        lvl := (e ->> 'level')::smallint;
      end if;
      if coalesce(jsonb_typeof(e -> 'interested'), 'null') <> 'null' then
        if jsonb_typeof(e -> 'interested') <> 'boolean' then
          raise exception 'invalid:%', st.id using errcode = '22023';
        end if;
        intr := (e ->> 'interested')::boolean;
      end if;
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

  insert into public.w_session_answers (session_id, lesson, rating, problems, problem_note, home_lesson, home_lesson_title, home_students, home_days)
  values (w.id, lesson, rating, probs, pnote, home, htitle, hcount, hdays)
  on conflict (session_id) do update
    set lesson = excluded.lesson, rating = excluded.rating, problems = excluded.problems, problem_note = excluded.problem_note,
        home_lesson = excluded.home_lesson, home_lesson_title = excluded.home_lesson_title,
        home_students = excluded.home_students, home_days = excluded.home_days;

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
