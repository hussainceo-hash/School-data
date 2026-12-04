-- دفتر شعبه — ساختار دیتابیس Supabase (نسخه‌ی ۲: صنف‌ها و نصاب از پیش تعریف‌شده)
-- این متن را کامل در Supabase → SQL Editor بچسبانید و Run بزنید.

create extension if not exists pgcrypto;

-- اساتید: هر استاد یک توکن (لینک شخصی) دارد
create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  token text not null unique default encode(gen_random_bytes(8), 'hex'),
  active boolean not null default true,
  last_sent_at timestamptz,
  created_at timestamptz not null default now()
);

-- اگر جدول اساتید را از نسخه‌ی قبلی دارید، ستون ایمیل اضافه می‌شود
alter table public.teachers add column if not exists email text;

-- کتاب‌ها و عنوان درس‌ها به ترتیب
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  lessons text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- صنف‌ها: هر صنف یک استاد و یک کتاب دارد
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  teacher_id uuid references public.teachers(id) on delete set null,
  book_id uuid references public.books(id) on delete set null,
  created_at timestamptz not null default now()
);

-- گزارش‌ها: برای هر صنف، هر هفته یک ردیف
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete set null,
  class_name text not null,
  week_start date not null,
  sessions int,
  lessons text[] not null default '{}',
  topics text,
  total_students int,
  absent_count int default 0,
  absent_names text,
  notes text,
  submitted_at timestamptz not null default now(),
  unique (class_id, week_start)
);

-- امنیت: فقط مدیران واردشده به جدول‌ها دسترسی مستقیم دارند
alter table public.teachers enable row level security;
alter table public.books    enable row level security;
alter table public.classes  enable row level security;
alter table public.reports  enable row level security;

drop policy if exists managers_all on public.teachers;
create policy managers_all on public.teachers for all to authenticated using (true) with check (true);
drop policy if exists managers_all on public.books;
create policy managers_all on public.books    for all to authenticated using (true) with check (true);
drop policy if exists managers_all on public.classes;
create policy managers_all on public.classes  for all to authenticated using (true) with check (true);
drop policy if exists managers_all on public.reports;
create policy managers_all on public.reports  for all to authenticated using (true) with check (true);

-- استاد بدون ورود: فقط با توکن، و فقط صنف‌های خودش
create or replace function public.teacher_info(p_token text, p_week date)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object(
    'name', t.name,
    'books', coalesce((select json_agg(json_build_object('title', bb.title, 'lessons', bb.lessons) order by bb.created_at, bb.title) from books bb), '[]'::json),
    'classes', coalesce((
      select json_agg(json_build_object(
        'id', c.id,
        'name', c.name,
        'book_title', b.title,
        'lessons', coalesce(b.lessons, '{}'),
        'covered', coalesce((
          select array_agg(distinct l) from reports r2, unnest(r2.lessons) l
          where r2.class_id = c.id and r2.week_start < p_week), '{}'),
        'last_total', (
          select r3.total_students from reports r3
          where r3.class_id = c.id and r3.week_start < p_week
          order by r3.week_start desc limit 1),
        'report', (
          select row_to_json(x) from (
            select r.sessions, r.lessons, r.topics, r.total_students, r.absent_count,
                   r.absent_names, r.notes, r.submitted_at
            from reports r where r.class_id = c.id and r.week_start = p_week) x)
      ) order by c.name)
      from classes c left join books b on b.id = c.book_id
      where c.teacher_id = t.id), '[]'::json)
  )
  from teachers t
  where t.token = p_token and t.active;
$$;

