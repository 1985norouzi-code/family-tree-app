// Admin-only user management for the family-tree app.
// The service-role key exists only in the Supabase Edge Function environment.
// It must never be copied into the browser app, GitHub Pages config, or chat.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const ALLOWED_ORIGINS = new Set([
  "https://1985norouzi-code.github.io",
  "http://localhost:8000",
  "http://localhost:5173",
  "http://127.0.0.1:8000",
  "http://127.0.0.1:5173",
]);

const ROLES = new Set(["viewer", "contributor", "branch_editor", "admin"]);
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type JsonObject = Record<string, unknown>;

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("origin") || "";
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://1985norouzi-code.github.io";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(req: Request, body: JsonObject, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json; charset=utf-8" },
  });
}

function fail(req: Request, message: string, status = 400): Response {
  return json(req, { error: message }, status);
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nullableUuid(value: unknown): string | null {
  const text = cleanString(value);
  return text || null;
}

async function serviceFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error("missing_server_configuration");
  const headers = new Headers(init.headers);
  headers.set("apikey", SERVICE_ROLE_KEY);
  // Caller verification supplies the user's JWT; all other calls use service role.
  if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${SERVICE_ROLE_KEY}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(`${SUPABASE_URL}${path}`, { ...init, headers });
}

async function readJson(response: Response): Promise<JsonObject> {
  const text = await response.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed as JsonObject : {};
  } catch {
    return {};
  }
}

async function requireActiveAdmin(req: Request): Promise<{ id: string; username: string } | Response> {
  const authorization = req.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail(req, "برای این کار باید وارد حساب مدیر شده باشی.", 401);

  const userResponse = await serviceFetch("/auth/v1/user", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const user = await readJson(userResponse);
  const callerId = cleanString(user.id);
  if (!userResponse.ok || !callerId) {
    return fail(req, "نشست ورود معتبر نیست؛ دوباره وارد شو.", 401);
  }

  const profileResponse = await serviceFetch(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(callerId)}&select=id,username,role,is_active`,
  );
  const profiles = await readJson(profileResponse) as unknown;
  const profile = Array.isArray(profiles) ? profiles[0] as JsonObject | undefined : undefined;
  if (!profileResponse.ok || profile?.role !== "admin" || profile?.is_active !== true) {
    return fail(req, "فقط مدیر فعال می‌تواند کاربران را مدیریت کند.", 403);
  }
  return { id: callerId, username: cleanString(profile.username).toLowerCase() };
}

async function personExists(id: string): Promise<boolean> {
  const response = await serviceFetch(
    `/rest/v1/persons?id=eq.${encodeURIComponent(id)}&deleted_at=is.null&select=id`,
  );
  const rows = await readJson(response) as unknown;
  return response.ok && Array.isArray(rows) && rows.length === 1;
}

async function profileById(id: string): Promise<JsonObject | null> {
  const response = await serviceFetch(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=id,username,display_name,role,person_id,branch_root_person_id,is_active`,
  );
  const rows = await readJson(response) as unknown;
  return response.ok && Array.isArray(rows) && rows[0] ? rows[0] as JsonObject : null;
}

