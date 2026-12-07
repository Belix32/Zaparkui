# Запаркуй — запуск и деплой

Сайт: https://zaparkui.vercel.app (домен zaparkyi.ru редиректит сюда)
Supabase: проект `pzshfcwyuezyfiuvsave` (org Belix32)

## Что сделано
- Схема БД очищена от «чужой» схемы (таблицы проекта «Доставка» попали в этот проект) и пересоздана под фронтенд: `profiles`, `parkings`, `bookings`, `reviews`, `favorites`, `promotions`.
- Засеяно 6 парковок + 1 промо-баннер.
- Миграция: `supabase/migrations/010_reset_clean.sql` (уже применена к БД).
- Telegram-бот: Supabase Edge Function `telegram-bot` (webhook).

## Локальный запуск
```bash
cd ~/Projects/Zaparkui
npm install
npm run dev        # http://localhost:5173
npm run build      # сборка в dist/
```
Ключи в `.env` (gitignored): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ADMIN_EMAIL`.

## ⚠️ Обязательный шаг: отключить подтверждение email
Сейчас в Supabase включено подтверждение email, поэтому после регистрации
не создаётся сессия и «Сдать место»/«Забронировать» не работают.

Как отключить (1 клик):
1. https://supabase.com/dashboard/project/pzshfcwyuezyfiuvsave/auth/providers
2. В блоке **Email** выключить переключатель **«Confirm email»**.
3. Сохранить.

После этого регистрация сразу выдаёт сессию, и все функции работают.

## Telegram-бот
Бот работает через webhook на Supabase Edge Function:
`https://pzshfcwyuezyfiuvsave.supabase.co/functions/v1/telegram-bot`

Команды: `/start`, `/parkings`, `/help` + кнопка «Открыть Запаркуй» (мини-приложение).

### Как подключить (после получения токена в @BotFather)
```bash
# 1. Задать секрет токена (Supabase Dashboard → Edge Functions → Secrets,
#    или через CLI): TELEGRAM_BOT_TOKEN=<токен>

# 2. Указать webhook
curl "https://api.telegram.org/bot<ТОКЕН>/setWebhook?url=https://pzshfcwyuezyfiuvsave.supabase.co/functions/v1/telegram-bot"

# 3. Проверить
curl "https://api.telegram.org/bot<ТОКЕН>/getWebhookInfo"
```

## Деплой на Vercel
Репозиторий подключён к Vercel (Git integration): `git push` в `main` →
автодеплой. Env-переменные в Vercel Dashboard (Project Settings → Environment
Variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ADMIN_EMAIL`.
