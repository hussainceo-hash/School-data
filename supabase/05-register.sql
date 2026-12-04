-- =====================================================================
--  ثبت صنف توسط خود استاد
--  Supabase → SQL Editor → New query → همهٔ این فایل → Run
--  پیش‌نیاز: 02 و 03 اجرا شده باشند. اجرای دوباره بی‌خطر است.
--
--  استاد با لینک شخصی خودش (لینک «ثبت صنف» یا لینک ارزیابی هفته) صنف تازه
--  و شاگردانش را ثبت می‌کند. صنف ثبت‌شده «در انتظار تأیید» می‌ماند و فقط
--  بعد از تأیید مدیر فعال می‌شود و ایمیل ارزیابی می‌گیرد.
-- =====================================================================

begin;

alter table public.w_classes add column if not exists pending boolean not null default false;
alter table public.w_classes add column if not exists registered_by uuid references public.q_teachers(id) on delete set null;
alter table public.w_classes add column if not exists registered_at timestamptz;

-- لینک «ثبت صنف» برای هر استاد. خود لینک ذخیره نمی‌شود؛ فقط هش آن.
create table if not exists public.w_reg_links (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.q_teachers(id) on delete cascade,
  token_hash  text unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  revoked_at  timestamptz,
  sent_at     timestamptz,
  opened_at   timestamptz,
  used_at     timestamptz,
  email_error text
);
create index if not exists w_reg_links_teacher on public.w_reg_links (teacher_id);

alter table public.w_reg_links enable row level security;
revoke all on public.w_reg_links from anon;
grant select, insert, update, delete on public.w_reg_links to authenticated;
drop policy if exists w_reg_links_admin on public.w_reg_links;
create policy w_reg_links_admin on public.w_reg_links for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- کدام استاد؟ از لینک ثبت صنف، یا از لینک ارزیابی هفتهٔ معتبر.
create or replace function public.w_teacher_from_token(p_token text)
returns uuid
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  tid uuid;
  w   public.w_sessions;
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

-- فرم: نام استاد و صنف‌های خودِ او (فقط نام، روز، شکل، تعداد شاگرد، وضعیت)
create or replace function public.w_reg_get(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  tid uuid;
begin
  tid := public.w_teacher_from_token(p_token);
  if tid is null then
    return null;
  end if;
  update public.w_reg_links set opened_at = coalesce(opened_at, now())
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  return jsonb_build_object(
    'teacher_name', (select full_name from public.q_teachers where id = tid),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', c.name, 'mode', c.mode, 'days', to_jsonb(c.days), 'pending', c.pending,
               'students', (select count(*) from public.w_students s where s.class_id = c.id and s.active))
             order by c.pending desc, c.name)
      from public.w_classes c
      where c.teacher_id = tid and (c.active or c.pending)), '[]'::jsonb)
  );
end $$;

-- ثبت یک صنف تازه با شاگردانش (در انتظار تأیید مدیر)
create or replace function public.w_reg_submit(p_token text, p_class jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  tid    uuid;
  nm     text;
  md     text;
  dys    smallint[];
  st     jsonb;
  sn     text;
  sa     text;
  sl     smallint;
  cid    uuid;
  n      int := 0;
begin
  tid := public.w_teacher_from_token(p_token);
  if tid is null then
    raise exception 'denied' using errcode = '42501';
  end if;
  if p_class is null or jsonb_typeof(p_class) <> 'object' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if (select count(*) from public.w_classes where registered_by = tid and pending) >= 10 then
    raise exception 'too_many' using errcode = '22023';
  end if;

  nm := btrim(coalesce(p_class ->> 'name', ''));
  if length(nm) not between 1 and 120 then raise exception 'required:name' using errcode = '22023'; end if;
  md := p_class ->> 'mode';
  if md is null or md not in ('in_person', 'online') then raise exception 'required:mode' using errcode = '22023'; end if;
  if coalesce(jsonb_typeof(p_class -> 'days'), '') <> 'array' then raise exception 'required:days' using errcode = '22023'; end if;
  begin
    select coalesce(array_agg(distinct (x)::smallint order by (x)::smallint), '{}') into dys
    from jsonb_array_elements_text(p_class -> 'days') x;
  exception when others then
    raise exception 'invalid:days' using errcode = '22023';
  end;
  if cardinality(dys) not between 1 and 2 or not dys <@ array[0,1,2,3,4,5,6]::smallint[] then
    raise exception 'required:days' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_class -> 'students'), '') <> 'array' or jsonb_array_length(p_class -> 'students') > 100 then
    raise exception 'invalid:students' using errcode = '22023';
  end if;

  insert into public.w_classes (name, teacher_id, mode, days, active, pending, registered_by, registered_at)
  values (nm, tid, md, dys, false, true, tid, now())
  returning id into cid;

  for st in select * from jsonb_array_elements(p_class -> 'students')
  loop
    if jsonb_typeof(st) <> 'object' then raise exception 'invalid:students' using errcode = '22023'; end if;
    sn := btrim(coalesce(st ->> 'name', ''));
    if sn = '' then continue; end if;
    if length(sn) > 120 then raise exception 'invalid:students' using errcode = '22023'; end if;
    sa := coalesce(st ->> 'attend_mode', case when md = 'online' then 'online' else 'in_person' end);
    if sa not in ('in_person', 'online') then raise exception 'invalid:students' using errcode = '22023'; end if;
    if st -> 'level' is null or jsonb_typeof(st -> 'level') = 'null' then
      sl := null;
    elsif jsonb_typeof(st -> 'level') = 'number' and (st ->> 'level')::numeric in (1, 2, 3, 4, 5) then
      sl := (st ->> 'level')::smallint;
    else
      raise exception 'invalid:students' using errcode = '22023';
    end if;
    insert into public.w_students (class_id, full_name, attend_mode, level) values (cid, sn, sa, sl);
    n := n + 1;
  end loop;

  update public.w_reg_links set used_at = now()
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  return jsonb_build_object('ok', true, 'students', n);
end $$;

revoke all on function public.w_reg_get(text) from public;
revoke all on function public.w_reg_submit(text, jsonb) from public;
grant execute on function public.w_reg_get(text) to anon, authenticated;
grant execute on function public.w_reg_submit(text, jsonb) to anon, authenticated;

-- تأییدشده‌ها دیگر «در انتظار» نیستند
create or replace function public.w_classes_clear_pending()
returns trigger language plpgsql as $$
begin
  if new.active and new.pending then
    new.pending := false;
  end if;
  return new;
end $$;
drop trigger if exists w_classes_clear_pending on public.w_classes;
create trigger w_classes_clear_pending before update on public.w_classes
  for each row execute function public.w_classes_clear_pending();

revoke all on function public.w_today() from public, anon;
grant execute on function public.w_today() to authenticated;

commit;
