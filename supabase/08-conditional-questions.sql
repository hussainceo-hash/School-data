-- 08) سؤال شرطی: یک سؤال فقط وقتی دیده و پرسیده می‌شود که پاسخ یک سؤال قبلی
--     یکی از گزینه‌های مشخص باشد. مثال: «چند شاگرد دارید؟» فقط وقتی «بلی».
--     show_if = {"q": "<id سؤال قبلی>", "in": ["بلی"]}
--     سؤال پنهان الزامی حساب نمی‌شود و پاسخ آن ذخیره نمی‌شود.

alter table public.q_questions add column if not exists show_if jsonb;
alter table public.q_questions drop constraint if exists q_questions_show_if_shape;
alter table public.q_questions add constraint q_questions_show_if_shape check (
  show_if is null or (
    jsonb_typeof(show_if) = 'object'
    and jsonb_typeof(show_if -> 'q') = 'string'
    and jsonb_typeof(show_if -> 'in') = 'array'
    and jsonb_array_length(show_if -> 'in') between 1 and 20
  )
);

create or replace function public.q_get_form(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  inv   public.q_invitations;
  r     public.q_rounds;
  ans   public.q_answers;
  tname text;
begin
  inv := public.q_find_invitation(p_token);
  if inv.id is null then
    return null;
  end if;
  if inv.opened_at is null then
    update public.q_invitations set opened_at = now() where id = inv.id;
  end if;
  select * into r from public.q_rounds where id = inv.round_id;
  select full_name into tname from public.q_teachers where id = inv.teacher_id;
  select * into ans from public.q_answers where invitation_id = inv.id;
  return jsonb_build_object(
    'title', r.title,
    'intro', r.intro,
    'teacher_name', tname,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', q.id, 'prompt', q.prompt, 'kind', q.kind,
               'required', q.required, 'options', q.options, 'show_if', q.show_if)
             order by q.position, q.id)
      from public.q_questions q where q.round_id = r.id), '[]'::jsonb),
    'answer', case when ans.invitation_id is null then null
                   else jsonb_build_object('data', ans.data, 'note', ans.note, 'updated_at', ans.updated_at) end
  );
end $$;

create or replace function public.q_submit_form(p_token text, p_data jsonb, p_note text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  inv   public.q_invitations;
  q     public.q_questions;
  v     jsonb;
  pv    jsonb;
  clean jsonb := '{}'::jsonb;
  n     numeric;
begin
  inv := public.q_find_invitation(p_token);
  if inv.id is null then
    raise exception 'denied' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if p_note is not null and length(p_note) > 2000 then
    raise exception 'note_too_long' using errcode = '22023';
  end if;

  for q in select * from public.q_questions where round_id = inv.round_id order by position, id
  loop
    -- conditional question: shown only if the earlier answer (already checked
    -- and kept in clean) matches; a hidden question is skipped entirely
    if q.show_if is not null then
      pv := clean -> (q.show_if ->> 'q');
      if pv is null
         or not (
           (jsonb_typeof(pv) = 'string' and (q.show_if -> 'in') ? (pv #>> '{}'))
           or (jsonb_typeof(pv) = 'array' and exists (
                 select 1 from jsonb_array_elements_text(pv) e where (q.show_if -> 'in') ? e))
         ) then
        continue;
      end if;
    end if;

    v := p_data -> q.id::text;
    if v is null or v = 'null'::jsonb
       or (q.kind = 'multi' and jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0)
       or (q.kind = 'text' and jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then
      if q.required then
        raise exception 'required:%', q.id using errcode = '22023';
      end if;
      continue;
    end if;

    if q.kind = 'single' then
      if jsonb_typeof(v) <> 'string' or not (q.options ? (v #>> '{}')) then
        raise exception 'invalid:%', q.id using errcode = '22023';
      end if;
    elsif q.kind = 'multi' then
      if jsonb_typeof(v) <> 'array' or exists (
           select 1 from jsonb_array_elements(v) e
           where jsonb_typeof(e) <> 'string' or not (q.options ? (e #>> '{}'))) then
        raise exception 'invalid:%', q.id using errcode = '22023';
      end if;
      select coalesce(jsonb_agg(distinct e), '[]'::jsonb) into v from jsonb_array_elements(v) e;
    elsif q.kind = 'number' then
      if jsonb_typeof(v) <> 'number' then
        raise exception 'invalid:%', q.id using errcode = '22023';
      end if;
      n := (v #>> '{}')::numeric;
      if n < 0 or n > 100000 or n <> trunc(n) then
        raise exception 'invalid:%', q.id using errcode = '22023';
      end if;
    else -- text
      if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 1000 then
        raise exception 'invalid:%', q.id using errcode = '22023';
      end if;
      v := to_jsonb(btrim(v #>> '{}'));
    end if;

    clean := clean || jsonb_build_object(q.id::text, v);
  end loop;

  insert into public.q_answers (invitation_id, data, note)
  values (inv.id, clean, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (invitation_id) do update
    set data = excluded.data, note = excluded.note, updated_at = now();

  update public.q_invitations
    set answered_at = now(), opened_at = coalesce(opened_at, now())
    where id = inv.id;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.q_get_form(text) from public;
revoke all on function public.q_submit_form(text, jsonb, text) from public;
grant execute on function public.q_get_form(text) to anon, authenticated;
grant execute on function public.q_submit_form(text, jsonb, text) to anon, authenticated;
