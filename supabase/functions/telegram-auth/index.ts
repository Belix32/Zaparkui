// ====================================================================
// ZAPARKUI — telegram-auth Edge Function
// ====================================================================
// Verifies Telegram Login (widget authData or Mini App initData) via
// HMAC-SHA256 and returns a real Supabase session for the linked user.
// ====================================================================

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://pzshfcwyuezyfiuvsave.supabase.co";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB6c2hmY3d5dWV6eWZpdXZzYXZlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0OTQ1MDUsImV4cCI6MjA5NTA3MDUwNX0.jtFRg6ZOf1M1AgyLva5b57I_mhLJrOQ5m7u3thvW_yA";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });
}

async function sha256Bytes(data: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
}

async function hmacHex(keyBytes: ArrayBuffer | Uint8Array, data: string): Promise<string> {
  const keyBuf = await crypto.subtle.importKey("raw", keyBytes as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", keyBuf, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Telegram auth: secret_key = SHA256(bot_token) as RAW bytes.
async function verifyAuthData(fields: Record<string, string>): Promise<boolean> {
  const { hash, ...rest } = fields;
  if (!hash || !rest.id) return false;
  const dataCheckString = Object.keys(rest)
    .filter((k) => rest[k] !== undefined && rest[k] !== "")
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join("\n");
  const secret = await sha256Bytes(BOT_TOKEN);
  const computed = await hmacHex(secret, dataCheckString);
  return computed === hash;
}

function parseInitData(initData: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const pair of initData.split("&")) {
    const i = pair.indexOf("=");
    if (i > 0) fields[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1));
  }
  return fields;
}

// Deterministic internal password (our own convention, never exposed).
async function deterministicPassword(telegramId: string): Promise<string> {
  return hmacHex(new TextEncoder().encode(BOT_TOKEN), "tg:" + telegramId);
}

function syntheticEmail(telegramId: string): string {
  return `tg${telegramId}@zaparkyi.ru`;
}

async function signIn(email: string, password: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ANON_KEY },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

async function createUser(email: string, password: string, name: string, telegramId: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, telegram_id: telegramId, provider: "telegram" },
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`createUser failed: ${res.status} ${err}`);
  }
}

async function findOrCreateSession(telegramId: string, name: string): Promise<Record<string, unknown>> {
  const email = syntheticEmail(telegramId);
  const password = await deterministicPassword(telegramId);

  let session = await signIn(email, password);
  if (!session) {
    await createUser(email, password, name, telegramId);
    session = await signIn(email, password);
  }
  if (!session) throw new Error("Could not establish a session");
  return session;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  if (req.method === "GET") {
    return json({ ok: true, name: "zaparkui-telegram-auth", hasServiceRole: !!SERVICE_KEY });
  }

  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  if (!SERVICE_KEY) {
    return json({ error: "SUPABASE_SERVICE_ROLE_KEY not available in this environment" }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }

  let fields: Record<string, string>;
  if (typeof body.initData === "string") {
    fields = parseInitData(body.initData);
    const userRaw = fields.user;
    if (userRaw) {
      try {
        const u = JSON.parse(userRaw) as Record<string, unknown>;
        Object.assign(fields, u);
      } catch {
        /* ignore malformed user */
      }
    }
  } else if (body.authData && typeof body.authData === "object") {
    fields = body.authData as Record<string, string>;
  } else {
    return json({ error: "missing initData or authData" }, 400);
  }

  if (!(await verifyAuthData(fields))) {
    return json({ error: "invalid Telegram signature" }, 401);
  }

  const telegramId = String(fields.id);
  const name = fields.first_name || "Пользователь";

  try {
    const session = await findOrCreateSession(telegramId, name);
    return json({ ok: true, access_token: session.access_token, refresh_token: session.refresh_token, user: session.user });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "auth error" }, 500);
  }
});
