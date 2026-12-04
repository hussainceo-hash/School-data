// ⚙️ تنظیمات اپ — فقط همین فایل را ویرایش کنید
// اگر SUPABASE_URL خالی بماند، اپ در «حالت نمایشی» کار می‌کند (داده‌ها فقط در همین مرورگر ذخیره می‌شوند).
window.CONFIG = {
  SUPABASE_URL: "",        // مثال: "https://abcdxyz.supabase.co"
  SUPABASE_ANON_KEY: "",   // کلید anon public از Supabase → Project Settings → API

  BRANCH_NAME: "شعبه",

  // منطقه‌ی زمانی همه‌ی تاریخ‌ها و ساعت‌ها (میلادی)
  TIME_ZONE: "America/Los_Angeles",

  // متنی که در پنل درباره‌ی زمان ارسال خودکار نشان داده می‌شود (خود زمان در تنظیمات تابع، SEND_DAY و SEND_HOUR است)
  AUTO_SEND_TEXT: "هر پنج‌شنبه ساعت ۹ صبح به وقت پسفیک",

  // موضوع ایمیل. {week} تاریخ هفته، {branch} نام شعبه
  MAIL_SUBJECT: "گزارش هفته‌وار {branch} — {week}",

  // متن پیام واتس‌اپ و ایمیل. {name} نام استاد، {week} تاریخ هفته، {link} لینک شخصی استاد
  MESSAGE: "سلام {name} عزیز،\nلطفاً گزارش این هفته ({week}) را از این لینک ثبت کنید:\n{link}\nبا سپاس — مدیریت {branch}"
};
