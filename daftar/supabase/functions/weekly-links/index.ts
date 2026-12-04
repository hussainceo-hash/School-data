// دفتر شعبه — ارسال خودکار هفته‌وار لینک گزارش به اساتید، با Brevo (ایمیل و واتس‌اپ)
// اجرا: هر ساعتِ پنج‌شنبه با Supabase Cron صدا زده می‌شود و فقط در ساعت تعیین‌شده (به وقت پسفیک) می‌فرستد.
// دکمه‌ی «ارسال خودکار الان» در پنل مدیریت هم همین را صدا می‌زند.
import { createClient } from "jsr:@supabase/supabase-js@2";

// ---------- تنظیمات (Edge Functions → Secrets) ----------
const env = (k: string, d = "") => (Deno.env.get(k) ?? d).trim();

export type Teacher = { id: string; name: string; phone: string | null; email: string | null; token: string; active: boolean; last_sent_at: string | null };
export type Cfg = {
  tz: string; sendDay: number; sendHour: number; appUrl: string; branch: string;
  subject: string; message: string;
  senderEmail: string; senderName: string;
  waSender: string; waTemplateId: number | null;
};
export function readCfg(get: (k: string, d?: string) => string): Cfg {
  return {
    tz: get("TIME_ZONE", "America/Los_Angeles"),
    sendDay: Number(get("SEND_DAY", "4")),          // ۰=یکشنبه … ۴=پنج‌شنبه … ۶=شنبه
    sendHour: Number(get("SEND_HOUR", "9")),        // ساعت ۰ تا ۲۳ به وقت TIME_ZONE
    appUrl: get("APP_URL").replace(/\/+$/, ""),     // آدرس سایت در Netlify، مثل https://daftar.netlify.app
    branch: get("BRANCH_NAME", "شعبه"),
    subject: get("MAIL_SUBJECT", "گزارش هفته‌وار {branch} — {week}"),
    message: get("MESSAGE", "سلام {name} عزیز،\nلطفاً گزارش این هفته ({week}) را از این لینک ثبت کنید:\n{link}\nبا سپاس — مدیریت {branch}"),
    senderEmail: get("SENDER_EMAIL"),
    senderName: get("SENDER_NAME", "مدیریت شعبه"),
    waSender: get("WA_SENDER_NUMBER").replace(/\D/g, ""),
    waTemplateId: get("WA_TEMPLATE_ID") ? Number(get("WA_TEMPLATE_ID")) : null,
  };
}

// ---------- تاریخ (میلادی، به وقت پسفیک) ----------
const MONTHS = ["جنوری", "فبروری", "مارچ", "اپریل", "می", "جون", "جولای", "اگست", "سپتمبر", "اکتوبر", "نومبر", "دسمبر"];
const fa = (n: number) => String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
export function local(tz: string, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" })
    .formatToParts(d).map(x => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour % 24, dow };
}
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
// شنبه‌ی هفته‌ی جاری (هفته از شنبه شروع می‌شود)، مثل خود اپ
export function weekStart(tz: string, d = new Date()) {
  const l = local(tz, d);
  return ymd(Date.UTC(l.y, l.m - 1, l.d) - ((l.dow + 1) % 7) * 864e5);
}
const fmt = (s: string, year = false) => { const [y, m, d] = s.split("-").map(Number); return `${fa(d)} ${MONTHS[m - 1]}${year ? " " + fa(y) : ""}`; };
export const weekLabel = (s: string) => fmt(s) + " تا " + fmt(ymd(Date.parse(s + "T00:00:00Z") + 5 * 864e5), true);

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

// ---------- چه کسی پیام بگیرد ----------
// استادِ فعال که صنف دارد و برای همه‌ی صنف‌هایش این هفته گزارش نداده؛
// و (به‌جز ارسال دستی با force) این هفته هنوز لینک برایش نرفته.
export function pickPending(teachers: Teacher[], classes: { id: string; teacher_id: string | null }[], reports: { class_id: string }[], week: string, tz: string, force: boolean) {
  const reported = new Set(reports.map(r => r.class_id));
  return teachers.filter(t => {
    if (!t.active) return false;
    const mine = classes.filter(c => c.teacher_id === t.id);
    if (!mine.length || mine.every(c => reported.has(c.id))) return false;
    if (!force && t.last_sent_at && weekStart(tz, new Date(t.last_sent_at)) === week) return false;
    return true;
  });
}

