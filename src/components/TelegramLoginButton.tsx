const CLIENT_ID = '9030056637'; // bot's numeric ID = OIDC Client ID from @BotFather
const AUTH_URL = 'https://oauth.telegram.org/auth';

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * "Войти через Telegram" via standard OIDC authorization-code flow.
 * Redirects to Telegram (the user approves in their app → push notification),
 * then Telegram redirects back to /login?code=...&state=... where the code is
 * exchanged server-side. Redirect URI must be registered in BotFather.
 */
export function TelegramLoginButton({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  const handleClick = async () => {
    try {
      const state = randomHex(16);
      const verifier = randomHex(32); // 64 hex chars
      const challengeBytes = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
      );
      const challenge = base64Url(challengeBytes);

      sessionStorage.setItem('tg_oauth_state', state);
      sessionStorage.setItem('tg_oauth_verifier', verifier);

      const redirectUri = window.location.origin + '/login';
      const url =
        `${AUTH_URL}?response_type=code` +
        `&client_id=${CLIENT_ID}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&scope=${encodeURIComponent('openid profile')}` +
        `&state=${state}` +
        `&code_challenge=${challenge}` +
        `&code_challenge_method=S256`;

      window.location.href = url;
    } catch {
      onError?.('Не удалось начать вход через Telegram. Обновите страницу.');
    }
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
