-- ۰۶ — سطح و علاقه‌ی شاگرد در ارزیابی هفته‌وار اختیاری می‌شود
-- استاد فقط حاضری همه را می‌زند؛ سطح را فقط برای شاگردانی که خودش انتخاب کند گزارش می‌دهد.
-- این فایل فقط تابع ثبت فرم (w_submit_form) را عوض می‌کند. داده‌ای پاک یا عوض نمی‌شود.
-- اجرا: Supabase → SQL Editor → New query → کل متن را پیست کنید → Run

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

revoke all on function public.w_submit_form(text, jsonb, jsonb) from public;
grant execute on function public.w_submit_form(text, jsonb, jsonb) to anon, authenticated;
