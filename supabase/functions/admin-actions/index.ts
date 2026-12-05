// Supabase Edge Function: admin-actions
// Only the owner and the deputy can call it. It sends teachers their personal
// links (by email, through Brevo) and lets the owner add or remove the deputy.
//
// Secrets it needs (Supabase → Edge Functions → Secrets):
//   BREVO_API_KEY   Brevo API key (SMTP & API → API Keys)
//   SENDER_EMAIL    the sender address verified in Brevo
//   SENDER_NAME     the name teachers see as the sender
//   APP_URL         the app address, e.g. https://hussainceo-hash.github.io/School-data/
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = (Deno.env.get("APP_URL") ?? "").trim();
const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY") ?? "";
const SENDER_EMAIL = Deno.env.get("SENDER_EMAIL") ?? "";
const SENDER_NAME = Deno.env.get("SENDER_NAME") ?? "مرکز آموزشی";

const ALLOWED_ORIGIN = (() => {
  try {
    return new URL(APP_URL).origin;
  } catch {
    return "";
  }
})();

const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN || "null",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const fail = (message: string, status = 400) => json({ error: message }, status);

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function esc(s: string) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function newToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function linkFor(token: string) {
  return APP_URL.replace(/#.*$/, "") + "#t=" + token;
}

function renderEmail(round: { title: string; intro: string | null }, teacherName: string, link: string) {
  const subject = `پرسش‌نامه: ${round.title}`;
  const intro = round.intro ? `<p style="margin:0 0 16px;color:#5d6470;line-height:1.9">${esc(round.intro).replace(/\n/g, "<br>")}</p>` : "";
  const html = `<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f4f5f8;padding:24px 12px;font-family:Vazirmatn,Tahoma,'Segoe UI',sans-serif;color:#16181d">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e6eb;border-radius:20px;overflow:hidden;direction:rtl;text-align:right">
  <div style="height:5px;background:linear-gradient(90deg,#3cc8ff,#2f45c4,#8b5cff)"></div>
  <div style="padding:26px 24px">
    <div style="color:#2f45c4;font-weight:800;font-size:13px">پرسش‌نامهٔ استادان</div>
    <h1 style="margin:6px 0 14px;font-size:24px;line-height:1.4;color:#16181d">${esc(round.title)}</h1>
    <p style="margin:0 0 12px;line-height:1.9">سلام ${esc(teacherName)} عزیز،</p>
    ${intro}
    <p style="margin:0 0 20px;line-height:1.9">لطفاً با زدن دکمهٔ زیر به چند سؤال کوتاه پاسخ دهید. نیازی به ثبت‌نام یا رمز نیست و تا پایان این دور می‌توانید پاسخ خود را با همین لینک تغییر دهید.</p>
    <p style="margin:0 0 22px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#2f45c4;background:linear-gradient(135deg,#2f45c4,#5468e8);color:#ffffff;box-shadow:0 8px 20px -8px #2f45c4;font-weight:800;text-decoration:none;border-radius:12px;padding:12px 28px">باز کردن پرسش‌نامه</a></p>
    <p style="margin:0;color:#5d6470;font-size:12px;line-height:1.8">این لینک فقط مخصوص شماست؛ لطفاً آن را برای کسی نفرستید.</p>
  </div>
</div></body></html>`;
  const text = `سلام ${teacherName} عزیز،\n\n${round.intro ? round.intro + "\n\n" : ""}لطفاً از این لینک به پرسش‌نامهٔ «${round.title}» پاسخ دهید:\n${link}\n\nاین لینک فقط مخصوص شماست.`;
  return { subject, html, text };
}

// sender name: w_settings.sender_name (set in the app's database), else the SENDER_NAME secret
let senderCache: { v: string; at: number } | null = null;
async function senderName() {
  if (senderCache && Date.now() - senderCache.at < 60_000) return senderCache.v;
  const { data } = await admin.from("w_settings").select("sender_name").eq("id", 1).maybeSingle();
  const v = (data?.sender_name ?? "").trim() || SENDER_NAME;
  senderCache = { v, at: Date.now() };
  return v;
}

async function sendEmail(to: { email: string; name: string }, mail: { subject: string; html: string; text: string }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: SENDER_EMAIL, name: await senderName() },
      to: [{ email: to.email, name: to.name }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function loadRecipients(roundId: unknown, teacherIds: unknown) {
  if (typeof roundId !== "string" || !UUID.test(roundId)) throw new Error("round_id نامعتبر است");
  if (!Array.isArray(teacherIds) || teacherIds.length === 0 || teacherIds.length > 500) throw new Error("فهرست استادان نامعتبر است");
  if (!teacherIds.every((id) => typeof id === "string" && UUID.test(id))) throw new Error("فهرست استادان نامعتبر است");
  const { data: round, error: e1 } = await admin.from("q_rounds").select("id,title,intro,status").eq("id", roundId).single();
  if (e1 || !round) throw new Error("دور پیدا نشد");
  if (round.status !== "open") throw new Error("اول این دور را «باز» کنید؛ لینک دورهای بسته کار نمی‌کند.");
  const { data: teachers, error: e2 } = await admin.from("q_teachers").select("id,full_name,email,active").in("id", teacherIds as string[]);
  if (e2) throw new Error(e2.message);
  const active = (teachers ?? []).filter((t) => t.active);
  if (active.length === 0) throw new Error("هیچ استاد فعالی انتخاب نشده است");
  return { round, teachers: active };
}


/* ===================== weekly evaluation ===================== */

const DAY_FA = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];

function dayLabel(dateStr: string) {
  const d = new Date(dateStr + "T12:00:00Z");
  // Gregorian date, day before month: «۴ دسمبر»
  const p = Object.fromEntries(new Intl.DateTimeFormat("fa-AF-u-ca-gregory", { timeZone: "UTC", day: "numeric", month: "long" }).formatToParts(d).map((x) => [x.type, x.value]));
  const date = `${p.day} ${p.month}`;
  return `${DAY_FA[d.getUTCDay()]} ${date}`;
}

function weeklyLink(token: string) {
  return APP_URL.replace(/#.*$/, "") + "#w=" + token;
}

function regLinkFor(token: string) {
  return APP_URL.replace(/#.*$/, "") + "#r=" + token;
}

function renderRegister(teacherName: string, link: string) {
  const subject = "ثبت صنف‌های شما";
  const lead = "لطفاً صنف‌هایی را که درس می‌دهید ثبت کنید: نام صنف، روزهای صنف، حضوری یا آنلاین، و نام شاگردان. اگر چند صنف دارید، هر کدام را جدا ثبت کنید. بعد از تأیید مدیر، روزهای صنف لینک ارزیابی هفته‌وار برایتان می‌آید.";
  const html = `<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f4f5f8;padding:24px 12px;font-family:Vazirmatn,Tahoma,'Segoe UI',sans-serif;color:#16181d">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e6eb;border-radius:20px;overflow:hidden;direction:rtl;text-align:right">
  <div style="height:5px;background:linear-gradient(90deg,#3cc8ff,#2f45c4,#8b5cff)"></div>
  <div style="padding:26px 24px">
    <div style="color:#2f45c4;font-weight:800;font-size:13px">ثبت صنف</div>
    <h1 style="margin:6px 0 14px;font-size:24px;line-height:1.4;color:#16181d">صنف‌های خود را ثبت کنید</h1>
    <p style="margin:0 0 12px;line-height:1.9">سلام ${esc(teacherName)} عزیز،</p>
    <p style="margin:0 0 20px;line-height:1.9">${lead}</p>
    <p style="margin:0 0 22px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#2f45c4;background:linear-gradient(135deg,#2f45c4,#5468e8);color:#ffffff;box-shadow:0 8px 20px -8px #2f45c4;font-weight:800;text-decoration:none;border-radius:12px;padding:12px 28px">ثبت صنف</a></p>
    <p style="margin:0;color:#5d6470;font-size:12px;line-height:1.8">این لینک ۳۰ روز کار می‌کند و فقط مخصوص شماست؛ لطفاً آن را برای کسی نفرستید.</p>
  </div>
</div></body></html>`;
  const text = `سلام ${teacherName} عزیز،\n\n${lead}\n\n${link}\n\nاین لینک فقط مخصوص شماست.`;
  return { subject, html, text };
}

async function loadTeachers(teacherIds: unknown) {
  if (!Array.isArray(teacherIds) || teacherIds.length === 0 || teacherIds.length > 500) throw new Error("فهرست استادان نامعتبر است");
  if (!teacherIds.every((id) => typeof id === "string" && UUID.test(id))) throw new Error("فهرست استادان نامعتبر است");
  const { data, error } = await admin.from("q_teachers").select("id,full_name,email,active").in("id", teacherIds as string[]);
  if (error) throw new Error(error.message);
  const active = (data ?? []).filter((t) => t.active);
  if (active.length === 0) throw new Error("هیچ استاد فعالی انتخاب نشده است");
  return active;
}

type SessionRow = {
  id: string;
  session_date: string;
  deadline: string;
  submitted_at: string | null;
  w_classes: {
    id: string;
    name: string;
    active: boolean;
    teacher_id: string | null;
    q_teachers: { id: string; full_name: string; email: string; active: boolean } | null;
  } | null;
};

// (the «new class?» question is at the end of the form itself, not in the email)
function renderWeekly(className: string, teacherName: string, dateStr: string, link: string, reminder: boolean, _regLink = "") {
  const when = dayLabel(dateStr);
  const subject = reminder ? `یادآوری: ارزیابی ${className} — ${when}` : `ارزیابی هفته‌وار: ${className} — ${when}`;
  const lead = reminder
    ? "ارزیابی این جلسه هنوز ثبت نشده و مهلت آن گذشته است. لطفاً هرچه زودتر با دکمهٔ زیر ثبتش کنید. (لینک قبلی دیگر کار نمی‌کند؛ از همین لینک تازه استفاده کنید.)"
    : "لطفاً ارزیابی این جلسه را ثبت کنید: حاضری شاگردان، درسی که خواندید و چند سؤال کوتاه دربارهٔ صنف. گزارش سطح شاگردان اختیاری است. فقط با چند لمس روی گوشی انجام می‌شود.";
  const html = `<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f4f5f8;padding:24px 12px;font-family:Vazirmatn,Tahoma,'Segoe UI',sans-serif;color:#16181d">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e6eb;border-radius:20px;overflow:hidden;direction:rtl;text-align:right">
  <div style="height:5px;background:linear-gradient(90deg,#3cc8ff,#2f45c4,#8b5cff)"></div>
  <div style="padding:26px 24px">
    <div style="color:${reminder ? "#c23b2b" : "#2f45c4"};font-weight:800;font-size:13px">${reminder ? "یادآوری" : "ارزیابی هفته‌وار"}</div>
    <h1 style="margin:6px 0 4px;font-size:24px;line-height:1.4;color:#16181d">${esc(className)}</h1>
    <div style="margin:0 0 16px;color:#5d6470">${esc(when)}</div>
    <p style="margin:0 0 12px;line-height:1.9">سلام ${esc(teacherName)} عزیز،</p>
    <p style="margin:0 0 20px;line-height:1.9">${lead}</p>
    <p style="margin:0 0 22px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#2f45c4;background:linear-gradient(135deg,#2f45c4,#5468e8);color:#ffffff;box-shadow:0 8px 20px -8px #2f45c4;font-weight:800;text-decoration:none;border-radius:12px;padding:12px 28px">ثبت ارزیابی</a></p>
    <p style="margin:0;color:#5d6470;font-size:12px;line-height:1.8">این لینک فقط برای همین صنف و همین جلسه است و فقط مخصوص شماست؛ لطفاً آن را برای کسی نفرستید.</p>
  </div>
</div></body></html>`;
  const text = `سلام ${teacherName} عزیز،\n\n${lead}\n\n${className} — ${when}\n${link}\n\nاین لینک فقط مخصوص شماست.`;
  return { subject, html, text };
}

async function loadSessions(ids: unknown): Promise<SessionRow[]> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === "string" && UUID.test(x))) {
    throw new Error("فهرست جلسه‌ها نامعتبر است");
  }
  const { data, error } = await admin
    .from("w_sessions")
    .select("id,session_date,deadline,submitted_at,w_classes(id,name,active,teacher_id,q_teachers!w_classes_teacher_id_fkey(id,full_name,email,active))")
    .in("id", ids as string[]);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as SessionRow[];
}

