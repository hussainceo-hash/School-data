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
  const intro = round.intro ? `<p style="margin:0 0 16px;color:#7a5d41;line-height:1.9">${esc(round.intro).replace(/\n/g, "<br>")}</p>` : "";
  const html = `<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f6ecdd;padding:24px 12px;font-family:Vazirmatn,Tahoma,'Segoe UI',sans-serif;color:#2a190c">
<div style="max-width:520px;margin:0 auto;background:#fffaf2;border:1px solid #e5cfae;border-radius:20px;overflow:hidden;direction:rtl;text-align:right">
  <div style="height:5px;background:linear-gradient(90deg,#a8690f,#c45612)"></div>
  <div style="padding:26px 24px">
    <div style="color:#a8690f;font-weight:800;font-size:13px">پرسش‌نامهٔ استادان</div>
    <h1 style="margin:6px 0 14px;font-size:24px;line-height:1.4;color:#2a190c">${esc(round.title)}</h1>
    <p style="margin:0 0 12px;line-height:1.9">سلام ${esc(teacherName)} عزیز،</p>
    ${intro}
    <p style="margin:0 0 20px;line-height:1.9">لطفاً با زدن دکمهٔ زیر به چند سؤال کوتاه پاسخ دهید. نیازی به ثبت‌نام یا رمز نیست و تا پایان این دور می‌توانید پاسخ خود را با همین لینک تغییر دهید.</p>
    <p style="margin:0 0 22px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#c45612;background:linear-gradient(135deg,#c45612,#a8690f);color:#1a0d04;font-weight:800;text-decoration:none;border-radius:12px;padding:12px 28px">باز کردن پرسش‌نامه</a></p>
    <p style="margin:0;color:#7a5d41;font-size:12px;line-height:1.8">این لینک فقط مخصوص شماست؛ لطفاً آن را برای کسی نفرستید.</p>
  </div>
</div></body></html>`;
  const text = `سلام ${teacherName} عزیز،\n\n${round.intro ? round.intro + "\n\n" : ""}لطفاً از این لینک به پرسش‌نامهٔ «${round.title}» پاسخ دهید:\n${link}\n\nاین لینک فقط مخصوص شماست.`;
  return { subject, html, text };
}

async function sendEmail(to: { email: string; name: string }, mail: { subject: string; html: string; text: string }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: SENDER_EMAIL, name: SENDER_NAME },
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return fail("method not allowed", 405);
  if (!APP_URL || !ALLOWED_ORIGIN) return fail("APP_URL در Secrets تنظیم نشده است", 500);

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
          sender: { email: SENDER_EMAIL, name: SENDER_NAME },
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

      default:
        return fail("عملیات نامعتبر");
    }
  } catch (err) {
    return fail(String((err as Error).message ?? err));
  }
});
