import { api } from '@/lib/api';

/**
 * Push do navegador/celular (aviso mesmo com a aba do Kortia fechada).
 * Registra /sw.js, pede permissão, assina com a chave VAPID do servidor e
 * envia a inscrição. Idempotente: pode chamar várias vezes.
 *
 * No iPhone/iPad o push só funciona com o Kortia adicionado à Tela de Início.
 */
export type PushState = 'unsupported' | 'disabled-server' | 'denied' | 'default' | 'granted';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function pushPermission(): PushState {
  if (!pushSupported()) return 'unsupported';
  return Notification.permission as PushState;
}

/**
 * Ativa o push neste navegador. `ask` = pode abrir o pedido de permissão
 * (só chamar a partir de um clique do usuário).
 * @returns o estado final.
 */
export async function enablePush(ask = true): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const { data } = await api.get('/notifications/push/public-key');
  const cfg = (data?.data ?? data) as { enabled: boolean; publicKey: string | null };
  if (!cfg?.enabled || !cfg.publicKey) return 'disabled-server';

  let perm = Notification.permission;
  if (perm === 'default' && ask) perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm as PushState;

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.publicKey) as BufferSource,
    });
  }
  await api.post('/notifications/push/subscribe', sub.toJSON());
  return 'granted';
}

/** Já permitido antes: renova a inscrição em silêncio (sem pedir nada). */
export async function refreshPushSilently(): Promise<void> {
  try {
    if (pushPermission() === 'granted') await enablePush(false);
  } catch {
    /* sem push — o sino continua funcionando */
  }
}