async function deleteAuthUser(id: string): Promise<void> {
  try {
    await serviceFetch(`/auth/v1/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {
    // Rollback is best-effort; never expose internal details to the browser.
  }
}

async function createUser(req: Request, body: JsonObject, callerId: string): Promise<Response> {
  const displayName = cleanString(body.display_name);
  const username = cleanString(body.username).toLowerCase();
  const suppliedEmail = cleanString(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const role = cleanString(body.role) || "viewer";
  const personId = nullableUuid(body.person_id);
  const branchRootPersonId = nullableUuid(body.branch_root_person_id);

  if (!displayName || displayName.length > 120) return fail(req, "نام نمایشی معتبر وارد کن.");
  if (!USERNAME_RE.test(username)) {
    return fail(req, "نام کاربری باید ۳ تا ۳۲ نویسه و فقط شامل حروف انگلیسی کوچک، عدد، نقطه، خط تیره یا زیرخط باشد.");
  }
  if (username === "admin") {
    return fail(req, "نام کاربری admin مخصوص مدیر اصلی است و برای کاربر تازه قابل استفاده نیست.", 409);
  }
  if (suppliedEmail && !EMAIL_RE.test(suppliedEmail)) return fail(req, "ایمیل معتبر نیست.");
  if (password.length < 10 || password.length > 200) {
    return fail(req, "رمز موقت باید دست‌کم ۱۰ نویسه باشد.");
  }
  if (!ROLES.has(role)) return fail(req, "نقش انتخاب‌شده معتبر نیست.");
  if (role === "branch_editor" && !branchRootPersonId) {
    return fail(req, "برای ویرایشگر شاخه، شخص شروع شاخه الزامی است.");
  }
  for (const id of [personId, branchRootPersonId]) {
    if (id && !UUID_RE.test(id)) return fail(req, "شخص انتخاب‌شده معتبر نیست.");
    if (id && !(await personExists(id))) return fail(req, "شخص انتخاب‌شده در درخت پیدا نشد.");
  }

  const duplicateResponse = await serviceFetch(
    `/rest/v1/profiles?username=ilike.${encodeURIComponent(username.replace(/[%_\\]/g, "\\$&"))}&select=id`,
  );
  const duplicates = await readJson(duplicateResponse) as unknown;
  if (duplicateResponse.ok && Array.isArray(duplicates) && duplicates.length) {
    return fail(req, "این نام کاربری قبلاً استفاده شده است.", 409);
  }

  const email = suppliedEmail || `${username}@family-tree.local`;
  const createResponse = await serviceFetch("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { username, display_name: displayName },
    }),
  });
  const created = await readJson(createResponse);
  const userId = cleanString(created.id);
  if (!createResponse.ok || !userId) {
    const detail = cleanString(created.msg) || cleanString(created.message) || cleanString(created.error_description);
    if (/already|registered|exists/i.test(detail)) {
      return fail(req, "حسابی با این ایمیل یا نام کاربری از قبل وجود دارد.", 409);
    }
    return fail(req, "ساخت حساب ورود انجام نشد. نام کاربری و رمز را بررسی کن.", 400);
  }

  if (userId === callerId) {
    // Never delete or update the caller here: this would be the main admin account.
    return fail(req, "ساخت کاربر متوقف شد، چون شناسه‌ی برگشتی با حساب مدیر یکی بود؛ پروفایل مدیر تغییر نکرد.", 500);
  }

  const profile = {
    id: userId,
    username,
    display_name: displayName,
    role,
    person_id: personId,
    branch_root_person_id: branchRootPersonId,
    is_active: true,
  };
  const profileResponse = await serviceFetch("/rest/v1/profiles?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(profile),
  });
  const savedProfiles = await readJson(profileResponse) as unknown;
  const savedProfile = Array.isArray(savedProfiles) ? savedProfiles[0] as JsonObject | undefined : undefined;
  if (!profileResponse.ok || !savedProfile || cleanString(savedProfile.id) !== userId ||
      cleanString(savedProfile.id) === callerId ||
      cleanString(savedProfile.username).toLowerCase() !== username) {
    await deleteAuthUser(userId); // Safe: userId was verified different from callerId above.
    return fail(req, "حساب ساخته نشد، چون پروفایل برگشتی با کاربر تازه یکی نبود؛ پروفایل مدیر تغییر نکرد.", 500);
  }

  return json(req, { ok: true, profile: savedProfile }, 201);
}

async function resetPassword(req: Request, body: JsonObject): Promise<Response> {
  const userId = cleanString(body.user_id);
  const password = typeof body.password === "string" ? body.password : "";
  if (!UUID_RE.test(userId)) return fail(req, "کاربر انتخاب‌شده معتبر نیست.");
  if (password.length < 10 || password.length > 200) {
    return fail(req, "رمز تازه باید دست‌کم ۱۰ نویسه باشد.");
  }
  if (!(await profileById(userId))) return fail(req, "این کاربر پیدا نشد.", 404);

  const response = await serviceFetch(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "PUT",
    body: JSON.stringify({ password }),
  });
  if (!response.ok) return fail(req, "تغییر رمز انجام نشد.", 500);
  return json(req, { ok: true });
}

async function setActive(req: Request, body: JsonObject, callerId: string): Promise<Response> {
  const userId = cleanString(body.user_id);
  const isActive = body.is_active;
  if (!UUID_RE.test(userId) || typeof isActive !== "boolean") {
    return fail(req, "درخواست فعال یا غیرفعال کردن معتبر نیست.");
  }
  if (userId === callerId && !isActive) {
    return fail(req, "نمی‌توانی حساب مدیر خودت را غیرفعال کنی.", 400);
  }
  const target = await profileById(userId);
  if (!target) return fail(req, "این کاربر پیدا نشد.", 404);
  if (!isActive && cleanString(target.username).toLowerCase() === "admin") {
    return fail(req, "حساب مدیر اصلی admin را نمی‌توان غیرفعال کرد.", 400);
  }

  if (!isActive && target.role === "admin" && target.is_active === true) {
    const adminsResponse = await serviceFetch(
      "/rest/v1/profiles?role=eq.admin&is_active=eq.true&select=id",
    );
    const admins = await readJson(adminsResponse) as unknown;
    if (adminsResponse.ok && Array.isArray(admins) && admins.length <= 1) {
      return fail(req, "آخرین مدیر فعال را نمی‌توان غیرفعال کرد.", 400);
    }
  }

  const response = await serviceFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ is_active: isActive }),
  });
  const rows = await readJson(response) as unknown;
  if (!response.ok || !Array.isArray(rows) || !rows[0]) {
    return fail(req, "تغییر وضعیت حساب انجام نشد.", 500);
  }
  return json(req, { ok: true, profile: rows[0] });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return fail(req, "روش درخواست پشتیبانی نمی‌شود.", 405);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return fail(req, "تنظیمات سرور کامل نیست؛ مدیر فنی باید Edge Function را بررسی کند.", 500);
  }

  try {
    const caller = await requireActiveAdmin(req);
    if (caller instanceof Response) return caller;

    const body = await req.json().catch(() => null) as JsonObject | null;
    if (!body || typeof body !== "object") return fail(req, "اطلاعات درخواست معتبر نیست.");

    switch (cleanString(body.action) || "create_user") {
      case "create_user":
        return await createUser(req, body, caller.id);
      case "reset_password":
        return await resetPassword(req, body);
      case "set_active":
        return await setActive(req, body, caller.id);
      default:
        return fail(req, "عملیات درخواستی پشتیبانی نمی‌شود.");
    }
  } catch {
    // Deliberately no request/body/password logging.
    return fail(req, "عملیات کاربر انجام نشد. دوباره تلاش کن.", 500);
  }
});
