import { useEffect, useRef } from 'react';

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

const WIDGET_SCRIPT = 'https://telegram.org/js/telegram-widget.js?22';
const BOT_USERNAME = 'Zaparkyi_bot';

/**
 * Telegram Login Widget button. On successful auth the widget calls the
 * global `window.onTelegramAuth(user)`, which dispatches a 'telegram-auth'
 * event; this component forwards it to `onAuth`.
 */
export function TelegramLoginButton({
  onAuth,
  onError,
}: {
  onAuth: (user: TelegramUser) => void;
  onError?: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onAuthRef = useRef(onAuth);
  const onErrorRef = useRef(onError);
  onAuthRef.current = onAuth;
  onErrorRef.current = onError;

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as TelegramUser | undefined;
      if (detail && detail.id) {
        onAuthRef.current(detail);
      } else {
        onErrorRef.current?.('Не удалось авторизоваться через Telegram');
      }
    };
    window.addEventListener('telegram-auth', handler);

    const script = document.createElement('script');
    script.async = true;
    script.src = WIDGET_SCRIPT;
    script.setAttribute('data-telegram-login', BOT_USERNAME);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-userpic', 'false');
    script.setAttribute('data-radius', '8');
    script.setAttribute('data-onauth', 'onTelegramAuth(user)');
    script.setAttribute('data-request-access', 'write');
    containerRef.current?.appendChild(script);

    return () => {
      window.removeEventListener('telegram-auth', handler);
      script.remove();
    };
  }, []);

  return <div ref={containerRef} style={{ display: 'flex', justifyContent: 'center' }} />;
}