async function sendSessions(rows: SessionRow[], kind: "invite" | "reminder") {
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const w of rows) {
    const c = w.w_classes;
    const t = c?.q_teachers;
    if (!c?.active || !t?.active) {
      results.push({ id: w.id, ok: false, error: "صنف یا استاد فعال نیست / استاد ندارد" });
      continue;
    }
    const token = newToken();
    const { error } = await admin
      .from("w_sessions")
      .update({ token_hash: await sha256hex(token), revoked_at: null, teacher_id: t.id, email_error: null })
      .eq("id", w.id);
    if (error) {
      results.push({ id: w.id, ok: false, error: error.message });
      continue;
    }
    const stamp = kind === "invite" ? { sent_at: new Date().toISOString() } : { reminded_at: new Date().toISOString() };
    try {
      await sendEmail(
        { email: t.email, name: t.full_name },
        renderWeekly(c.name, t.full_name, w.session_date, weeklyLink(token), kind === "reminder", kind === "reminder" ? "" : regLinkFor(token)),
      );
      await admin.from("w_sessions").update(stamp).eq("id", w.id);
      results.push({ id: w.id, ok: true });
    } catch (err) {
      const msg = String((err as Error).message ?? err).slice(0, 300);
      // a reminder is tried once only
      await admin.from("w_sessions").update(kind === "reminder" ? { ...stamp, email_error: msg } : { email_error: msg }).eq("id", w.id);
      results.push({ id: w.id, ok: false, error: msg });
    }
  }
  return results;
}