// ---------- ساختن پیام‌ها ----------
export function buildMessages(t: Teacher, cfg: Cfg, week: string) {
  const link = `${cfg.appUrl}/r.html?t=${encodeURIComponent(t.token)}`;
  const v = { name: t.name, week: weekLabel(week), link, branch: cfg.branch };
  const text = fill(cfg.message, v);
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.8;color:#16181d">
<p>${esc(fill(cfg.message.split("{link}")[0], v)).replace(/\n/g, "<br>")}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#2f45c4;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:bold">ثبت گزارش این هفته</a></p>
<p style="color:#5d6470;font-size:13px">اگر دکمه کار نکرد، این لینک را باز کنید:<br><a href="${esc(link)}">${esc(link)}</a></p>
<p>${esc(fill(cfg.message.split("{link}")[1] ?? "", v)).replace(/\n/g, "<br>")}</p></div>`;
  return { subject: fill(cfg.subject, v), text, html, link, name: t.name };
}

// ---------- Brevo ----------
type Sender = (path: string, body: unknown) => Promise<{ ok: boolean; status: number; text: string }>;
export function brevo(apiKey: string): Sender {
  return async (path, body) => {
    const r = await fetch("https://api.brevo.com/v3" + path, {
      method: "POST", headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body),
    });
    return { ok: r.ok, status: r.status, text: (await r.text()).slice(0, 300) };
  };
}

export async function sendAll(pending: Teacher[], cfg: Cfg, week: string, send: Sender) {
  const out = { email: 0, whatsapp: 0, errors: [] as string[], sentIds: [] as string[] };
  for (const t of pending) {
    const m = buildMessages(t, cfg, week);
    let any = false;
    if (t.email && t.email.includes("@") && cfg.senderEmail) {
      const r = await send("/smtp/email", {
        sender: { email: cfg.senderEmail, name: cfg.senderName },
        to: [{ email: t.email.trim(), name: t.name }],
        subject: m.subject, htmlContent: m.html, textContent: m.text,
      });
      if (r.ok) { out.email++; any = true; } else out.errors.push(`ایمیل ${t.name}: ${r.status} ${r.text}`);
    }
    const phone = (t.phone || "").replace(/\D/g, "");
    if (phone && cfg.waSender && cfg.waTemplateId) {
      // قالب واتس‌اپ در Brevo باید دو متغیر داشته باشد: NAME و LINK
      const r = await send("/whatsapp/sendMessage", {
        senderNumber: cfg.waSender, contactNumbers: [Number(phone)], templateId: cfg.waTemplateId,
        params: { NAME: t.name, LINK: m.link },
      });
      if (r.ok) { out.whatsapp++; any = true; } else out.errors.push(`واتس‌اپ ${t.name}: ${r.status} ${r.text}`);
    }
    if (any) out.sentIds.push(t.id);
  }
  return out;
}

// ---------- ورودی ----------
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" } });

if (import.meta.main) Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json({});
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const body = await req.json().catch(() => ({}));
  const isCron = !!env("CRON_SECRET") && req.headers.get("x-cron-secret") === env("CRON_SECRET");
  if (!isCron) {
    // فقط مدیرانِ واردشده می‌توانند دستی بفرستند
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = await db.auth.getUser(jwt);
    if (!data?.user) return json({ error: "اجازه ندارید" }, 401);
  }
  const cfg = readCfg(env);
  if (!env("BREVO_API_KEY")) return json({ error: "BREVO_API_KEY تنظیم نشده" }, 500);
  if (!cfg.appUrl) return json({ error: "APP_URL تنظیم نشده" }, 500);

  const now = local(cfg.tz);
  if (isCron && body.mode !== "test" && (now.dow !== cfg.sendDay || now.hour !== cfg.sendHour)) {
    return json({ skipped: "not the scheduled hour", now });
  }
  const week = weekStart(cfg.tz);
  const [t, c, r] = await Promise.all([
    db.from("teachers").select("*"), db.from("classes").select("id,teacher_id"), db.from("reports").select("class_id").eq("week_start", week),
  ]);
  if (t.error || c.error || r.error) return json({ error: (t.error || c.error || r.error)!.message }, 500);
  const pending = pickPending(t.data as Teacher[], c.data!, r.data!, week, cfg.tz, body.force === true);
  const res = await sendAll(pending, cfg, week, brevo(env("BREVO_API_KEY")));
  if (res.sentIds.length) await db.from("teachers").update({ last_sent_at: new Date().toISOString() }).in("id", res.sentIds);
  return json({ week, pending: pending.length, email: res.email, whatsapp: res.whatsapp, errors: res.errors });
});
