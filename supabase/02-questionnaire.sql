-- =====================================================================
--  سامانهٔ پرسش‌نامهٔ استادان — بخش دیتابیس
--  Supabase Dashboard → SQL Editor → New query → همهٔ این فایل → Run
--
--  پیش‌نیاز: اسکریپت امنیتی قبلی (supabase-security.sql) اجرا شده باشد.
--  داده‌های قدیمی (صنف‌ها، شاگردان، حاضری، ...) دست نمی‌خورند؛ فقط از این
--  پس تنها دو مدیر (owner و deputy) آن‌ها را می‌بینند.
--  اگر خطا داد، هیچ تغییری اعمال نمی‌شود (همه در یک تراکنش است).
-- =====================================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- ۱) نقش معاون (deputy)
-- ---------------------------------------------------------------------
do $$
declare
  col record;
  c record;
begin
  select data_type, udt_schema, udt_name into col
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

  if col.data_type = 'USER-DEFINED' then
    -- نقش از نوع enum است: مقدار deputy را اضافه کن
    execute format('alter type %I.%I add value if not exists %L', col.udt_schema, col.udt_name, 'deputy');
  else
    -- اگر محدودیتی (check) روی role هست، آن را با نسخه‌ای که deputy را می‌پذیرد عوض کن
    for c in
      select conname from pg_constraint
      where conrelid = 'public.profiles'::regclass and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%role%'
    loop
      execute format('alter table public.profiles drop constraint %I', c.conname);
    end loop;
    alter table public.profiles add constraint profiles_role_check
      check (role in ('owner', 'deputy', 'teacher')) not valid;
  end if;
end $$;

-- مدیر = owner، یا deputy تأییدشده
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and (role::text = 'owner' or (role::text = 'deputy' and status::text = 'approved'))
  );
$$;

-- is_owner بدون تغییر رفتار، فقط با role::text تا با enum هم کار کند
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role::text = 'owner');
$$;

-- از این پس «تأییدشده» یعنی فقط مدیران. با این کار همهٔ جدول‌های قدیمی
-- (که policyهایشان بر پایهٔ is_approved است) فقط برای دو مدیر باز می‌مانند
-- و استادان دیگر هیچ دسترسی‌ای به آن‌ها ندارند.
create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin();
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------
-- ۲) جدول‌های پرسش‌نامه
-- ---------------------------------------------------------------------
create table if not exists public.q_teachers (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null check (length(btrim(full_name)) between 1 and 120),
  email      text not null check (length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists q_teachers_email_key on public.q_teachers (lower(email));

create table if not exists public.q_rounds (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(btrim(title)) between 1 and 200),
  intro      text check (intro is null or length(intro) <= 2000),
  status     text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_at timestamptz not null default now(),
  opened_at  timestamptz,
  closed_at  timestamptz
);

create table if not exists public.q_questions (
  id         uuid primary key default gen_random_uuid(),
  round_id   uuid not null references public.q_rounds(id) on delete cascade,
  position   int  not null default 0,
  prompt     text not null check (length(btrim(prompt)) between 1 and 500),
  kind       text not null check (kind in ('single', 'multi', 'number', 'text')),
  required   boolean not null default true,
  options    jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array')
);
create index if not exists q_questions_round on public.q_questions (round_id, position);

-- یک لینک برای هر استاد در هر دور. خود لینک ذخیره نمی‌شود؛ فقط هش SHA-256 آن.
create table if not exists public.q_invitations (
  id          uuid primary key default gen_random_uuid(),
  round_id    uuid not null references public.q_rounds(id) on delete cascade,
  teacher_id  uuid not null references public.q_teachers(id) on delete cascade,
  token_hash  text unique,
  revoked_at  timestamptz,
  sent_at     timestamptz,
  opened_at   timestamptz,
  answered_at timestamptz,
  email_error text,
  created_at  timestamptz not null default now(),
  unique (round_id, teacher_id)
);

create table if not exists public.q_answers (
  invitation_id uuid primary key references public.q_invitations(id) on delete cascade,
  data          jsonb not null default '{}'::jsonb,
  note          text check (note is null or length(note) <= 2000),
  submitted_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- ۳) دسترسی: فقط دو مدیر؛ ناشناس و استاد هیچ دسترسی مستقیمی ندارند
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['q_teachers', 'q_rounds', 'q_questions', 'q_invitations', 'q_answers']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- ۴) دو تابع عمومی برای استادان (تنها راه ورود با لینک)
--    هر توکن فقط پاسخ همان استاد در همان دور را می‌خواند و می‌نویسد.
--    اگر دور بسته باشد، لینک لغو شده باشد یا استاد حذف شده باشد: هیچ.
-- ---------------------------------------------------------------------
create or replace function public.q_find_invitation(p_token text)
returns public.q_invitations
language plpgsql stable security definer set search_path = public, extensions as $$
declare inv public.q_invitations;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    return null;
  end if;
  select i.* into inv
  from public.q_invitations i
  join public.q_rounds r on r.id = i.round_id
  join public.q_teachers t on t.id = i.teacher_id
  where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and i.revoked_at is null
    and r.status = 'open'
    and t.active;
  if not found then
    return null;
  end if;
  return inv;
end $$;
revoke all on function public.q_find_invitation(text) from public, anon, authenticated;

create or replace function public.q_get_form(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  inv public.q_invitations;
  r   public.q_rounds;
  tname text;
  ans public.q_answers;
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
               'required', q.required, 'options', q.options)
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

commit;
