'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dropdown,
  DropdownButton,
  DropdownMenu,
  DropdownItem,
  DropdownDivider,
} from '@/components/ui/dropdown';
import { getSocket } from '@/lib/socket';
import { refreshPushSilently } from '../push';
import {
  notificationsSettingsService,
  type Notification,
} from '@/features/settings/services/notifications.service';

/** Evento emitido pelo backend (notification.processor → emitToUser). */
interface IncomingNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  createdAt?: string;
  /** Colapso ("só a última vale"): ids que esta notificação substitui. */
  replaces?: string[];
  /** Quantas das substituídas ainda estavam não lidas (não soma no contador). */
  replacedUnread?: number;
  /** Rajada (< 90 s da anterior): atualiza a lista sem beep/toast. */
  silent?: boolean;
}

/** Beep curto via WebAudio — sem precisar de arquivo de áudio. */
function playBeep() {
  try {
    if (localStorage.getItem('notif.sound') === '0') return; // silenciado
    const Ctx =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
    osc.onended = () => ctx.close();
  } catch {
    /* autoplay bloqueado antes da 1ª interação — ignora */
  }
}

/** Rota de destino ao clicar numa notificação, conforme os dados. */
function hrefFor(data?: Record<string, any>): string {
  if (!data) return '/inbox';
  // Qualquer notificação com conversa (nova msg, conversa presa/SLA, transfer…)
  // abre direto a conversa.
  if (data.conversationId) {
    return `/inbox?conversationId=${data.conversationId}`;
  }
  if (data.kind === 'lead_no_contact' || data.kind === 'card_no_contact' || data.kind === 'lead_first_contact_failed') {
    // Sem conversa: abre o funil JÁ com o card aberto (deep link ?card=).
    if (!data.pipelineId) return '/pipelines';
    return data.cardId
      ? `/pipelines/${data.pipelineId}?card=${encodeURIComponent(data.cardId)}`
      : `/pipelines/${data.pipelineId}`;
  }
  if (data.kind === 'lead_callback' || data.kind === 'lead_callback_late') {
    // Rechamada sem conversa: abre o card no funil (o link já vem pronto).
    return typeof data.url === 'string' ? data.url : '/rechamadas';
  }
  if (data.kind === 'funnel_audit') return '/funnel-audit?tab=alertas';
  if (data.kind === 'card_inactive') {
    return data.pipelineId ? `/pipelines/${data.pipelineId}` : '/pipelines';
  }
  return '/inbox';
}

/**
 * Tipos que exigem AÇÃO (a resolver) — sobem no topo e ganham selo.
 * SLA_BREACH = "conversa presa"; CARD_INACTIVE = card parado; etc.
 */
const RESOLVE_TYPES = new Set([
  'SLA_BREACH',
  'SLA_WARNING',
  'CARD_INACTIVE',
  'LEAD_WAITING',
  'LEAD_CALLBACK',
  'AI_TOOL_FAILURE',
  'MENTION',
]);
const TYPE_PRIORITY: Record<string, number> = {
  SLA_BREACH: 0,
  LEAD_WAITING: 0,
  LEAD_CALLBACK: 0,
  CARD_INACTIVE: 1,
  SLA_WARNING: 1,
  AI_TOOL_FAILURE: 2,
  MENTION: 2,
};

/** Alerta de lead sem contato: degrau 3h > 2h > 1h. */
const levelOf = (n: Notification) =>
  n.data?.kind === 'lead_no_contact' ? Number(n.data?.level) || 0 : 0;

