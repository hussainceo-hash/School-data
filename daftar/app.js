// لایه‌ی مشترک: تاریخ هفته، ابزارها و اتصال به داده (Supabase یا حالت نمایشی)
const CFG = window.CONFIG || {};
const DEMO = !CFG.SUPABASE_URL || !window.supabase;
const sb = DEMO ? null : window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

// ---------- ابزارها ----------
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
// همه‌ی تاریخ‌ها میلادی و به وقت پسفیک (لس‌آنجلس)
const TZ = CFG.TIME_ZONE || "America/Los_Angeles";
// تاریخ امروز (یا هر لحظه) به وقت پسفیک، به شکل YYYY-MM-DD
const tzYmd = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
// هفته از شنبه شروع و پنج‌شنبه تمام می‌شود
function weekStart(d = new Date()) {
  const x = parseYmd(tzYmd(d));
  x.setDate(x.getDate() - ((x.getDay() + 1) % 7));
  return ymd(x);
}
const MONTHS = ["جنوری", "فبروری", "مارچ", "اپریل", "می", "جون", "جولای", "اگست", "سپتمبر", "اکتوبر", "نومبر", "دسمبر"];
const fmtDate = (s, withYear) => { const d = parseYmd(s); return `${(d.getDate()).toLocaleString("fa-AF")} ${MONTHS[d.getMonth()]}${withYear ? " " + d.getFullYear().toLocaleString("fa-AF", { useGrouping: false }) : ""}`; };
const weekLabel = s => `${fmtDate(s)} تا ${fmtDate(addDays(s, 5), true)}`;
const faNum = n => Number(n || 0).toLocaleString("fa-AF");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
const cleanPhone = p => String(p || "").replace(/\D/g, "").replace(/^00/, "");
// عنوان‌های تکراری را شماره می‌زند تا هر درس جدا شمرده شود
function uniqTitles(list) {
  const count = {}, seen = {};
  list.forEach(t => count[t] = (count[t] || 0) + 1);
  return list.map(t => {
    if (count[t] < 2) return t;
    const k = (seen[t] = (seen[t] || 0) + 1).toLocaleString("fa-AF");
    return t.includes("(ادامه)") ? t.replace("(ادامه)", `(ادامه ${k})`) : `${t} (${k})`;
  });
}
const fmtTime = iso => { try {
  const d = new Date(iso);
  const wd = new Intl.DateTimeFormat("fa-AF", { weekday: "long", timeZone: TZ }).format(d);
  const hm = new Intl.DateTimeFormat("fa-AF", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TZ }).format(d);
  return `${wd} ${fmtDate(tzYmd(d))}، ${hm}`;
} catch (e) { return ""; } };

// ---------- حالت نمایشی (بدون Supabase) ----------
const LS = "daftar-shoba-demo-v4";
function demoLoad() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(LS)); } catch (e) {}
  if (!s) {
    const w = weekStart(), lw = addDays(w, -7);
    s = {
      auth: false,
      teachers: [
        { id: "t1", name: "استاد احمد رحیمی", phone: "93700111222", email: "ahmad@example.com", token: "demo-ahmad", active: true, last_sent_at: null },
        { id: "t2", name: "استاد فریده کریمی", phone: "", email: "farida@example.com", token: "demo-farida", active: true, last_sent_at: null },
        { id: "t3", name: "استاد محمود نوری", phone: "93700555666", email: "", token: "demo-mahmood", active: true, last_sent_at: null }
      ],
      books: (window.BOOKS || []).map((b, i) => ({ id: "b" + (i + 1), title: b.title, lessons: b.lessons })),
      classes: [
        { id: "c1", name: "صنف الف", teacher_id: "t1", book_id: "b1" },
        { id: "c2", name: "صنف ب", teacher_id: "t1", book_id: "b4" },
        { id: "c3", name: "صنف ج", teacher_id: "t2", book_id: "b1" },
        { id: "c4", name: "آنلاین ۱", teacher_id: "t3", book_id: "b2" }
      ],
      reports: [
        { id: "r0", class_id: "c1", teacher_id: "t1", class_name: "صنف الف", week_start: lw, sessions: 4, lessons: (window.BOOKS || [])[0] ? window.BOOKS[0].lessons.slice(0, 3) : [], topics: "", total_students: 22, absent_count: 3, absent_names: "", notes: "", submitted_at: new Date(Date.now() - 6048e5).toISOString() },
        { id: "r1", class_id: "c3", teacher_id: "t2", class_name: "صنف ج", week_start: w, sessions: 4, lessons: (window.BOOKS || [])[0] ? window.BOOKS[0].lessons.slice(0, 2) : [], topics: "", total_students: 18, absent_count: 2, absent_names: "نوید، سارا", notes: "", submitted_at: new Date().toISOString() }
      ]
    };
    demoSave(s);
  }
  return s;
}
function demoSave(s) { try { localStorage.setItem(LS, JSON.stringify(s)); } catch (e) {} }
const byName = (a, b) => (a.name || a.title).localeCompare(b.name || b.title, "fa");

