// ====================================================================
// ZAPARKUI — Telegram bot (Supabase Edge Function, webhook)
// ====================================================================
// Commands: /start, /parkings, /help  + inline button that opens the
// Zaparkui web app as a Telegram Mini App (web_app).
//
// Registration is explicit: /start greets and asks for the user's name
// (ForceReply); only after the user sends their name is the account
// created/linked. A returning (already linked) user is welcomed back.
// ====================================================================

const SUPABASE_URL = "https://pzshfcwyuezyfiuvsave.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB6c2hmY3d5dWV6eWZpdXZzYXZlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0OTQ1MDUsImV4cCI6MjA5NTA3MDUwNX0.jtFRg6ZOf1M1AgyLva5b57I_mhLJrOQ5m7u3thvW_yA";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";

const NAME_PROMPT_MARKER = "зовут"; // marker present in the name-asking message

function webappUrl(): string {
  return Deno.env.get("ZAPARKUI_WEBAPP_URL") || "https://zaparkui.vercel.app";
}

function tgApi(method: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function sendMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  await tgApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

const nameReplyMarkup = { force_reply: true, selective: true };

function webAppKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "🚗 Открыть Запаркуй", web_app: { url: webappUrl() } }],
      [{ text: "🔎 Список парковок", callback_data: "parkings" }],
      [{ text: "❓ Помощь", callback_data: "help" }],
    ],
  };
}

function helpText(): string {
  return [
    "🚗 <b>Запаркуй</b> — аренда и сдача парковочных мест",
    "",
    "Команды:",
    "/start — главное меню",
    "/parkings — список парковок",
    "/help — справка",
    "",
    "Чтобы арендовать место, сдать своё или открыть личный кабинет — нажмите «Открыть Запаркуй» (мини-приложение).",
  ].join("\n");
}

async function listParkings(): Promise<string> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/parkings?select=title,price,spots,metro,address&is_active=eq.true&order=price.desc&limit=5`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      },
    );
    if (!res.ok) return "Не удалось загрузить парковки. Попробуйте позже.";
    const data: Array<Record<string, unknown>> = await res.json();
    if (!data || data.length === 0) return "Пока нет доступных парковок.";
    const lines = data.map((p, i) => {
      const title = String(p.title ?? "");
      const price = Number(p.price ?? 0).toLocaleString("ru-RU");
      const spots = Number(p.spots ?? 0);
      const metro = p.metro ? `, ${p.metro}` : "";
      return `${i + 1}. ${title} — <b>${price} ₽/мес</b> (${spots} мест)${metro}`;
    });
    return "🚙 <b>Доступные парковки</b>\n\n" + lines.join("\n");
  } catch {
    return "Не удалось загрузить парковки. Попробуйте позже.";
  }
}

// ---- Account linking (same identity as telegram-auth) ----

async function hmacHex(keyBytes: ArrayBuffer | Uint8Array, data: string): Promise<string> {
  const keyBuf = await crypto.subtle.importKey("raw", keyBytes as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", keyBuf, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function deterministicPassword(telegramId: string): Promise<string> {
  return hmacHex(new TextEncoder().encode(BOT_TOKEN), "tg:" + telegramId);
}

function syntheticEmail(telegramId: string): string {
  return `tg${telegramId}@zaparkyi.ru`;
}

async function signIn(email: string, password: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ email, password }),
  });
  return res.ok;
}

async function createUser(email: string, password: string, name: string, telegramId: string): Promise<void> {
  if (!SERVICE_KEY) return;
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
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
}

async function isRegistered(telegramId: string): Promise<boolean> {
  const email = syntheticEmail(telegramId);
  const password = await deterministicPassword(telegramId);
  return signIn(email, password);
}

async function register(telegramId: string, name: string): Promise<boolean> {
  const email = syntheticEmail(telegramId);
  const password = await deterministicPassword(telegramId);
  if (await signIn(email, password)) return true;
  await createUser(email, password, name, telegramId);
  return signIn(email, password);
}

// ---- Webhook handler ----

Deno.serve(async (req: Request) => {
  if (!BOT_TOKEN) {
    return new Response(JSON.stringify({ error: "TELEGRAM_BOT_TOKEN not set" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (req.method === "GET") {
    return new Response(JSON.stringify({ ok: true, name: "zaparkui-telegram-bot" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  let update: Record<string, unknown>;
  try {
    update = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "invalid json" }), { status: 400 });
  }

  const message = update.message as Record<string, any> | undefined;
  const callback = update.callback_query as Record<string, any> | undefined;
  const from = (message?.from || callback?.from) as Record<string, any> | undefined;

  let chatId: number | undefined;
  let text: string | undefined;

  if (message?.chat?.id) {
    chatId = message.chat.id;
    text = message.text as string | undefined;
  } else if (callback?.message?.chat?.id) {
    chatId = callback.message.chat.id;
    text = callback.data as string | undefined;
    if (callback.id) {
      await tgApi("answerCallbackQuery", { callback_query_id: callback.id });
    }
  }

  if (!chatId) {
    return new Response(JSON.stringify({ ok: true, ignored: true }));
  }

  const cmd = (text || "").toLowerCase().trim();
  const telegramId = from?.id ? String(from.id) : "";
  const isNameReply = !!(message?.reply_to_message?.text && message.reply_to_message.text.includes(NAME_PROMPT_MARKER));

  if (cmd === "/start" || cmd === "start") {
    if (telegramId && (await isRegistered(telegramId))) {
      await sendMessage(
        chatId,
        "👋 С возвращением! Вы уже зарегистрированы в <b>Запаркуй</b>.\n\nНажмите «Открыть Запаркуй», чтобы войти в свой аккаунт.",
        webAppKeyboard(),
      );
    } else {
      await sendMessage(
        chatId,
        "👋 Привет! Добро пожаловать в <b>Запаркуй</b> — сервис аренды и сдачи парковочных мест.\n\nКак вас зовут?",
        nameReplyMarkup,
      );
    }
  } else if (isNameReply && text) {
    const name = text.trim();
    if (name.length < 2) {
      await sendMessage(chatId, "Имя должно быть не менее 2 символов. Отправьте ещё раз:", nameReplyMarkup);
    } else if (telegramId && (await register(telegramId, name))) {
      await sendMessage(
        chatId,
        `✅ Спасибо, ${name}! Вы зарегистрированы в <b>Запаркуй</b>.\n\nНажмите «Открыть Запаркуй», чтобы войти в свой аккаунт.`,
        webAppKeyboard(),
      );
    } else {
      await sendMessage(chatId, "⚠️ Не удалось зарегистрировать. Попробуйте ещё раз позже.");
    }
  } else if (cmd === "/parkings" || cmd === "parkings") {
    await sendMessage(chatId, await listParkings(), webAppKeyboard());
  } else if (cmd === "/help" || cmd === "help") {
    await sendMessage(chatId, helpText(), webAppKeyboard());
  } else {
    await sendMessage(
      chatId,
      "Для регистрации отправьте ваше имя, или используйте /parkings и /help.",
      nameReplyMarkup,
    );
  }

  return new Response(JSON.stringify({ ok: true }));
});