/* ===================== weekly report: one link per teacher per week ===================== */

function reportLink(token: string) {
  return APP_URL.replace(/#.*$/, "") + "#k=" + token;
}

function weekRange(ws: string) {
  const fmt = new Intl.DateTimeFormat("fa-AF-u-ca-gregory", { timeZone: "UTC", day: "numeric", month: "long" });
  const p = (d: Date) => Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  const a = p(new Date(ws + "T12:00:00Z"));
  const b = p(new Date(new Date(ws + "T12:00:00Z").getTime() + 6 * 864e5));
  return `${a.day} ${a.month} تا ${b.day} ${b.month}`;
}

function renderReport(teacherName: string, ws: string, classNames: string[], link: string, reminder: boolean) {
  const range = weekRange(ws);
  const subject = reminder ? `یادآوری: گزارش هفته‌وار — ${range}` : `گزارش هفته‌وار — ${range}`;
  const lead = reminder
    ? "گزارش این هفته هنوز ثبت نشده و مهلت آن گذشته است. لطفاً هرچه زودتر با دکمهٔ زیر ثبتش کنید. (لینک قبلی دیگر کار نمی‌کند؛ از همین لینک تازه استفاده کنید.)"
    : "لطفاً گزارش این هفته را ثبت کنید: اول صنف‌هایی را که این هفته درس دادید (و درس منزل) انتخاب کنید، بعد برای هر صنف فقط غایب‌ها و کتاب و عنوان درس. چند دقیقه بیشتر وقت نمی‌گیرد.";
  const list = classNames.length
    ? `<div style="margin:0 0 20px;padding:12px 16px;background:#f4f5f8;border-radius:14px"><div style="color:#5d6470;font-size:12px;margin-bottom:6px">صنف‌های شما</div>${classNames.map((n) => `<div style="font-weight:700;line-height:1.9">${esc(n)}</div>`).join("")}</div>`
    : "";
  const html = `<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f4f5f8;padding:24px 12px;font-family:Vazirmatn,Tahoma,'Segoe UI',sans-serif;color:#16181d">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e6eb;border-radius:20px;overflow:hidden;direction:rtl;text-align:right">
  <div style="height:5px;background:linear-gradient(90deg,#3cc8ff,#2f45c4,#8b5cff)"></div>
  <div style="padding:26px 24px">
    <div style="color:${reminder ? "#c23b2b" : "#2f45c4"};font-weight:800;font-size:13px">${reminder ? "یادآوری" : "گزارش هفته‌وار"}</div>
    <h1 style="margin:6px 0 4px;font-size:24px;line-height:1.4;color:#16181d">گزارش این هفته</h1>
    <div style="margin:0 0 16px;color:#5d6470">${esc(range)}</div>
    <p style="margin:0 0 12px;line-height:1.9">سلام ${esc(teacherName)} عزیز،</p>
    <p style="margin:0 0 16px;line-height:1.9">${lead}</p>
    ${list}
    <p style="margin:0 0 22px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#2f45c4;background:linear-gradient(135deg,#2f45c4,#5468e8);color:#ffffff;box-shadow:0 8px 20px -8px #2f45c4;font-weight:800;text-decoration:none;border-radius:12px;padding:12px 28px">ثبت گزارش هفته</a></p>
    <p style="margin:0;color:#5d6470;font-size:12px;line-height:1.8">این لینک فقط برای گزارش همین هفته و فقط مخصوص شماست؛ لطفاً آن را برای کسی نفرستید.</p>
  </div>
</div></body></html>`;
  const text = `سلام ${teacherName} عزیز،\n\n${lead}\n\n${range}\n${link}\n\nاین لینک فقط مخصوص شماست.`;
  return { subject, html, text };
}

type ReportRow = {
  id: string;
  teacher_id: string;
  week_start: string;
  submitted_at: string | null;
  q_teachers: { id: string; full_name: string; email: string; active: boolean } | null;
};

async function classNamesOf(teacherId: string) {
  const { data } = await admin.from("w_classes").select("name").eq("teacher_id", teacherId).eq("active", true).eq("pending", false).order("name");
  return (data ?? []).map((c) => c.name as string);
}

async function loadReports(ids: string[]): Promise<ReportRow[]> {
  const { data, error } = await admin
    .from("w_reports")
    .select("id,teacher_id,week_start,submitted_at,q_teachers(id,full_name,email,active)")
    .in("id", ids);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ReportRow[];
}

// the admin picks teachers and a week; the report rows are made if missing
async function ensureReports(teacherIds: unknown, week: unknown): Promise<ReportRow[]> {
  if (!Array.isArray(teacherIds) || teacherIds.length === 0 || teacherIds.length > 500 || !teacherIds.every((x) => typeof x === "string" && UUID.test(x))) {
    throw new Error("فهرست استادان نامعتبر است");
  }
  if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error("هفته نامعتبر است");
  const ids: string[] = [];
  for (const t of teacherIds as string[]) {
    const { data, error } = await admin.rpc("w_report_ensure", { p_teacher: t, p_week: week });
    if (error) throw new Error(error.message);
    if (data?.id) ids.push(data.id);
  }
  return ids.length ? await loadReports(ids) : [];
}

async function sendReports(rows: ReportRow[], kind: "invite" | "reminder") {
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const r of rows) {
    const t = r.q_teachers;
    if (!t?.active) {
      results.push({ id: r.teacher_id, ok: false, error: "استاد فعال نیست" });
      continue;
    }
    const token = newToken();
    const { error } = await admin.from("w_reports").update({ token_hash: await sha256hex(token), revoked_at: null, email_error: null }).eq("id", r.id);
    if (error) {
      results.push({ id: t.id, ok: false, error: error.message });
      continue;
    }
    const stamp = kind === "invite" ? { sent_at: new Date().toISOString() } : { reminded_at: new Date().toISOString() };
    try {
      await sendEmail({ email: t.email, name: t.full_name }, renderReport(t.full_name, r.week_start, await classNamesOf(t.id), reportLink(token), kind === "reminder"));
      await admin.from("w_reports").update(stamp).eq("id", r.id);
      results.push({ id: t.id, ok: true });
    } catch (err) {
      const msg = String((err as Error).message ?? err).slice(0, 300);
      await admin.from("w_reports").update(kind === "reminder" ? { ...stamp, email_error: msg } : { email_error: msg }).eq("id", r.id);
      results.push({ id: t.id, ok: false, error: msg });
    }
  }
  return results;
}

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function cronTick() {
  if (!BREVO_API_KEY || !SENDER_EMAIL) return { skipped: "email not configured" };
  const { data: plan, error } = await admin.rpc("w_cron_plan");
  if (error) throw new Error(error.message);
  const sendIds = (plan?.send ?? []) as string[];
  const remindIds = (plan?.remind ?? []) as string[];
  const repSend = (plan?.reports_send ?? []) as string[];
  const repRemind = (plan?.reports_remind ?? []) as string[];
  const sent = sendIds.length ? await sendSessions(await loadSessions(sendIds), "invite") : [];
  const reminded = remindIds.length ? await sendSessions(await loadSessions(remindIds), "reminder") : [];
  const rSent = repSend.length ? await sendReports(await loadReports(repSend), "invite") : [];
  const rReminded = repRemind.length ? await sendReports(await loadReports(repRemind), "reminder") : [];
  const all = [...sent, ...reminded, ...rSent, ...rReminded];
  return { auto: plan?.auto ?? false, sent: sent.length + rSent.length, reminded: reminded.length + rReminded.length, failed: all.filter((r) => !r.ok).length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return fail("method not allowed", 405);
  if (!APP_URL || !ALLOWED_ORIGIN) return fail("APP_URL در Secrets تنظیم نشده است", 500);

  // Hourly job from the database (pg_cron). It proves itself with a secret that
  // only the database holds; it never carries a user sign-in.
  const cronHeader = req.headers.get("x-cron-secret");
  if (cronHeader !== null) {
    const { data: priv } = await admin.from("w_private").select("cron_secret").eq("id", 1).maybeSingle();
    if (!sameSecret(cronHeader, priv?.cron_secret ?? "")) return fail("دسترسی ندارید", 403);
    try {
      return json(await cronTick());
    } catch (err) {
      return fail(String((err as Error).message ?? err), 500);
    }
  }

  // Who is calling? Check the signed-in user and their role in the database.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData } = jwt ? await admin.auth.getUser(jwt) : { data: null };
  const user = userData?.user;
  if (!user) return fail("ابتدا وارد شوید", 401);
  const { data: me } = await admin.from("profiles").select("role,status").eq("id", user.id).maybeSingle();
  const isOwner = me?.role === "owner";
  const isAdmin = isOwner || (me?.role === "deputy" && me?.status === "approved");
  if (!isAdmin) return fail("دسترسی ندارید", 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("درخواست نامعتبر");
  }

  try {
    switch (body.action) {
      // ---------- preview: nothing is sent ----------
      case "preview_invites": {
        const { round, teachers } = await loadRecipients(body.round_id, body.teacher_ids);
        const sample = renderEmail(round, teachers[0].full_name, linkFor("•••• لینک شخصی هر استاد ••••"));
        return json({
          recipients: teachers.map((t) => ({ id: t.id, full_name: t.full_name, email: t.email })),
          subject: sample.subject,
          html: sample.html,
          sender: { email: SENDER_EMAIL, name: await senderName() },
          ready: Boolean(BREVO_API_KEY && SENDER_EMAIL),
        });
      }

      // ---------- send: new link per teacher (old link stops working) ----------
      case "send_invites": {
        if (!BREVO_API_KEY || !SENDER_EMAIL) return fail("BREVO_API_KEY و SENDER_EMAIL در Secrets تنظیم نشده‌اند", 500);
        const { round, teachers } = await loadRecipients(body.round_id, body.teacher_ids);
        const results: { id: string; ok: boolean; error?: string }[] = [];
        for (const t of teachers) {
          const token = newToken();
          const hash = await sha256hex(token);
          const { data: inv, error } = await admin
            .from("q_invitations")
            .upsert(
              { round_id: round.id, teacher_id: t.id, token_hash: hash, revoked_at: null, email_error: null },
              { onConflict: "round_id,teacher_id" },
            )
            .select("id")
            .single();
          if (error || !inv) {
            results.push({ id: t.id, ok: false, error: error?.message ?? "خطای دیتابیس" });
            continue;
          }
          try {
            await sendEmail({ email: t.email, name: t.full_name }, renderEmail(round, t.full_name, linkFor(token)));
            await admin.from("q_invitations").update({ sent_at: new Date().toISOString(), email_error: null }).eq("id", inv.id);
            results.push({ id: t.id, ok: true });
          } catch (err) {
            const msg = String((err as Error).message ?? err).slice(0, 300);
            await admin.from("q_invitations").update({ email_error: msg }).eq("id", inv.id);
            results.push({ id: t.id, ok: false, error: msg });
          }
        }
        return json({ results });
      }

      // ---------- weekly evaluation ----------
      case "preview_sessions": {
        const ids = Array.isArray(body.session_ids) ? body.session_ids : [];
        let rows: SessionRow[] = [];
        if (ids.length) rows = await loadSessions(ids);
        const usable = rows.filter((w) => w.w_classes?.active && w.w_classes?.q_teachers?.active);
        let sample;
        if (usable.length) {
          const w = usable[0];
          sample = renderWeekly(w.w_classes!.name, w.w_classes!.q_teachers!.full_name, w.session_date, weeklyLink("•••• لینک شخصی ••••"), body.kind === "reminder", body.kind === "reminder" ? "" : regLinkFor("•••• لینک شخصی ••••"));
        } else {
          // sample for approving automatic sending
          const { data: c } = await admin.from("w_classes").select("name,q_teachers!w_classes_teacher_id_fkey(full_name)").eq("active", true).not("teacher_id", "is", null).limit(1).maybeSingle();
          const today = new Date().toISOString().slice(0, 10);
          // deno-lint-ignore no-explicit-any
          sample = renderWeekly(c?.name ?? "نام صنف", (c as any)?.q_teachers?.full_name ?? "نام استاد", today, weeklyLink("•••• لینک شخصی ••••"), body.kind === "reminder", body.kind === "reminder" ? "" : regLinkFor("•••• لینک شخصی ••••"));
        }
        return json({
          recipients: usable.map((w) => ({
            id: w.id,
            full_name: w.w_classes!.q_teachers!.full_name,
            email: w.w_classes!.q_teachers!.email,
            detail: `${w.w_classes!.name} · ${dayLabel(w.session_date)}`,
          })),
          skipped: rows.length - usable.length,
          subject: sample.subject,
          html: sample.html,
          sender: { email: SENDER_EMAIL, name: await senderName() },
          ready: Boolean(BREVO_API_KEY && SENDER_EMAIL),
        });
      }

      case "send_sessions": {
        if (!BREVO_API_KEY || !SENDER_EMAIL) return fail("BREVO_API_KEY و SENDER_EMAIL در Secrets تنظیم نشده‌اند", 500);
        const rows = await loadSessions(body.session_ids);
        return json({ results: await sendSessions(rows, body.kind === "reminder" ? "reminder" : "invite") });
      }

      // ---------- weekly report per teacher ----------
      case "preview_reports": {
        const rows = (await ensureReports(body.teacher_ids, body.week_start)).filter((r) => r.q_teachers?.active);
        if (!rows.length) return fail("هیچ استاد فعالی انتخاب نشده است");
        const t = rows[0].q_teachers!;
        const sample = renderReport(t.full_name, rows[0].week_start, await classNamesOf(t.id), reportLink("•••• لینک شخصی ••••"), body.kind === "reminder");
        return json({
          recipients: rows.map((r) => ({ id: r.q_teachers!.id, full_name: r.q_teachers!.full_name, email: r.q_teachers!.email })),
          subject: sample.subject,
          html: sample.html,
          sender: { email: SENDER_EMAIL, name: await senderName() },
          ready: Boolean(BREVO_API_KEY && SENDER_EMAIL),
        });
      }

      case "preview_report_sample": {
        // sample for approving automatic sending
        const { data: c } = await admin.from("w_classes").select("teacher_id").eq("active", true).eq("pending", false).not("teacher_id", "is", null).limit(1).maybeSingle();
        const { data: t } = c ? await admin.from("q_teachers").select("id,full_name").eq("id", c.teacher_id).maybeSingle() : { data: null };
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
        const d = new Date(today + "T12:00:00Z");
        const ws = new Date(d.getTime() - d.getUTCDay() * 864e5).toISOString().slice(0, 10);
        const sample = renderReport(t?.full_name ?? "نام استاد", ws, t ? await classNamesOf(t.id) : ["نام صنف"], reportLink("•••• لینک شخصی ••••"), false);
        return json({ recipients: [], subject: sample.subject, html: sample.html, sender: { email: SENDER_EMAIL, name: await senderName() }, ready: Boolean(BREVO_API_KEY && SENDER_EMAIL) });
      }

      case "send_reports": {
        if (!BREVO_API_KEY || !SENDER_EMAIL) return fail("BREVO_API_KEY و SENDER_EMAIL در Secrets تنظیم نشده‌اند", 500);
        const rows = await ensureReports(body.teacher_ids, body.week_start);
        return json({ results: await sendReports(rows, body.kind === "reminder" ? "reminder" : "invite") });
      }

      // ---------- owner only: deputy ----------
      case "add_deputy": {
        if (!isOwner) return fail("فقط مدیر اصلی می‌تواند معاون تعیین کند", 403);
        const email = String(body.email ?? "").trim().toLowerCase();
        const fullName = String(body.full_name ?? "").trim().slice(0, 120) || email;
        if (!EMAIL.test(email) || email.length > 254) return fail("ایمیل نامعتبر است");
        const { data: existing } = await admin.from("profiles").select("id").eq("role", "deputy");
        if ((existing ?? []).length > 0) return fail("یک معاون از قبل وجود دارد؛ اول او را حذف کنید");

        let userId: string | null = null;
        const { data: prof } = await admin.from("profiles").select("id,role").ilike("email", email.replace(/[\\%_]/g, (c) => "\\" + c)).maybeSingle();
        if (prof?.role === "owner") return fail("این ایمیل مدیر اصلی است");
        if (prof) {
          userId = prof.id;
          await admin.auth.admin.updateUserById(prof.id, { ban_duration: "none" });
        } else {
          const { data: inv, error } = await admin.auth.admin.inviteUserByEmail(email, {
            redirectTo: APP_URL.replace(/#.*$/, "") + "#admin",
          });
          if (error || !inv?.user) return fail("دعوت‌نامه فرستاده نشد: " + (error?.message ?? ""), 500);
          userId = inv.user.id;
        }
        const { error: upErr } = await admin
          .from("profiles")
          .upsert({ id: userId, email, full_name: fullName, role: "deputy", status: "approved" }, { onConflict: "id" });
        if (upErr) return fail(upErr.message, 500);
        return json({ ok: true, invited: !prof });
      }

      case "remove_deputy": {
        if (!isOwner) return fail("فقط مدیر اصلی می‌تواند معاون را حذف کند", 403);
        const id = String(body.user_id ?? "");
        if (!UUID.test(id)) return fail("شناسه نامعتبر");
        const { data: prof } = await admin.from("profiles").select("role").eq("id", id).maybeSingle();
        if (prof?.role !== "deputy") return fail("این کاربر معاون نیست");
        const { error } = await admin.from("profiles").update({ role: "teacher", status: "pending" }).eq("id", id);
        if (error) return fail(error.message, 500);
        // block sign-in too
        await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });
        return json({ ok: true });
      }

      // ---------- class registration links ----------
      case "preview_reg": {
        const teachers = await loadTeachers(body.teacher_ids);
        const sample = renderRegister(teachers[0].full_name, regLinkFor("•••• لینک شخصی هر استاد ••••"));
        return json({
          recipients: teachers.map((t) => ({ id: t.id, full_name: t.full_name, email: t.email })),
          subject: sample.subject,
          html: sample.html,
          sender: { email: SENDER_EMAIL, name: await senderName() },
          ready: Boolean(BREVO_API_KEY && SENDER_EMAIL),
        });
      }

      case "send_reg": {
        if (!BREVO_API_KEY || !SENDER_EMAIL) return fail("BREVO_API_KEY و SENDER_EMAIL در Secrets تنظیم نشده‌اند", 500);
        const teachers = await loadTeachers(body.teacher_ids);
        const results: { id: string; ok: boolean; error?: string }[] = [];
        for (const t of teachers) {
          const token = newToken();
          // older registration links of this teacher stop working
          await admin.from("w_reg_links").update({ revoked_at: new Date().toISOString() }).eq("teacher_id", t.id).is("revoked_at", null);
          const { data: link, error } = await admin
            .from("w_reg_links")
            .insert({ teacher_id: t.id, token_hash: await sha256hex(token) })
            .select("id")
            .single();
          if (error || !link) {
            results.push({ id: t.id, ok: false, error: error?.message ?? "خطای دیتابیس" });
            continue;
          }
          try {
            await sendEmail({ email: t.email, name: t.full_name }, renderRegister(t.full_name, regLinkFor(token)));
            await admin.from("w_reg_links").update({ sent_at: new Date().toISOString() }).eq("id", link.id);
            results.push({ id: t.id, ok: true });
          } catch (err) {
            const msg = String((err as Error).message ?? err).slice(0, 300);
            await admin.from("w_reg_links").update({ email_error: msg }).eq("id", link.id);
            results.push({ id: t.id, ok: false, error: msg });
          }
        }
        return json({ results });
      }

      default:
        return fail("عملیات نامعتبر");
    }
  } catch (err) {
    return fail(String((err as Error).message ?? err));
  }
});