// ساخت اطلاعات صفحه‌ی استاد از داده‌های خام (برای حالت نمایشی)
function buildTeacherInfo(s, t, week) {
  return {
    name: t.name,
    books: s.books.map(b => ({ title: b.title, lessons: b.lessons })),
    classes: s.classes.filter(c => c.teacher_id === t.id).sort(byName).map(c => {
      const b = s.books.find(x => x.id === c.book_id);
      const past = s.reports.filter(r => r.class_id === c.id && r.week_start < week).sort((a, z) => z.week_start.localeCompare(a.week_start));
      return {
        id: c.id, name: c.name, book_title: b ? b.title : null, lessons: b ? b.lessons : [],
        covered: [...new Set(past.flatMap(r => r.lessons || []))],
        last_total: past[0] ? past[0].total_students : null,
        report: s.reports.find(r => r.class_id === c.id && r.week_start === week) || null
      };
    })
  };
}

// ---------- API ----------
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
function demoCrud(key) {
  return {
    list: () => [...demoLoad()[key]].sort(byName),
    save: row => {
      const s = demoLoad();
      if (row.id) Object.assign(s[key].find(x => x.id === row.id), row);
      else s[key].push({ id: key[0] + Date.now(), ...(key === "teachers" ? { token: newToken(), active: true, last_sent_at: null } : {}), ...row });
      demoSave(s);
    },
    del: id => {
      const s = demoLoad(); s[key] = s[key].filter(x => x.id !== id);
      if (key === "teachers") s.classes.forEach(c => { if (c.teacher_id === id) c.teacher_id = null; });
      if (key === "books") s.classes.forEach(c => { if (c.book_id === id) c.book_id = null; });
      if (key === "classes") s.reports = s.reports.filter(r => r.class_id !== id);
      demoSave(s);
    }
  };
}
function crud(table, order) {
  if (DEMO) { const d = demoCrud(table); return { list: async () => d.list(), save: async r => d.save(r), del: async id => d.del(id) }; }
  return {
    list: () => q(sb.from(table).select("*").order(order)),
    save: row => { const { id, ...rest } = row; return q(id ? sb.from(table).update(rest).eq("id", id) : sb.from(table).insert(rest)); },
    del: id => q(sb.from(table).delete().eq("id", id))
  };
}

const api = {
  teachersT: crud("teachers", "name"),
  booksT: crud("books", "title"),
  classesT: crud("classes", "name"),
  async session() {
    if (DEMO) return demoLoad().auth;
    const { data } = await sb.auth.getSession(); return !!data.session;
  },
  async login(email, password) {
    if (DEMO) { const s = demoLoad(); s.auth = true; demoSave(s); return; }
    const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error;
  },
  async logout() {
    if (DEMO) { const s = demoLoad(); s.auth = false; demoSave(s); return; }
    await sb.auth.signOut();
  },
  async reports(week) {
    if (DEMO) return demoLoad().reports.filter(r => r.week_start === week);
    return q(sb.from("reports").select("*").eq("week_start", week));
  },
  // همه‌ی درس‌های تدریس‌شده تا امروز، برای پیشرفت نصاب
  async coverage() {
    if (DEMO) return demoLoad().reports.map(r => ({ class_id: r.class_id, lessons: r.lessons || [] }));
    return q(sb.from("reports").select("class_id,lessons"));
  },
  // ارسال خودکار با تابع weekly-links (Brevo). در حالت نمایشی فقط شبیه‌سازی می‌شود.
  async autoSend() {
    if (DEMO) {
      const s = demoLoad(), w = weekStart(), done = new Set(s.reports.filter(r => r.week_start === w).map(r => r.class_id));
      const pending = s.teachers.filter(t => t.active && s.classes.some(c => c.teacher_id === t.id) && !s.classes.filter(c => c.teacher_id === t.id).every(c => done.has(c.id)) && !(t.last_sent_at && weekStart(new Date(t.last_sent_at)) === w));
      pending.filter(t => (t.email || "").includes("@")).forEach(t => t.last_sent_at = new Date().toISOString()); demoSave(s);
      return { pending: pending.filter(t => (t.email || "").includes("@")).length, email: pending.filter(t => (t.email || "").includes("@")).length, whatsapp: 0, errors: [] };
    }
    const { data, error } = await sb.functions.invoke("weekly-links", { body: { mode: "manual" } });
    if (error) throw error;
    return data;
  },
  markSent(id) { return api.teachersT.save({ id, last_sent_at: new Date().toISOString() }); },
  // سمت استاد: فقط با توکن لینک، بدون ورود
  async teacherInfo(token, week) {
    if (DEMO) { const s = demoLoad(); const t = s.teachers.find(x => x.token === token && x.active); return t ? buildTeacherInfo(s, t, week) : null; }
    return q(sb.rpc("teacher_info", { p_token: token, p_week: week }));
  },
  async submit(token, week, r) {
    if (DEMO) {
      const s = demoLoad(); const t = s.teachers.find(x => x.token === token && x.active);
      const c = t && s.classes.find(x => x.id === r.class_id && x.teacher_id === t.id);
      if (!c) throw new Error("invalid");
      const row = { ...r, teacher_id: t.id, class_name: c.name, week_start: week, submitted_at: new Date().toISOString() };
      const old = s.reports.find(x => x.class_id === c.id && x.week_start === week);
      if (old) Object.assign(old, row); else s.reports.push({ id: "r" + Date.now(), ...row });
      demoSave(s); return;
    }
    return q(sb.rpc("submit_report", {
      p_token: token, p_week: week, p_class_id: r.class_id, p_sessions: r.sessions, p_lessons: r.lessons,
      p_topics: r.topics, p_total: r.total_students, p_absent_count: r.absent_count,
      p_absent_names: r.absent_names, p_notes: r.notes
    }));
  }
};
