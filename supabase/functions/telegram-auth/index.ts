// ====================================================================
// ZAPARKUI — telegram-auth Edge Function
// ====================================================================
// Verifies Telegram identity and returns a real Supabase session for the
// linked user. Two paths:
//   1. Login Widget  (authData):  secret = SHA256(bot_token)
//   2. Mini App initData:         secret = HMAC(key="WebAppData", msg=bot_token)
// The same linked account is used by the bot (/start) and the website,
// so they are one identity.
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

async function hmacBytes(key: ArrayBuffer | Uint8Array, data: string): Promise<Uint8Array> {
  const keyBuf = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", keyBuf, new TextEncoder().encode(data)));
}

async function hmacHex(key: ArrayBuffer | Uint8Array, data: string): Promise<string> {
  return Array.from(await hmacBytes(key, data)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function dataCheckString(fields: Record<string, string>): string {
  return Object.keys(fields)
    .filter((k) => fields[k] !== undefined && fields[k] !== "")
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
}

// Login Widget: secret_key = SHA256(bot_token)
async function verifyAuthData(fields: Record<string, string>): Promise<boolean> {
  const { hash, ...rest } = fields;
  if (!hash || !rest.id) return false;
  const secret = await sha256Bytes(BOT_TOKEN);
  const computed = await hmacHex(secret, dataCheckString(rest));
  return computed === hash;
}

// Mini App initData: secret_key = HMAC(key="WebAppData", message=bot_token)
async function verifyInitData(fields: Record<string, string>): Promise<boolean> {
  const { hash, ...rest } = fields;
  if (!hash) return false;
  const secret = await hmacBytes(new TextEncoder().encode("WebAppData"), BOT_TOKEN);
  const computed = await hmacHex(secret, dataCheckString(rest));
  return computed === hash;
}

function parseInitData(initData: string): Record<string, string> {
  const params = new URLSearchParams(initData);
  const fields: Record<string, string> = {};
  for (const [k, v] of params.entries()) fields[k] = v;
  return fields;
}

// ---- OIDC id_token verification (Telegram Login library) ----

const OIDC_CLIENT_ID = Deno.env.get("TELEGRAM_OIDC_CLIENT_ID") || "9030056637";
const OIDC_CLIENT_SECRET = Deno.env.get("TELEGRAM_OIDC_CLIENT_SECRET") || "";

function base64UrlDecodeBytes(str: string): Uint8Array {
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeB64Json(str: string): Record<string, any> {
  return JSON.parse(new TextDecoder().decode(base64UrlDecodeBytes(str)));
}

async function importJwk(jwk: Record<string, any>, alg: string): Promise<CryptoKey> {
  if (alg === "RS256") {
    return crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
  }
  // ES256
  return crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: jwk.crv || "P-256", x: jwk.x, y: jwk.y },
    { name: "ECDSA", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

// Verify an OIDC id_token from Telegram: signature (JWKS) + iss/aud/exp.
async function verifyIdToken(idToken: string): Promise<{ id: string; name: string } | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;

  let header: Record<string, any>;
  let payload: Record<string, any>;
  try {
    header = decodeB64Json(h);
    payload = decodeB64Json(p);
  } catch {
    return null;
  }

  const alg = header.alg;
  if (alg !== "RS256" && alg !== "ES256") return null;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === "number" && now > payload.exp) return null;
  const iss = String(payload.iss || "");
  if (iss !== "oauth.telegram.org" && iss !== "https://oauth.telegram.org") return null;
  const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audList.some((a: unknown) => String(a) === OIDC_CLIENT_ID)) return null;

  const jwksRes = await fetch("https://oauth.telegram.org/.well-known/jwks.json");
  if (!jwksRes.ok) return null;
  const jwks = await jwksRes.json();
  const key = (jwks.keys as Record<string, any>[]).find((k) => k.kid === header.kid);
  if (!key) return null;

  const cryptoKey = await importJwk(key, alg);
  const valid = await crypto.subtle.verify(
    alg === "RS256" ? { name: "RSASSA-PKCS1-v1_5" } : { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    base64UrlDecodeBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!valid) return null;

  const id = payload.id !== undefined ? String(payload.id) : String(payload.sub);
  const name = payload.name || payload.preferred_username || "Пользователь";
  return { id, name };
}

// Exchange an OIDC authorization code for an id_token (client_secret_basic).
async function exchangeCode(code: string, redirectUri: string, codeVerifier: string): Promise<{ id_token?: string; error?: string }> {
  if (!OIDC_CLIENT_SECRET) return { error: "missing OIDC_CLIENT_SECRET" };
  const basic = btoa(`${OIDC_CLIENT_ID}:${OIDC_CLIENT_SECRET}`);
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
  if (codeVerifier) params.set("code_verifier", codeVerifier);
  const res = await fetch("https://oauth.telegram.org/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: params.toString(),
  });
  const text = await res.text();
  if (!res.ok) return { error: `token_${res.status}: ${text}` };
  let data: Record<string, any>;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: `bad_json: ${text}` };
  }
  if (!data.id_token) return { error: `no_id_token: ${text}` };
  return { id_token: data.id_token };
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

  let telegramId: string;
  let name: string;

  if (typeof body.initData === "string") {
    const fields = parseInitData(body.initData);
    if (!(await verifyInitData(fields))) {
      return json({ error: "invalid Telegram signature" }, 401);
    }
    let user: Record<string, unknown> = {};
    if (fields.user) {
      try {
        user = JSON.parse(fields.user) as Record<string, unknown>;
      } catch {
        return json({ error: "invalid initData user" }, 401);
      }
    }
    telegramId = String(user.id ?? "");
    name = (user.first_name as string) || (user.username as string) || "Пользователь";
    if (!telegramId) return json({ error: "missing telegram id" }, 401);
  } else if (typeof body.idToken === "string") {
    const parsed = await verifyIdToken(body.idToken);
    if (!parsed) {
      return json({ error: "invalid Telegram id_token" }, 401);
    }
    telegramId = parsed.id;
    name = parsed.name;
  } else if (typeof body.code === "string") {
    const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri : "https://zaparkui.vercel.app/login";
    const codeVerifier = typeof body.codeVerifier === "string" ? body.codeVerifier : "";
    const ex = await exchangeCode(body.code, redirectUri, codeVerifier);
    if (!ex.id_token) {
      return json({ error: ex.error || "invalid Telegram authorization code" }, 401);
    }
    const parsed = await verifyIdToken(ex.id_token);
    if (!parsed) {
      return json({ error: "invalid Telegram id_token" }, 401);
    }
    telegramId = parsed.id;
    name = parsed.name;
  } else if (body.authData && typeof body.authData === "object") {
    const fields = body.authData as Record<string, string>;
    if (!(await verifyAuthData(fields))) {
      return json({ error: "invalid Telegram signature" }, 401);
    }
    telegramId = String(fields.id);
    name = fields.first_name || "Пользователь";
  } else {
    return json({ error: "missing initData, idToken, code or authData" }, 400);
  }

  try {
    const session = await findOrCreateSession(telegramId, name);
    return json({ ok: true, access_token: session.access_token, refresh_token: session.refresh_token, user: session.user });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "auth error" }, 500);
  }
});