/** Ordena: não lidas primeiro, depois tipo prioritário, degrau, recência. */
function prioritize(items: Notification[]): Notification[] {
  return [...items].sort((a, b) => {
    const ua = a.isRead ? 1 : 0;
    const ub = b.isRead ? 1 : 0;
    if (ua !== ub) return ua - ub;
    const pa = TYPE_PRIORITY[a.type] ?? 5;
    const pb = TYPE_PRIORITY[b.type] ?? 5;
    if (pa !== pb) return pa - pb;
    const la = levelOf(a);
    const lb = levelOf(b);
    if (la !== lb) return lb - la;
    return (
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  });
}

/**
 * Avisos que só saem quando RESOLVIDOS (contato feito, contato vinculado ou
 * card fechado — o backend marca como lido sozinho). Clicar abre o lead, mas
 * não tira o aviso de "Para resolver"; "Marcar todas" também não.
 */
const STICKY_KINDS = new Set(['lead_no_contact', 'card_no_contact', 'lead_callback']);
const isSticky = (n: { data?: Record<string, any> }) => STICKY_KINDS.has(n.data?.kind);

/** "Para resolver" = alerta acionável ainda não lido (fica fixo no topo). */
const isPinned = (n: Notification) => RESOLVE_TYPES.has(n.type) && !n.isRead;

/** Selo do alerta: degrau de lead sem contato (1h/2h/3h) ou "Resolver". */
function ResolveBadge({ n }: { n: Notification }) {
  const lvl = levelOf(n);
  if (lvl > 0) {
    const cls =
      lvl >= 3
        ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
        : lvl === 2
          ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
          : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
    return (
      <span className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>
        {lvl}h sem contato
      </span>
    );
  }
  if (n.data?.kind === 'lead_callback' || n.data?.kind === 'lead_callback_late') {
    return (
      <span className="ml-auto shrink-0 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
        {n.data?.kind === 'lead_callback_late' ? 'Rechamada atrasada' : 'Rechamada'}
      </span>
    );
  }
  return (
    <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
      Resolver
    </span>
  );
}

export function NotificationsBell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [unread, setUnread] = useState(0);
  // Push já permitido antes neste navegador: renova a inscrição em silêncio.
  useEffect(() => {
    refreshPushSilently();
  }, []);
  const [items, setItems] = useState<Notification[]>([]);

  const { data } = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => notificationsSettingsService.list(1, 15),
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });

  // Semeia estado local a partir do servidor.
  useEffect(() => {
    if (!data) return;
    setItems(data.notifications);
    setUnread(data.unreadCount);
  }, [data]);

  // Realtime: escuta o socket e reage a cada notificação nova.
  useEffect(() => {
    const socket = getSocket();
    const onNew = (n: IncomingNotification) => {
      // Colapso: a nova substitui as anteriores da mesma conversa/card.
      const replaced = new Set(n.replaces ?? []);
      setUnread((c) => Math.max(0, c + 1 - (n.replacedUnread ?? 0)));
      setItems((prev) => {
        const rest = prev.filter((it) => !replaced.has(it.id));
        const fresh: Notification = {
          id: n.id,
          type: n.type,
          title: n.title,
          body: n.body,
          data: n.data ?? {},
          isRead: false,
          readAt: null,
          createdAt: n.createdAt ?? new Date().toISOString(),
        };
        // Alertas a resolver nunca saem por limite; o resto guarda os 30 últimos.
        const pinned = rest.filter(isPinned);
        const others = rest.filter((it) => !isPinned(it)).slice(0, 30);
        return [fresh, ...pinned, ...others];
      });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (n.silent) return; // rajada da mesma conversa: só atualiza a lista
      playBeep();
      toast(n.title, {
        description: n.body,
        action: {
          label: 'Abrir',
          onClick: () => router.push(hrefFor(n.data)),
        },
      });
    };
    socket.on('notification:new', onNew);
    return () => {
      socket.off('notification:new', onNew);
    };
  }, [router, queryClient]);

  const handleOpen = useCallback(
    (n: Notification) => {
      if (!n.isRead && !isSticky(n)) {
        notificationsSettingsService.markRead(n.id).catch(() => {});
        setUnread((c) => Math.max(0, c - 1));
        setItems((prev) =>
          prev.map((it) => (it.id === n.id ? { ...it, isRead: true } : it)),
        );
      }
      router.push(hrefFor(n.data));
    },
    [router],
  );

  const markAll = useCallback(() => {
    notificationsSettingsService
      .markAllRead()
      .catch(() => {})
      .finally(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }));
    // Os avisos "só saem quando resolvidos" continuam não lidos.
    const next = items.map((it) => (isSticky(it) ? it : { ...it, isRead: true }));
    setItems(next);
    setUnread(next.filter((it) => !it.isRead).length);
  }, [items, queryClient]);

  return (
    <Dropdown>
      <DropdownButton
        aria-label="Notificações"
        className="relative flex items-center justify-center rounded-lg p-1.5 text-zinc-500 transition-colors hover:text-zinc-950 focus:outline-none dark:text-zinc-400 dark:hover:text-white"
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </DropdownButton>

      <DropdownMenu anchor="bottom end" className="w-96 max-w-[92vw]">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-sm font-semibold text-zinc-950 dark:text-white">
            Notificações
          </span>
          {unread > 0 && (
            <button
              type="button"
              onClick={markAll}
              className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-950 dark:hover:text-white"
            >
              <CheckCheck className="size-3.5" /> Marcar todas
            </button>
          )}
        </div>
        <DropdownDivider />

        {items.length === 0 ? (
          <div className="px-2.5 py-6 text-center text-sm text-zinc-400">
            Nenhuma notificação
          </div>
        ) : (
          (() => {
            const sorted = prioritize(items);
            const pinned = sorted.filter(isPinned);
            const others = sorted.filter((n) => !isPinned(n)).slice(0, 15);
            const row = (n: Notification) => {
              const resolver = isPinned(n);
              return (
                <DropdownItem
                  key={n.id}
                  onClick={() => handleOpen(n)}
                  className="flex-col items-start gap-0.5"
                >
                  <div className="flex w-full items-center gap-2">
                    {!n.isRead && (
                      <span
                        className={`size-2 shrink-0 rounded-full ${
                          resolver ? 'bg-amber-500' : 'bg-red-500'
                        }`}
                      />
                    )}
                    <span className="truncate text-sm font-medium">{n.title}</span>
                    {resolver && <ResolveBadge n={n} />}
                  </div>
                  <span className="line-clamp-2 w-full text-xs text-zinc-500 dark:text-zinc-400">
                    {n.body}
                  </span>
                </DropdownItem>
              );
            };
            return (
              <div className="max-h-[70vh] overflow-y-auto">
                {pinned.length > 0 && (
                  <>
                    <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                      Para resolver · {pinned.length}
                    </div>
                    {pinned.map(row)}
                    {others.length > 0 && <DropdownDivider />}
                  </>
                )}
                {others.length > 0 && (
                  <>
                    {pinned.length > 0 && (
                      <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                        Recentes
                      </div>
                    )}
                    {others.map(row)}
                  </>
                )}
              </div>
            );
          })()
        )}
      </DropdownMenu>
    </Dropdown>
  );
}
