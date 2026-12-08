import { useRef } from 'react';

const CLIENT_ID = '9030056637'; // bot's numeric ID = OIDC Client ID from @BotFather

/**
 * "Войти через Telegram" via the modern Telegram Login library (OIDC).
 * Opens a popup that asks the user to approve the login in their Telegram
 * app (push notification), then returns an `id_token` which the backend
 * verifies. Requires the bot to be switched to OpenID Connect in @BotFather
 * and the website origin added to its Allowed URLs.
 */
export function TelegramLoginButton({
  onAuth,
  onError,
}: {
  onAuth: (idToken: string) => void;
  onError?: (message: string) => void;
}) {
  const onAuthRef = useRef(onAuth);
  const onErrorRef = useRef(onError);
  onAuthRef.current = onAuth;
  onErrorRef.current = onError;

  const handleClick = () => {
    const tg = (window as any).Telegram;
    if (!tg?.Login?.auth) {
      onErrorRef.current?.('Библиотека Telegram не загрузилась. Обновите страницу.');
      return;
    }
    tg.Login.auth(
      { client_id: CLIENT_ID, scope: ['profile'], lang: 'ru' },
      (result: any) => {
        if (result?.id_token) {
          onAuthRef.current(result.id_token);
        } else if (result?.error === 'popup_closed') {
          // user cancelled — stay silent
        } else {
          onErrorRef.current?.('Не удалось войти через Telegram. Попробуйте снова.');
        }
      },
    );
  };

  return (
    <button
      type="button"
      onClick={handleClick}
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
        border: 'none',
        cursor: 'pointer',
        transition: 'filter 0.15s ease',
      }}
      onMouseEnter={(e) => ((e.target as HTMLElement).style.filter = 'brightness(1.08)')}
      onMouseLeave={(e) => ((e.target as HTMLElement).style.filter = 'none')}
    >
      Войти через Telegram
    </button>
  );
}