create or replace function public.submit_report(
  p_token text, p_week date, p_class_id uuid, p_sessions int, p_lessons text[], p_topics text,
  p_total int, p_absent_count int, p_absent_names text, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare tid uuid; cname text;
begin
  select id into tid from teachers where token = p_token and active;
  if tid is null then raise exception 'invalid link'; end if;
  select name into cname from classes where id = p_class_id and teacher_id = tid;
  if cname is null then raise exception 'class not yours'; end if;
  if p_week < current_date - 15 or p_week > current_date + 1 then raise exception 'week not allowed'; end if;
  insert into reports (class_id, teacher_id, class_name, week_start, sessions, lessons, topics,
                       total_students, absent_count, absent_names, notes, submitted_at)
  values (p_class_id, tid, cname, p_week, p_sessions, coalesce(p_lessons[1:200], '{}'), left(p_topics, 4000),
          p_total, coalesce(p_absent_count, 0), left(p_absent_names, 1000), left(p_notes, 4000), now())
  on conflict (class_id, week_start) do update set
    teacher_id = excluded.teacher_id, class_name = excluded.class_name, sessions = excluded.sessions,
    lessons = excluded.lessons, topics = excluded.topics, total_students = excluded.total_students,
    absent_count = excluded.absent_count, absent_names = excluded.absent_names,
    notes = excluded.notes, submitted_at = now();
end;
$$;

revoke all on function public.teacher_info(text, date) from public;
revoke all on function public.submit_report(text, date, uuid, int, text[], text, int, int, text, text) from public;
grant execute on function public.teacher_info(text, date) to anon, authenticated;
grant execute on function public.submit_report(text, date, uuid, int, text[], text, int, int, text, text) to anon, authenticated;

-- ─────────────────────────────────────────────
-- کتاب‌ها و عنوان درس‌ها (از نسخه‌ی قبلی) — فقط اگر جدول کتاب‌ها خالی باشد
insert into public.books (title, lessons)
select v.title, v.lessons from (values
  ($q$معارف اسلامی ۱$q$, array[$q$تیوری رشد و بلوغ کامل$q$, $q$ارکان رسالت انبیاء$q$, $q$بینش اسلامی، ته‌پایهٔ ثقافت اسلامی$q$, $q$جهان‌بینی اسلامی$q$, $q$مقایسهٔ جهان‌بینی‌ها در ساختار جامعهٔ ایده‌آل$q$, $q$طرح اسلام در ساختن جامعهٔ ایده‌آل$q$, $q$انسان در جهان‌بینی اسلامی (۱)$q$, $q$انسان در جهان‌بینی اسلامی (۲)$q$, $q$انسان در جهان‌بینی اسلامی (۳)$q$, $q$انسان در فلسفهٔ مولانا جلال‌الدین محمد بلخی$q$, $q$بحث عرفان و تصوف اسلامی$q$, $q$رستاخیز اسلام$q$]::text[]),
  ($q$معارف اسلامی ۲$q$, array[$q$پیامبران و سیاست$q$, $q$اقتصاد و نقش شاخص معنویت در رشد اقتصادی جامعه$q$, $q$تکفیر و کشتار، روش نوین استعمار$q$, $q$ضرورت جمع‌آوری زکات و نقش آن در ازدیاد عواید دولت$q$, $q$چیستی جهاد افغانستان$q$, $q$نگاهی کلی بر عوامل اصلی فقر$q$, $q$بیداری اسلامی و رشد فکری فرهنگی جوامع اسلامی$q$, $q$توزیع در نظام اقتصادی اسلام$q$, $q$علل زیربنایی عقب‌مانده‌گی‌های افغانستان$q$, $q$نیاز و اهمیت وحدت اسلامی$q$, $q$تغییرات و تحولات سیاسی-اجتماعی افغانستان طی ۵۰ سال$q$, $q$زن در منظر اسلام و دموکراسی$q$]::text[]),
  ($q$معارف اسلامی ۳$q$, array[$q$سوالات عمومی$q$, $q$سوالات عمومی (ادامه ۱)$q$, $q$سوالات عمومی (ادامه ۲)$q$, $q$برنامه مؤقت$q$, $q$ما و فلسفهٔ مکتب اسلام$q$, $q$اساس ارتقای نیروی ایمان و طریقهٔ مختصر دریافت آن$q$, $q$اصول خودشناسی (خداشناسی)$q$, $q$ما چرا رسایل مدرسهٔ قرآن را می‌خوانیم؟$q$, $q$ما چرا رسایل مدرسهٔ قرآن را می‌خوانیم؟ (ادامه ۱)$q$, $q$ما چرا رسایل مدرسهٔ قرآن را می‌خوانیم؟ (ادامه ۲)$q$, $q$ما چرا رسایل مدرسهٔ قرآن را ... (ادامه ۱)$q$, $q$ما چرا رسایل مدرسهٔ قرآن را ... (ادامه ۲)$q$]::text[]),
  ($q$الفبای اسرار قرآن (جام و میگن ششم)$q$, array[$q$پیشگفتار$q$, $q$دنیا$q$, $q$بادی بدن$q$, $q$باطری ایمان و وسایل چارج آن$q$, $q$انواع سینماها یا تماشگاه‌ها در عالم فنا$q$, $q$بحث اول$q$, $q$مثال‌های موجودیت ذاتی روح انسان و تذکر از حسیات خاصه آن$q$, $q$نفس (تانکی نمو بخش بدن تا زمان معین)$q$, $q$انسان چیست و کیست$q$, $q$از دیدن تا دیدن‌ها$q$, $q$الی ختم رساله مبارک$q$]::text[]),
  ($q$خودشناسی خداشناسی (جام و میگن اول)$q$, array[$q$مقدمه$q$, $q$مدرسه ایمان و مرگ شیطان الی اخیر$q$, $q$کمال معرفت در لابلای حکمت$q$, $q$الی ختم رساله مبارک$q$]::text[]),
  ($q$کمال و جمال صانع جلاله در مصنوعات (جام و میگن دوم)$q$, array[$q$مقدمه$q$, $q$پاره‌ای از تصرفات بشر در نعمت و لذایذ بحر و بر$q$, $q$آثار و رموز پیدایش و لذایذ آن$q$, $q$نظری بر انتشار و طرز پیدایش و نمایش آن به حکم کردگار$q$, $q$پاره‌ای از مقایسه در برخی از موجودات بری$q$, $q$الی ختم رساله مبارک$q$]::text[]),
  ($q$انسان و اسرار قرب (جام و میگن سوم)$q$, array[$q$مقدمه$q$, $q$دید عظمت خدا در اشیاء$q$, $q$روح ما کلید حقایق آن سرا$q$, $q$چه کردیم، ندیدیم، غفلت!$q$, $q$به اسرار دل کار نکردیم، پس چه کردیم غفلت$q$, $q$اگر این‌ها می‌شد چه‌ها که نمی‌شد$q$, $q$الی ختم رساله مبارک$q$]::text[]),
  ($q$انسان و فلسفه امتحان (جام و میگن چهارم)$q$, array[$q$مقدمه$q$, $q$انسان و امتحان$q$, $q$راه ارتباط بنده با خداوند ج$q$, $q$دل و اسرار آن$q$, $q$شیطان و فساد کاری‌هایش در دل$q$, $q$خلوص در کردار و گفتار آرید که ثبت می‌کند$q$, $q$انواع شیطان و کارگردانی‌هایش$q$, $q$ارزش اعمال و اقوال صالح چیست و چطور باطل می‌شود$q$, $q$الی ختم رساله مبارک$q$]::text[]),
  ($q$اسرار خلقت تا بارگاه عظمت (جام و میگن پنجم)$q$, array[$q$مقدمه$q$, $q$مبنای خلقت بر محبت$q$, $q$مشاهده و بررسی پاره‌ای از امور در بارگاه حضور$q$, $q$دلایل که به درک ماورای دید و فهم اسباب آلات به کار روند$q$, $q$خواص فطری جنت در بشر و بشریت$q$, $q$طراز سوم زنا شوهری با دلبری به ما ارثا رسیده است$q$, $q$موقف پیغمبر و راهنمایان توحید در بشر$q$, $q$غایه دعوت و راهنمایی‌های اهل حق$q$, $q$فنای کلیه اشیاء به اعمار متفاوت به غیر از خدای قطعی است$q$, $q$نظر مختصر بر مبداء و معاد بشر$q$, $q$ختم رساله مبارک$q$]::text[]),
  ($q$رازهای موفقیت (جام و میگن هفتم)$q$, array[$q$مقدمه$q$, $q$تنظیم اجتماع$q$, $q$سلوک یاران ما$q$, $q$خلص در عمل$q$, $q$اعتماد به همکاران$q$, $q$پند، اندرز و نصایح الی اخیر$q$]::text[]),
  ($q$جهان به تلسکوپ قرآن$q$, array[$q$آینه مرام$q$, $q$جواب دوم با مثال جالب$q$, $q$منشأ ابتلا در جسم ماست$q$, $q$اساس پیدایش ما و امتحان در دنیا روشن گردید$q$, $q$عشق پاک ورزیدن با خالق افلاک گرویدن باشد$q$, $q$شمه‌ای از اخلاص بندگان حق‌شناس$q$, $q$مثال به تفصیل و تفکیک اعمال مقبول و مردود از آن$q$, $q$صحبت در شبیب و فراز سیاست$q$]::text[]),
  ($q$دروس سیاسی$q$, array[$q$صحبت در شبیب و فراز سیاست$q$, $q$مجلس هفتم$q$, $q$قسمت سوم (اقتصاد یا چپاولگری ممالک پیشرفته)$q$, $q$قسمت چهارم (نظریات مختلف در کشف ضعف)$q$, $q$ختم رساله مبارک$q$]::text[]),
  ($q$شمس المعارف$q$, array[$q$فصل اول$q$, $q$درس توحید ۲$q$, $q$درس توحید ۷$q$, $q$درس توحید ۱۰ انسان چیست$q$, $q$درس توحید ۱۶$q$, $q$درس توحید ۲۱$q$, $q$درس توحید ۲۵$q$, $q$درس توحید ۳۰$q$, $q$درس توحید ۳۳$q$, $q$درس توحید ۳۸ الهامات ملکی$q$, $q$ختم رساله مبارک$q$]::text[]),
  ($q$رساله مبارکه روح$q$, array[$q$فصل اول انسان یا موجود سرگردان در پی هما...$q$, $q$درس توحید ۴$q$, $q$عالم امر چیست؟$q$, $q$درس توحید ۱۴ مظاهر روح و احساسات ذاتی$q$, $q$درس توحید ۱۸ مظاهر روح در خواب$q$, $q$درس توحید ۲۲$q$, $q$بخش سوم سوالات مربوط روح$q$, $q$سوال شانزدهم$q$, $q$ختم رساله مبارک$q$]::text[]),
  ($q$قلب$q$, array[$q$درس توحید ۱ پیشگفتار$q$, $q$درس توحید قلب با کمپیوتر بدن$q$, $q$حجرات غم غشای بیرونی قلب به دو قسمت$q$, $q$نفس مطمئنه$q$, $q$دلایلی که چرا بشر را به این قدرت تاب دیدار خداوند متعال نیست$q$, $q$حجرات شهوت$q$, $q$حجرات اراده$q$, $q$صورت دوم حجرات مخروطی که جانب حجرات پایین محبت رفته است$q$]::text[]),
  ($q$جواهر موجود یازدهم مفقود$q$, array[$q$تکامل عقل تجلیات روح$q$, $q$طبقه ملائک$q$, $q$سوال نهم$q$, $q$سوال شانزدهم$q$, $q$سوال بیست و یکم$q$, $q$معانی خیر و شر را بشناسید$q$, $q$شیطان افاقی$q$, $q$سوال سی و چهارم$q$, $q$ختم رساله مبارک$q$]::text[])
) as v(title, lessons)
where not exists (select 1 from public.books);
