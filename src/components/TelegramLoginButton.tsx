import { useEffect } from 'react';

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

const BOT_ID = '9030056637';
const ORIGIN = 'https://zaparkui.vercel.app';

/**
 * Telegram Login: a plain, always-visible "Войти через Telegram" button.
 * It opens Telegram's OAuth page, which (after the domain is linked in
 * @BotFather via /setdomain) redirects back to /login with the auth data.
 * On mount this component also detects a just-returned OAuth result (query
 * params or #tgAuthResult fragment) and forwards it to `onAuth`.
 */
export function TelegramLoginButton({
  onAuth,
  onError,
}: {
  onAuth: (user: TelegramUser) => void;
  onError?: (message: string) => void;
}) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash;

    let user: TelegramUser | null = null;

    // data-auth-url style: ?id=...&first_name=...&hash=...
    if (params.get('id') && params.get('hash')) {
      user = {
        id: Number(params.get('id')),
        first_name: params.get('first_name') || undefined,
        last_name: params.get('last_name') || undefined,
        username: params.get('username') || undefined,
        photo_url: params.get('photo_url') || undefined,
        auth_date: Number(params.get('auth_date')),
        hash: params.get('hash') as string,
      };
    } else if (hash.startsWith('#tgAuthResult=')) {
      try {
        user = JSON.parse(decodeURIComponent(hash.slice('#tgAuthResult='.length))) as TelegramUser;
      } catch {
        user = null;
      }
    }

    if (user && user.id && user.hash) {
      // Clear the auth data from the URL so a refresh doesn't re-trigger.
      window.history.replaceState(null, '', window.location.pathname);
      onAuth(user);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const oauthUrl =
    `https://oauth.telegram.org/auth?bot_id=${BOT_ID}` +
    `&origin=${encodeURIComponent(ORIGIN)}` +
    `&embed=0&request_access=write` +
    `&return_to=${encodeURIComponent(ORIGIN + '/login')}`;

  return (
    <a
      href={oauthUrl}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '11px 18px',
        borderRadius: '10px',
        background: '#229ED9',
        color: '#ffffff',
        fontSize: '15px',
        fontWeight: 600,
        textDecoration: 'none',
        transition: 'filter 0.15s ease',
      }}
      onMouseEnter={(e) => ((e.target as HTMLElement).style.filter = 'brightness(1.08)')}
      onMouseLeave={(e) => ((e.target as HTMLElement).style.filter = 'none')}
    >
      Войти через Telegram
    </a>
  );
}
