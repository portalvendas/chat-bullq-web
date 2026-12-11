'use client';

import { Fragment, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getFocusedConversation,
  setFocusedConversation,
} from '@/features/productivity/lib/focused-conversation';
import { Check, CheckCheck, Clock, AlertCircle, ExternalLink, Reply, Trash2, X, Ban, Search, Paperclip, MessageSquareText, Tag, Send, RotateCw, StickyNote } from 'lucide-react';
import { toast } from 'sonner';
import { inboxService, type Conversation, type Message } from '../services/inbox.service';
import { ChatInput, type ChatInputHandle } from './chat-input';
import { TemplateSendDialog } from './template-send-dialog';
import {
  quickRepliesService,
  renderQuickReplyVars,
  type QuickReply,
  type QuickReplyAttachment,
} from '@/features/quick-replies/services/quick-replies.service';
import { ConversationHeader } from './conversation-header';
import { StoryReplyCard } from './story-reply-card';
import { AudioMessagePlayer } from './audio-message-player';
import {
  MediaImage,
  MediaVideo,
  MediaDocument,
  MediaSticker,
  MediaLocation,
} from './media-bubbles';
import { useSocket } from '../hooks/use-socket';
import { useAuthStore } from '@/stores/auth-store';
import { PendingActionsList } from '../pending-actions/pending-actions-list';

interface ChatPanelProps {
  conversation: Conversation;
  onConversationUpdate: () => void;
  /** Forwarded to ConversationHeader so the agent-runs sidebar toggle
   *  shows up in the chat header. */
  onToggleAgentLogs?: () => void;
  agentLogsOpen?: boolean;
}

const statusIcons: Record<string, React.ElementType> = {
  QUEUED: Clock,
  SENT: Check,
  DELIVERED: CheckCheck,
  READ: CheckCheck,
  FAILED: AlertCircle,
};

/**
 * Banner de aviso quando a conversa está fora da "janela de atendimento"
 * do WhatsApp (24h sem mensagem do cliente). Sem template aprovado, qualquer
 * mensagem livre é rejeitada pelo provider com `failed_reason: Re-engagement
 * message`.
 *
 * Heurística client-side: olha as últimas mensagens já carregadas e procura
 * a última INBOUND. Se nenhuma encontrada nos buffer atual, OU se ela é mais
 * velha que 24h, mostra o banner. Não 100% preciso (paginação pode esconder
 * inbound antiga) mas resolve >95% dos casos sem precisar de campo novo no
 * backend.
 */
function EngagementWindowBanner({
  channelType,
  messages,
  conversationId,
  contactName,
}: {
  channelType: string;
  messages: Message[];
  conversationId: string;
  contactName?: string | null;
}) {
  const [open, setOpen] = useState(false);
  // Janela 24h é regra rígida APENAS do WhatsApp Cloud API oficial (Meta).
  // Canais Zappfy/Uazapi/Baileys não têm essa restrição.
  if (channelType !== 'WHATSAPP_OFFICIAL') return null;
  if (messages.length === 0) return null;

  const lastInbound = [...messages].reverse().find((m) => m.direction === 'INBOUND');
  // Cliente NUNCA escreveu neste número (ex.: lead do formulário, vendedora
  // iniciou): a Meta só aceita template — texto livre falha.
  const neverOpened = !lastInbound;
  const ageHours = lastInbound
    ? (Date.now() - new Date(lastInbound.createdAt).getTime()) / (60 * 60 * 1000)
    : Infinity;
  if (!neverOpened && ageHours < 24) return null;

  const ageLabel = ageHours < 48 ? `${Math.floor(ageHours)}h` : `${Math.floor(ageHours / 24)} dias`;

  return (
    <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
      <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <div className="flex-1 leading-relaxed">
        {neverOpened ? (
          <>
            <strong>O cliente ainda não mandou mensagem neste número.</strong> Para iniciar a conversa o
            WhatsApp só aceita <strong>template aprovado</strong> — texto livre não é entregue.
          </>
        ) : (
          <>
            <strong>Janela de 24h expirada</strong> — última mensagem do cliente foi há {ageLabel}. O
            WhatsApp só aceita <strong>template aprovado</strong> até o cliente responder.
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
      >
        Enviar template
      </button>
      {open && (
        <TemplateSendDialog conversationId={conversationId} contactName={contactName} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}

/**
 * Tooltip humano pra cada status. Especial pra FAILED com motivo conhecido
 * — operador entende que precisa de template em vez de relê o erro do
 * provider em inglês ("Re-engagement message").
 */
function statusTooltip(status: string, failedReason?: string | null): string {
  switch (status) {
    case 'QUEUED':
      return 'Enviando…';
    case 'SENT':
      return 'Enviado pro provedor';
    case 'DELIVERED':
      return 'Entregue ao destinatário';
    case 'READ':
      return 'Lida';
    case 'FAILED':
      if (failedReason && /re-?engagement/i.test(failedReason)) {
        return 'Falhou: cliente sem mensagem há mais de 24h. Use um template aprovado pra reabrir a conversa.';
      }
      if (failedReason) return `Falhou: ${failedReason}`;
      return 'Falhou ao enviar';
    default:
      return status;
  }
}

const URL_REGEX = /(https?:\/\/[^\s]+)/gi;
const IG_CDN_HOSTS = /(lookaside\.fbsbx\.com|cdninstagram\.com|fbcdn\.net)/i;

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function LinkPreviewCard({ url, isOutbound }: { url: string; isOutbound: boolean }) {
  const [imgOk, setImgOk] = useState(IG_CDN_HOSTS.test(url));
  const host = safeHostname(url);

  if (imgOk) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="block">
        <img
          src={url}
          alt="Mídia compartilhada"
          className="max-h-64 rounded-lg bg-zinc-100 object-cover dark:bg-zinc-800"
          onError={() => setImgOk(false)}
        />
        <span
          className={`mt-1 block text-[10px] ${
            isOutbound ? 'opacity-80' : 'text-zinc-400'
          }`}
        >
          {host}
        </span>
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
        isOutbound
          ? 'border-primary-foreground/20 bg-primary-foreground/10 hover:bg-primary-foreground/15'
          : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/60 dark:hover:bg-zinc-800'
      }`}
    >
      <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60" />
      <span className="truncate font-medium">{host}</span>
    </a>
  );
}

function matchSingleUrl(text: string): string | null {
  const trimmed = text.trim();
  const m = trimmed.match(/^(https?:\/\/\S+)$/i);
  return m ? m[1] : null;
}

function renderInlineTextWithLinks(text: string, isOutbound: boolean) {
  const parts = text.split(URL_REGEX);
  return parts.map((part, i) => {
    if (URL_REGEX.test(part)) {
      URL_REGEX.lastIndex = 0;
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className={`underline underline-offset-2 wrap-break-word ${
            isOutbound ? 'text-primary-foreground' : 'text-primary'
          }`}
        >
          {part}
        </a>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function MessageText({
  text,
  isOutbound,
  className = '',
}: {
  text: string;
  isOutbound: boolean;
  className?: string;
}) {
  const onlyUrl = matchSingleUrl(text);
  if (onlyUrl) {
    return <LinkPreviewCard url={onlyUrl} isOutbound={isOutbound} />;
  }
  return (
    <p className={`whitespace-pre-wrap wrap-break-word text-sm ${className}`}>
      {renderInlineTextWithLinks(text, isOutbound)}
    </p>
  );
}

interface TemplateButtonShape {
  type?: string;
  title?: string;
  url?: string;
  payload?: string;
}

interface TemplateElementShape {
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  defaultActionUrl?: string;
  buttons?: TemplateButtonShape[];
}

function TemplateButtonRow({
  buttons,
  isOutbound,
}: {
  buttons: TemplateButtonShape[];
  isOutbound: boolean;
}) {
  return (
    <div className="mt-2 flex flex-col gap-1">
      {buttons.map((btn, i) => {
        const label = btn.title || btn.url || btn.payload || 'Botão';
        const baseClass = `block rounded-md border px-3 py-1.5 text-center text-xs font-medium transition-colors ${
          isOutbound
            ? 'border-primary-foreground/30 bg-primary-foreground/10 hover:bg-primary-foreground/20'
            : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800'
        }`;
        if (btn.url) {
          return (
            <a key={i} href={btn.url} target="_blank" rel="noopener noreferrer" className={baseClass}>
              {label}
            </a>
          );
        }
        return (
          <span
            key={i}
            className={`${baseClass} cursor-default opacity-80`}
            title={btn.payload || btn.type || ''}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

function TemplateMessage({
  content,
  isOutbound,
}: {
  content: Record<string, any>;
  isOutbound: boolean;
}) {
  const tpl = (content?.template ?? {}) as {
    templateType?: string;
    text?: string;
    buttons?: TemplateButtonShape[];
    elements?: TemplateElementShape[];
  };
  const headerText = tpl.text || content?.text;
  const elements = tpl.elements ?? [];
  const buttons = tpl.buttons ?? [];

  return (
    <div className="space-y-2">
      {headerText && <MessageText text={headerText} isOutbound={isOutbound} />}

      {elements.map((el, i) => (
        <div
          key={i}
          className={`overflow-hidden rounded-lg border ${
            isOutbound
              ? 'border-primary-foreground/20 bg-primary-foreground/5'
              : 'border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800/60'
          }`}
        >
          {el.imageUrl && (
            <a
              href={el.defaultActionUrl || el.imageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block"
            >
              <img
                src={el.imageUrl}
                alt={el.title || 'Template'}
                className="max-h-48 w-full object-cover"
              />
            </a>
          )}
          {(el.title || el.subtitle) && (
            <div className="px-3 py-2">
              {el.title && <p className="text-sm font-medium">{el.title}</p>}
              {el.subtitle && (
                <p className="mt-0.5 text-xs opacity-75">{el.subtitle}</p>
              )}
            </div>
          )}
          {el.buttons && el.buttons.length > 0 && (
            <div className="px-3 pb-2">
              <TemplateButtonRow buttons={el.buttons} isOutbound={isOutbound} />
            </div>
          )}
        </div>
      ))}

      {buttons.length > 0 && <TemplateButtonRow buttons={buttons} isOutbound={isOutbound} />}

      {!headerText && elements.length === 0 && buttons.length === 0 && (
        <p className="text-sm italic opacity-70">[Template]</p>
      )}
    </div>
  );
}

function ContactAvatar({
  name,
  avatarUrl,
  size = 'md',
}: {
  name?: string | null;
  avatarUrl?: string | null;
  size?: 'sm' | 'md';
}) {
  const [failed, setFailed] = useState(false);
  const initials = (name || '??').slice(0, 2).toUpperCase();
  const dim = size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-10 w-10 text-sm';
  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={name || 'avatar'}
        onError={() => setFailed(true)}
        className={`${dim} shrink-0 rounded-full bg-zinc-200 object-cover dark:bg-zinc-700`}
      />
    );
  }
  return (
    <div
      className={`${dim} flex shrink-0 items-center justify-center rounded-full bg-zinc-200 font-semibold text-zinc-500 dark:bg-zinc-700 dark:text-zinc-400`}
    >
      {initials}
    </div>
  );
}

export function ChatPanel({
  conversation,
  onConversationUpdate,
  onToggleAgentLogs,
  agentLogsOpen,
}: ChatPanelProps) {
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);

  // Produtividade: marca esta conversa como "aberta na tela" enquanto o painel
  // estiver montado (inbox ou modal do card).
  useEffect(() => {
    setFocusedConversation(conversation.id);
    return () => {
      if (getFocusedConversation() === conversation.id) setFocusedConversation(null);
    };
  }, [conversation.id]);
  // Scroll container do histórico. Precisamos da ref pra (a) preservar a
  // posição de scroll ao carregar mensagens antigas (prepend no topo) e
  // (b) usar como root do IntersectionObserver da paginação.
  const scrollRef = useRef<HTMLDivElement>(null);
  // Sentinela no topo da lista — quando entra em viewport (usuário rolou até
  // o topo), dispara o carregamento das mensagens mais antigas.
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const { on, emit, onReconnect } = useSocket();
  const user = useAuthStore((s) => s.user);

  // Ref imperativo para o composer — o painel lateral de respostas rápidas
  // injeta a resposta escolhida no ChatInput sem precisar levantar estado.
  const composerRef = useRef<ChatInputHandle>(null);
  // Painel lateral direito "Respostas rápidas" (botão no cabeçalho).
  const [showQuickReplies, setShowQuickReplies] = useState(false);

  // Paginação "pra cima": mantemos SEMPRE a página 1 (as N mais recentes) e
  // vamos só aumentando o `limit`. Assim a query key continua estável
  // (['messages', id]) — todos os handlers de realtime que fazem setQueryData
  // continuam funcionando sem mudança — e um refetch (foco/reconnect) devolve
  // a janela inteira já carregada, sem perder as mensagens antigas.
  const PAGE_SIZE = 50;
  const limitRef = useRef(PAGE_SIZE);
  const totalRef = useRef(0);
  const loadingOlderRef = useRef(false);
  // Guarda scrollHeight/scrollTop ANTES do prepend pra restaurar a posição
  // depois que o React pinta as mensagens antigas no topo.
  const prevScrollRef = useRef<{ height: number; top: number } | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  // Reset ao trocar de conversa (defensivo — o ChatPanel também é remontado
  // via key prop, mas não custa garantir).
  useEffect(() => {
    limitRef.current = PAGE_SIZE;
    totalRef.current = 0;
    loadingOlderRef.current = false;
    prevScrollRef.current = null;
    setIsLoadingOlder(false);
  }, [conversation.id]);

  const { data, isLoading } = useQuery({
    queryKey: ['messages', conversation.id],
    // Página 1 sempre; o limite cresce conforme o operador rola pro passado.
    queryFn: () => inboxService.getMessages(conversation.id, 1, limitRef.current),
    // Defenses against socket gaps: refetch when the tab regains focus
    // and on browser-level reconnect. Realtime is the happy path; these
    // catch the case where a `message:new` was missed.
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 5000,
  });

  const messages = data?.messages || [];
  const total = data?.pagination?.total ?? messages.length;
  const hasMore = messages.length < total;

  // Mantém o total conhecido num ref pra lógica do loader (sem re-render).
  useEffect(() => {
    if (data?.pagination?.total != null) totalRef.current = data.pagination.total;
  }, [data?.pagination?.total]);

  // Carrega as PAGE_SIZE mensagens imediatamente anteriores às já carregadas.
  // Aumenta o limite e refaz a página 1 — o backend devolve as `limit` mais
  // recentes, então a janela cresce pra trás. A posição de scroll é
  // preservada no useLayoutEffect abaixo.
  const loadOlder = useCallback(async () => {
    if (loadingOlderRef.current) return;
    if (limitRef.current >= totalRef.current) return;
    loadingOlderRef.current = true;
    setIsLoadingOlder(true);
    const el = scrollRef.current;
    prevScrollRef.current = el
      ? { height: el.scrollHeight, top: el.scrollTop }
      : null;
    limitRef.current += PAGE_SIZE;
    try {
      await queryClient.refetchQueries({
        queryKey: ['messages', conversation.id],
        exact: true,
      });
    } catch {
      // Reverte o limite pra não entrar em loop de retry com a sentinela
      // ainda visível; a próxima rolagem tenta de novo.
      limitRef.current = Math.max(PAGE_SIZE, limitRef.current - PAGE_SIZE);
      prevScrollRef.current = null;
    } finally {
      setIsLoadingOlder(false);
      loadingOlderRef.current = false;
    }
  }, [conversation.id, queryClient]);

  // Observer na sentinela do topo: dispara loadOlder quando ela aparece.
  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = topSentinelRef.current;
    if (!root || !sentinel || !hasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadOlder();
      },
      { root, rootMargin: '150px 0px 0px 0px', threshold: 0 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [hasMore, loadOlder]);

  useEffect(() => {
    emit('join:conversation', { conversationId: conversation.id });
    return () => {
      emit('leave:conversation', { conversationId: conversation.id });
    };
  }, [conversation.id, emit]);

  // Merge de uma mensagem no cache da conversa. Usado tanto pelo socket
  // (message:new) quanto pela resposta do POST /messages — assim a mensagem
  // enviada aparece na hora mesmo se o websocket estiver caído. Dedup por
  // id/externalId garante que receber pelos dois caminhos não duplica.
  const mergeMessage = useCallback(
    (msg: Message) => {
      // Merge into the current cache. If there's no cache yet (initial
      // fetch still in flight, or cache evicted) we DON'T discard the
      // event — we invalidate so the refetch picks the new message up.
      const existingCache = queryClient.getQueryData<{ messages: Message[] }>([
        'messages',
        conversation.id,
      ]);
      if (!existingCache) {
        queryClient.invalidateQueries({
          queryKey: ['messages', conversation.id],
        });
        return;
      }
      queryClient.setQueryData<{ messages: Message[] }>(
        ['messages', conversation.id],
        (prev) => {
          if (!prev) return prev;
          const existing = prev.messages || [];
          // Dedup by id (authoritative) or by externalId when present.
          const match = existing.findIndex(
            (m) =>
              m.id === msg.id ||
              (msg.externalId && m.externalId && m.externalId === msg.externalId),
          );
          if (match !== -1) {
            const merged = [...existing];
            merged[match] = { ...existing[match], ...msg };
            return { ...prev, messages: merged };
          }
          return { ...prev, messages: [...existing, msg] };
        },
      );
    },
    [conversation.id, queryClient],
  );

  useEffect(() => {
    const unsubNew = on('message:new', (payload: any) => {
      const msg = payload.message;
      if (!msg) return;
      const convId = payload.conversationId ?? msg.conversationId;
      if (convId !== conversation.id) return;
      mergeMessage(msg);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    });
    const unsubStatus = on('message:status', (payload: any) => {
      if (payload.conversationId !== conversation.id) return;
      const ids: string[] = payload.messageIds ?? (payload.messageId ? [payload.messageId] : []);
      if (ids.length === 0) return;
      queryClient.setQueryData<{ messages: Message[] } | undefined>(
        ['messages', conversation.id],
        (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) =>
              ids.includes(m.id) ? { ...m, status: payload.status } : m,
            ),
          };
        },
      );
    });
    // Reconnect: any messages that arrived during the offline window are
    // gone from this client's perspective (socket misses events while
    // disconnected). Refetch the open conversation's messages on every
    // reconnect, plus the conversation list, so the user comes back to a
    // correct view without having to F5.
    const unsubReconnect = onReconnect(() => {
      queryClient.invalidateQueries({
        queryKey: ['messages', conversation.id],
      });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    });
    // Watchdog/admin revogou uma mensagem — pinta a bolha como "deletada"
    // pra todo mundo que tá com a conversa aberta, sem refresh.
    const unsubRevoked = on('message:revoked', (payload: any) => {
      if (payload?.conversationId !== conversation.id) return;
      if (!payload?.messageId) return;
      queryClient.setQueryData<{ messages: Message[] } | undefined>(
        ['messages', conversation.id],
        (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) =>
              m.id === payload.messageId
                ? {
                    ...m,
                    revokedAt: payload.revokedAt,
                    revokedBy: payload.revokedBy,
                    revokeSucceededRemote: payload.succeededRemote,
                  }
                : m,
            ),
          };
        },
      );
    });
    return () => {
      unsubNew?.();
      unsubStatus?.();
      unsubReconnect?.();
      unsubRevoked?.();
    };
  }, [conversation.id, on, onReconnect, queryClient, mergeMessage]);

  const handleRevoke = useCallback(
    async (msg: Message) => {
      // Mercado Livre é marketplace (pergunta→resposta): não dá pra retratar
      // uma resposta publicada, então o excluir é sempre local (só no inbox).
      const isMarketplace = conversation.channel.type === 'MERCADO_LIVRE';
      const ok = window.confirm(
        isMarketplace
          ? 'Excluir essa mensagem do inbox? No Mercado Livre não é possível ' +
              'retratar uma resposta publicada — ela some apenas aqui no Kortia CRM.'
          : 'Deletar essa mensagem pra todos? ' +
              'Em WhatsApp via Zappfy a mensagem some no app do cliente. ' +
              'Em WhatsApp Cloud API e Instagram, ela some apenas no Kortia CRM ' +
              '(limitação da Meta — o cliente continua vendo no app dele).',
      );
      if (!ok) return;
      try {
        const result = await inboxService.revokeMessage(msg.id);
        if (isMarketplace) {
          toast.success('Mensagem excluída do inbox');
        } else if (result.succeededRemote) {
          toast.success('Mensagem deletada pra todos');
        } else {
          toast.warning(
            'Mensagem deletada só no Kortia CRM. ' +
              'O cliente ainda vê a mensagem no app dele (limitação do canal).',
          );
        }
        // Otimista: marca local enquanto o realtime não chega
        queryClient.setQueryData<{ messages: Message[] } | undefined>(
          ['messages', conversation.id],
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === msg.id
                  ? {
                      ...m,
                      revokedAt: result.revokedAt,
                      revokedBy: result.revokedBy,
                      revokeSucceededRemote: result.succeededRemote,
                    }
                  : m,
              ),
            };
          },
        );
      } catch (err: any) {
        toast.error(
          err?.response?.data?.message ||
            err?.message ||
            'Erro ao deletar mensagem',
        );
      }
    },
    [conversation.id, queryClient],
  );

  const handleResend = useCallback(
    async (msg: Message) => {
      // Otimista: volta a bolha pra "enviando…" (QUEUED) na hora. O realtime
      // (message:status) confirma SENT/FAILED depois do worker.
      queryClient.setQueryData<{ messages: Message[] } | undefined>(
        ['messages', conversation.id],
        (prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((m) =>
                  m.id === msg.id
                    ? { ...m, status: 'QUEUED', failedReason: null }
                    : m,
                ),
              }
            : prev,
      );
      try {
        await inboxService.resendMessage(msg.id);
        toast.success('Mensagem recolocada na fila de envio');
      } catch (err: any) {
        // Reverte o otimismo se o backend recusou (ex.: fora da janela 24h a
        // mensagem volta a falhar — mas aqui é erro de aceite do reenvio).
        queryClient.setQueryData<{ messages: Message[] } | undefined>(
          ['messages', conversation.id],
          (prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === msg.id
                      ? { ...m, status: 'FAILED', failedReason: msg.failedReason }
                      : m,
                  ),
                }
              : prev,
        );
        toast.error(
          err?.response?.data?.message ||
            err?.message ||
            'Erro ao reenviar mensagem',
        );
      }
    },
    [conversation.id, queryClient],
  );

  // Auto-scroll pro fim SÓ quando chega mensagem nova no rodapé (ou no load
  // inicial) — detectado pela mudança do id da ÚLTIMA mensagem. Ao carregar
  // histórico antigo (prepend no topo) o último id não muda, então a tela
  // não pula pro fim.
  const lastMessageId = messages.length ? messages[messages.length - 1].id : null;
  useEffect(() => {
    if (loadingOlderRef.current) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageId]);

  // Preserva a posição de scroll após o prepend de mensagens antigas: mantém
  // o mesmo conteúdo sob os olhos do usuário em vez de saltar. Roda antes da
  // pintura (useLayoutEffect) pra não piscar.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const saved = prevScrollRef.current;
    if (el && saved) {
      el.scrollTop = el.scrollHeight - saved.height + saved.top;
      prevScrollRef.current = null;
    }
  }, [messages.length]);

  // Reply state — quando setado, próxima msg enviada vai com replyToMessageId
  // e a UI mostra a barra "respondendo a..." acima do input. Reseta ao
  // trocar de conversa (via key prop do ChatPanel) ou ao mandar a msg.
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  const startReply = useCallback((message: Message) => {
    setReplyingTo(message);
  }, []);
  const cancelReply = useCallback(() => setReplyingTo(null), []);

  const handleSend = async (text: string) => {
    const replyToMessageId = replyingTo?.id;
    try {
      // Insere a mensagem no cache com a resposta do POST — não dependemos
      // só do message:new via socket pra mostrar a própria mensagem (se o
      // socket estiver caído, ela apareceria só no próximo refetch).
      const sent = await inboxService.sendMessage({
        conversationId: conversation.id,
        type: 'TEXT',
        content: { text },
        replyToMessageId,
      });
      if (sent?.id) mergeMessage(sent);
      setReplyingTo(null);
    } catch (err) {
      // Fallback: if send fails before the socket event arrives, force a refresh.
      queryClient.invalidateQueries({ queryKey: ['messages', conversation.id] });
      throw err;
    }
  };

  const handleSendAudio = async (blob: Blob) => {
    try {
      const sent = await inboxService.sendAudioMessage(conversation.id, blob);
      if (sent?.id) mergeMessage(sent);
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ['messages', conversation.id] });
      throw err;
    }
  };

  const handleSendFile = async (file: File, caption?: string, isFirst?: boolean) => {
    // Respondendo a uma mensagem: o 1º arquivo vai citado (igual ao WhatsApp).
    const replyToMessageId = isFirst ? replyingTo?.id : undefined;
    try {
      const sent = await inboxService.sendMediaMessage(conversation.id, file, caption, replyToMessageId);
      if (sent?.id) mergeMessage(sent);
      if (isFirst && replyToMessageId) setReplyingTo(null);
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ['messages', conversation.id] });
      throw err;
    }
  };

  // Resposta rápida COM anexo: a mídia já está no storage (foi subida no
  // cadastro), então envia direto por URL — sem re-upload. O texto vira
  // legenda do primeiro anexo.
  // Normaliza o tipo do anexo p/ o enum aceito pelo backend
  // (TEXT/IMAGE/AUDIO/VIDEO/DOCUMENT). Cobre anexos antigos salvos com o
  // valor minúsculo ("image") ou com o MIME ("image/png").
  const normalizeMediaType = (media: {
    type?: string;
    mimeType?: string;
    url?: string;
    fileName?: string;
  }): 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' => {
    const t = String(media.type ?? '').trim().toUpperCase();
    if (t === 'IMAGE' || t === 'VIDEO' || t === 'AUDIO' || t === 'DOCUMENT') {
      return t;
    }
    const mime = String(media.mimeType ?? media.type ?? '').toLowerCase();
    if (mime.startsWith('image/')) return 'IMAGE';
    if (mime.startsWith('video/')) return 'VIDEO';
    if (mime.startsWith('audio/')) return 'AUDIO';
    // Último recurso: extensão do arquivo/URL. Cobre anexos antigos sem
    // mimeType e com `type` inválido (senão iriam como DOCUMENT e o WhatsApp
    // rejeita uma imagem enviada como documento).
    const ext = (media.fileName || media.url || '')
      .toLowerCase()
      .split('?')[0]
      .match(/\.([a-z0-9]+)$/)?.[1];
    if (ext) {
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif'].includes(ext))
        return 'IMAGE';
      if (['mp4', 'mov', '3gp', 'webm', 'mkv', 'avi', 'm4v'].includes(ext))
        return 'VIDEO';
      if (['mp3', 'ogg', 'oga', 'm4a', 'wav', 'aac', 'amr', 'opus'].includes(ext))
        return 'AUDIO';
    }
    return 'DOCUMENT';
  };

  const handleSendQuickReplyMedia = async (
    media: { url: string; type: string; mimeType?: string; fileName?: string },
    caption?: string,
  ) => {
    try {
      // mimeType efetivo: usa o do anexo; se vazio mas o `type` for um MIME
      // ("image/png"), aproveita ele.
      const effMime =
        media.mimeType ||
        (String(media.type ?? '').includes('/') ? media.type : undefined);
      const sent = await inboxService.sendMessage({
        conversationId: conversation.id,
        type: normalizeMediaType(media),
        content: {
          mediaUrl: media.url,
          ...(effMime ? { mimeType: effMime } : {}),
          ...(media.fileName ? { fileName: media.fileName } : {}),
          ...(caption ? { caption } : {}),
        },
      });
      if (sent?.id) mergeMessage(sent);
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ['messages', conversation.id] });
      throw err;
    }
  };

  // Envio DIRETO de uma resposta rápida ao cliente (botão ao lado da resposta),
  // sem passar pela caixa de digitação. Com anexo(s): o texto vira legenda do
  // 1º anexo. Sem anexo: envia como mensagem de texto.
  const handleSendQuickReplyDirect = async (reply: QuickReply) => {
    const rendered = renderQuickReplyVars(reply.content, {
      contactName: conversation.isGroup ? null : conversation.contact?.name,
      agentName: user?.name,
    });
    const atts = reply.attachments ?? [];
    try {
      if (atts.length > 0) {
        for (let i = 0; i < atts.length; i++) {
          await handleSendQuickReplyMedia(
            atts[i],
            i === 0 ? rendered || undefined : undefined,
          );
        }
      } else if (rendered.trim()) {
        const sent = await inboxService.sendMessage({
          conversationId: conversation.id,
          type: 'TEXT',
          content: { text: rendered },
        });
        if (sent?.id) mergeMessage(sent);
      } else {
        return;
      }
      toast.success('Resposta enviada');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Erro ao enviar a resposta',
      );
    }
  };

  // Envia os anexos "carregados" na caixa (via clique numa resposta rápida),
  // com o texto atual como legenda do 1º anexo. Erros sobem pra caixa tratar.
  const handleSendStagedMedia = async (
    atts: QuickReplyAttachment[],
    caption?: string,
  ) => {
    for (let i = 0; i < atts.length; i++) {
      await handleSendQuickReplyMedia(
        atts[i],
        i === 0 ? caption || undefined : undefined,
      );
    }
  };

  // Hora embaixo de cada bolha. Se a msg não for de hoje, prefixa com
  // a data curta ("DD/MM 16:58") pra não precisar caçar o separador
  // rolando o histórico inteiro.
  const formatTime = (date: string) => {
    const d = new Date(date);
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (isToday) return time;
    const showYear = d.getFullYear() !== now.getFullYear();
    const datePart = d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      ...(showYear ? { year: '2-digit' } : {}),
    });
    return `${datePart} ${time}`;
  };

  // Separador de data no estilo WhatsApp: agrupa mensagens por dia.
  // "Hoje" / "Ontem" / dia da semana (últimos 7 dias) / "25 de maio" /
  // "25/05/2024" quando o ano é diferente.
  const formatDateSeparator = (date: string) => {
    const d = new Date(date);
    const startOfDay = (x: Date) =>
      new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const now = new Date();
    const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
    if (dayDiff === 0) return 'Hoje';
    if (dayDiff === 1) return 'Ontem';
    if (dayDiff > 1 && dayDiff < 7) {
      const w = d.toLocaleDateString('pt-BR', { weekday: 'long' });
      return w.charAt(0).toUpperCase() + w.slice(1);
    }
    if (d.getFullYear() === now.getFullYear()) {
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' });
    }
    return d.toLocaleDateString('pt-BR');
  };

  return (
    // Linha: coluna do chat + (opcional) painel lateral de respostas rápidas.
    <div className="flex min-h-0 min-w-0 flex-1">
    {/* min-h-0 é load-bearing: sem ele, o scroll-container interno cresce
        pelo conteúdo (default min-height de flex children) e empurra o
        ChatInput pra fora do painel — quebra dramaticamente quando o pai
        é um modal com altura fixa. */}
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ConversationHeader
        conversation={conversation}
        onUpdate={onConversationUpdate}
        onToggleAgentLogs={onToggleAgentLogs}
        agentLogsOpen={agentLogsOpen}
        onToggleQuickReplies={() => setShowQuickReplies((v) => !v)}
        quickRepliesOpen={showQuickReplies}
      />

      <PendingActionsList conversationId={conversation.id} />

      <EngagementWindowBanner
        channelType={conversation.channel.type}
        messages={messages}
        conversationId={conversation.id}
        contactName={conversation.contact?.name}
      />

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto bg-zinc-50 p-4 dark:bg-zinc-900/50">
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-400">
            Nenhuma mensagem ainda
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-2">
            {/* Sentinela + loader da paginação pra cima. A sentinela fica no
                topo da lista; ao alcançá-la, carregamos as mensagens
                anteriores. Sem mais nada pra carregar, some. */}
            {hasMore && <div ref={topSentinelRef} className="h-px w-full" />}
            {isLoadingOlder && (
              <div className="flex justify-center py-2">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              </div>
            )}
            {(() => {
              const reactionMap = new Map<string, string[]>();
              for (const msg of messages) {
                if (msg.type === 'REACTION' && msg.content?.reaction) {
                  const targetId = msg.content.reaction.targetMessageId;
                  if (targetId) {
                    const existing = reactionMap.get(targetId) || [];
                    existing.push(msg.content.reaction.emoji);
                    reactionMap.set(targetId, existing);
                  }
                }
              }
              const visibleMessages = messages.filter((m) => m.type !== 'REACTION');
              let lastDateKey = '';
              return visibleMessages.map((msg) => {
                const isOutbound = msg.direction === 'OUTBOUND';
                const StatusIcon = statusIcons[msg.status] || Clock;
                const reactions = reactionMap.get(msg.externalId || '') || [];
                const isRevoked = !!msg.revokedAt;
                const msgDate = new Date(msg.createdAt);
                const dateKey = `${msgDate.getFullYear()}-${msgDate.getMonth()}-${msgDate.getDate()}`;
                const showDateSeparator = dateKey !== lastDateKey;
                lastDateKey = dateKey;
                // Nota interna da equipe (type SYSTEM): nunca é enviada ao
                // cliente — renderiza centralizada, em destaque, sem bolha.
                if (msg.type === 'SYSTEM') {
                  return (
                    <Fragment key={msg.id}>
                      {showDateSeparator && (
                        <div className="flex justify-center pb-1 pt-3 first:pt-0">
                          <span className="rounded-full bg-zinc-200/80 px-3 py-1 text-[11px] font-medium text-zinc-600 shadow-sm dark:bg-zinc-800 dark:text-zinc-300">
                            {formatDateSeparator(msg.createdAt)}
                          </span>
                        </div>
                      )}
                      <div id={`msg-${msg.id}`} className="flex justify-center py-1">
                        <div className="w-full max-w-[85%] rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
                          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                            <StickyNote className="h-3.5 w-3.5" />
                            Nota interna · não enviada ao cliente
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed">
                            {msg.content?.text ?? ''}
                          </p>
                          <div className="mt-1 text-right text-[10px] text-amber-700/70 dark:text-amber-300/70">
                            {new Date(msg.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    </Fragment>
                  );
                }
                return (
                  <Fragment key={msg.id}>
                  {showDateSeparator && (
                    <div className="flex justify-center pb-1 pt-3 first:pt-0">
                      <span className="rounded-full bg-zinc-200/80 px-3 py-1 text-[11px] font-medium text-zinc-600 shadow-sm dark:bg-zinc-800 dark:text-zinc-300">
                        {formatDateSeparator(msg.createdAt)}
                      </span>
                    </div>
                  )}
                  <div
                    id={`msg-${msg.id}`}
                    className={`group flex items-end gap-2 ${isOutbound ? 'justify-end' : 'justify-start'}`}
                  >
                    {/* Botão "Responder" no hover. Aparece do lado de
                        FORA da bolha — esquerda quando outbound (msg
                        nossa, espaço à direita da bolha), direita quando
                        inbound (msg do cliente, espaço à esquerda).
                        Reactions e bolhas curtas mantêm o botão visível.
                        Mensagens já revogadas não mostram ações. */}
                    {isOutbound && !isRevoked && (
                      <div className="flex items-center gap-1 self-center opacity-0 transition-opacity group-hover:opacity-100">
                        {msg.status === 'FAILED' && (
                          <button
                            type="button"
                            onClick={() => handleResend(msg)}
                            className="rounded-full bg-white p-1.5 text-red-500 shadow-sm ring-1 ring-red-200 hover:bg-red-50 hover:text-red-700 dark:bg-zinc-800 dark:ring-red-900/50 dark:hover:bg-red-900/20"
                            title="Reenviar mensagem (voltou a falha — recoloca na fila)"
                            aria-label="Reenviar esta mensagem"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startReply(msg)}
                          className="rounded-full bg-white p-1.5 text-zinc-400 shadow-sm ring-1 ring-zinc-200 hover:text-zinc-700 dark:bg-zinc-800 dark:ring-zinc-700 dark:hover:text-zinc-100"
                          title="Responder"
                          aria-label="Responder esta mensagem"
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevoke(msg)}
                          className="rounded-full bg-white p-1.5 text-zinc-400 shadow-sm ring-1 ring-zinc-200 hover:text-red-600 dark:bg-zinc-800 dark:ring-zinc-700 dark:hover:text-red-400"
                          title={
                            conversation.channel.type === 'MERCADO_LIVRE'
                              ? 'Excluir do inbox'
                              : 'Deletar pra todos'
                          }
                          aria-label={
                            conversation.channel.type === 'MERCADO_LIVRE'
                              ? 'Excluir mensagem do inbox'
                              : 'Deletar mensagem pra todos'
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {!isOutbound && (
                      <ContactAvatar
                        size="sm"
                        name={
                          conversation.isGroup && msg.senderName
                            ? msg.senderName
                            : conversation.contact.name
                        }
                        avatarUrl={
                          conversation.isGroup ? null : conversation.contact.avatarUrl
                        }
                      />
                    )}
                    <div className="relative max-w-[75%]">
                      {conversation.isGroup && !isOutbound && msg.senderName && (
                        <p className="mb-0.5 ml-1 text-xs font-semibold text-primary">
                          {msg.senderName}
                        </p>
                      )}
                      {isOutbound && (msg.sender?.name || (msg.senderId && msg.senderId === user?.id && user?.name)) && (
                        <p className="mb-0.5 mr-1 text-right text-xs font-semibold text-primary">
                          {msg.sender?.name || user?.name}
                        </p>
                      )}
                      {msg.metadata?.replyTo?.story && (
                        <StoryReplyCard
                          story={msg.metadata.replyTo.story}
                          isOutbound={isOutbound}
                        />
                      )}
                      {msg.metadata?.replyTo?.ad && (
                        <div
                          className={`mb-1 rounded-xl border px-3 py-2 text-xs ${
                            isOutbound
                              ? 'border-primary/40 bg-primary/10 text-primary-foreground/80'
                              : 'border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400'
                          }`}
                        >
                          <p className="text-[10px] uppercase tracking-wider opacity-70">
                            Respondeu ao anúncio
                          </p>
                          {msg.metadata.replyTo.ad.title && (
                            <p className="mt-0.5 font-medium">
                              {msg.metadata.replyTo.ad.title}
                            </p>
                          )}
                        </div>
                      )}
                      {/* Quote box: aparece quando a msg respondeu outra
                          mensagem (reply nativo do WhatsApp/Cloud API ou
                          fallback do Instagram que persistimos via
                          metadata.replyTo). Click scrolla até a msg
                          original quando a temos no histórico carregado. */}
                      {msg.metadata?.replyTo &&
                        (msg.metadata.replyTo.previewText ||
                          msg.metadata.replyTo.senderName) && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetId = msg.metadata?.replyTo?.messageId;
                              if (!targetId) return;
                              const el = document.getElementById(
                                `msg-${targetId}`,
                              );
                              if (el) {
                                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                el.classList.add('ring-2', 'ring-primary');
                                setTimeout(
                                  () =>
                                    el.classList.remove('ring-2', 'ring-primary'),
                                  1500,
                                );
                              }
                            }}
                            className={`mb-1 block w-full rounded-md border-l-2 border-primary px-2 py-1 text-left text-xs ${
                              isOutbound
                                ? 'bg-primary/10 text-primary-foreground/80'
                                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800/70 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {msg.metadata.replyTo.senderName && (
                              <p className="text-[10px] font-semibold opacity-80">
                                {msg.metadata.replyTo.senderName}
                              </p>
                            )}
                            {msg.metadata.replyTo.previewText && (
                              <p className="mt-0.5 truncate">
                                {msg.metadata.replyTo.previewText}
                              </p>
                            )}
                          </button>
                        )}
                      {msg.metadata?.mlExternalAnswer && (
                        <p className="mb-1 inline-flex w-fit items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
                          Respondida no Mercado Livre
                        </p>
                      )}
                      {isRevoked ? (
                        <div
                          className={`flex items-center gap-2 rounded-2xl border border-dashed px-4 py-2.5 italic ${
                            isOutbound
                              ? 'rounded-br-md border-primary/40 bg-primary/5 text-primary/70'
                              : 'rounded-bl-md border-zinc-300 bg-zinc-50 text-zinc-400 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-500'
                          }`}
                          title={
                            msg.revokeSucceededRemote
                              ? 'Mensagem deletada pra todos (provider confirmou).'
                              : 'Deletada apenas no Kortia CRM — o cliente ainda pode estar vendo no app dele.'
                          }
                        >
                          <Ban className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-sm">
                            Mensagem deletada
                            {msg.revokeSucceededRemote === false ? ' (só aqui)' : ''}
                          </span>
                          <span className="ml-auto text-[10px] opacity-70">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>
                      ) : msg.type === 'AUDIO' ? (
                        <>
                          <AudioMessagePlayer
                            message={msg}
                            isOutbound={isOutbound}
                            onTranscribed={() => {
                              queryClient.invalidateQueries({ queryKey: ['messages', conversation.id] });
                            }}
                          />
                          <div
                            className={`mt-1 flex items-center gap-1 px-1 text-[10px] ${
                              isOutbound ? 'justify-end text-zinc-400' : 'text-zinc-400'
                            }`}
                          >
                            <span>{formatTime(msg.createdAt)}</span>
                            {isOutbound && (
                              <span title={statusTooltip(msg.status, msg.failedReason)}>
                                <StatusIcon
                                  className={`h-3 w-3 ${
                                    msg.status === 'FAILED'
                                      ? 'text-red-500'
                                      : msg.status === 'READ'
                                        ? 'text-primary'
                                        : ''
                                  }`}
                                />
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <div
                          className={`rounded-2xl px-4 py-2.5 ${
                            isOutbound
                              ? 'rounded-br-md bg-primary text-primary-foreground'
                              : 'rounded-bl-md bg-white shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                          }`}
                        >
                          {msg.type === 'TEXT' ? (
                            <MessageText
                              text={msg.content?.text || ''}
                              isOutbound={isOutbound}
                            />
                          ) : msg.type === 'IMAGE' ? (
                            <MediaImage message={msg} isOutbound={isOutbound} />
                          ) : msg.type === 'VIDEO' ? (
                            <MediaVideo message={msg} isOutbound={isOutbound} />
                          ) : msg.type === 'DOCUMENT' ? (
                            <MediaDocument message={msg} isOutbound={isOutbound} />
                          ) : msg.type === 'STICKER' ? (
                            <MediaSticker message={msg} isOutbound={isOutbound} />
                          ) : msg.type === 'LOCATION' ? (
                            <MediaLocation message={msg} isOutbound={isOutbound} />
                          ) : msg.type === 'TEMPLATE' ? (
                            <TemplateMessage content={msg.content} isOutbound={isOutbound} />
                          ) : buttonReplyText(msg) ? (
                            <ButtonReply text={buttonReplyText(msg)!} />
                          ) : (
                            <p className="text-sm italic opacity-70">[{msg.type}]</p>
                          )}
                          <div
                            className={`mt-1 flex items-center gap-1 text-[10px] ${
                              isOutbound ? 'justify-end opacity-70' : 'text-zinc-400'
                            }`}
                          >
                            <span>{formatTime(msg.createdAt)}</span>
                            {isOutbound && (
                              <span title={statusTooltip(msg.status, msg.failedReason)}>
                                <StatusIcon
                                  className={`h-3 w-3 ${
                                    msg.status === 'FAILED'
                                      ? 'text-red-300'
                                      : msg.status === 'READ'
                                        ? 'text-blue-300'
                                        : ''
                                  }`}
                                />
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                      {reactions.length > 0 && (
                        <div className={`absolute -bottom-2 ${isOutbound ? 'right-2' : 'left-2'} flex gap-0.5`}>
                          <span className="rounded-full bg-white px-1.5 py-0.5 text-xs shadow-sm ring-1 ring-zinc-200/80 dark:bg-zinc-800 dark:ring-zinc-700">
                            {[...new Set(reactions)].join('')}
                            {reactions.length > 1 && (
                              <span className="ml-0.5 text-[10px] text-zinc-400">{reactions.length}</span>
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                    {!isOutbound && (
                      <button
                        type="button"
                        onClick={() => startReply(msg)}
                        className="self-center rounded-full bg-white p-1.5 text-zinc-400 opacity-0 shadow-sm ring-1 ring-zinc-200 transition-opacity hover:text-zinc-700 group-hover:opacity-100 dark:bg-zinc-800 dark:ring-zinc-700 dark:hover:text-zinc-100"
                        title="Responder"
                        aria-label="Responder esta mensagem"
                      >
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  </Fragment>
                );
              });
            })()}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {replyingTo && (
        <ReplyPreviewBar message={replyingTo} onCancel={cancelReply} />
      )}
      <ChatInput
        ref={composerRef}
        onSend={handleSend}
        onSendAudio={handleSendAudio}
        onSendFile={handleSendFile}
        disabled={conversation.status === 'CLOSED'}
        contactName={conversation.isGroup ? null : conversation.contact?.name}
        agentName={user?.name}
        onSendStagedMedia={handleSendStagedMedia}
      />
    </div>

      {showQuickReplies && (
        <QuickRepliesPanel
          contactName={conversation.isGroup ? null : conversation.contact?.name}
          agentName={user?.name}
          onPick={(r) => composerRef.current?.applyQuickReply(r)}
          onSendDirect={handleSendQuickReplyDirect}
          onClose={() => setShowQuickReplies(false)}
        />
      )}
    </div>
  );
}

/**
 * Barra fina logo acima do ChatInput mostrando que estamos compondo uma
 * resposta a uma mensagem específica. X cancela. Replica o visual do
 * WhatsApp Web — borda colorida à esquerda + sender + preview truncado.
 */
function ReplyPreviewBar({
  message,
  onCancel,
}: {
  message: Message;
  onCancel: () => void;
}) {
  const sender =
    message.direction === 'OUTBOUND'
      ? message.sender?.name || 'Você'
      : (message.senderName ?? 'Cliente');
  const c = (message.content ?? {}) as Record<string, any>;
  const preview =
    (typeof c.text === 'string' && c.text) ||
    (typeof c.caption === 'string' && c.caption) ||
    `[${(message.type || 'mensagem').toLowerCase()}]`;
  return (
    <div className="flex items-center gap-2 border-t border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex-1 min-w-0 border-l-2 border-primary pl-2">
        <p className="text-xs font-medium text-primary">Respondendo {sender}</p>
        <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
          {preview}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        aria-label="Cancelar resposta"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * Painel lateral direito "Respostas rápidas". Abre pelo botão do cabeçalho.
 * Lista as respostas cadastradas (empresa + pessoais), com busca e agrupamento.
 * Clicar aplica a resposta no composer via `onPick` (ref imperativo do
 * ChatInput) — texto vai pra caixa (com variáveis já resolvidas) e anexos
 * são disparados direto pelo próprio ChatInput.
 */
function QuickRepliesPanel({
  contactName,
  agentName,
  onPick,
  onSendDirect,
  onClose,
}: {
  contactName?: string | null;
  agentName?: string | null;
  onPick: (reply: QuickReply) => void;
  onSendDirect: (reply: QuickReply) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const { data: replies = [], isLoading } = useQuery({
    queryKey: ['quick-replies'],
    queryFn: () => quickRepliesService.list(),
    staleTime: 30_000,
  });

  const term = q.trim().toLowerCase();
  const filtered = term
    ? replies.filter(
        (r) =>
          r.title.toLowerCase().includes(term) ||
          r.shortcut.toLowerCase().includes(term) ||
          r.content.toLowerCase().includes(term),
      )
    : replies;

  // Agrupa por TIPO (categoria livre). "Sem tipo" fica por último; dentro do
  // tipo, empresa antes de pessoal, depois por título.
  const SEM_TIPO = 'Sem tipo';
  const byCat = new Map<string, QuickReply[]>();
  for (const r of filtered) {
    const key = (r.category ?? '').trim() || SEM_TIPO;
    const arr = byCat.get(key) ?? [];
    arr.push(r);
    byCat.set(key, arr);
  }
  const groups = Array.from(byCat.keys())
    .sort((a, b) => {
      if (a === SEM_TIPO) return 1;
      if (b === SEM_TIPO) return -1;
      return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
    })
    .map((name) => ({
      key: name,
      rows: (byCat.get(name) ?? []).sort((a, b) => {
        const sa = a.userId ? 1 : 0;
        const sb = b.userId ? 1 : 0;
        if (sa !== sb) return sa - sb;
        return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
      }),
    }));

  const preview = (r: QuickReply) =>
    renderQuickReplyVars(r.content, { contactName, agentName }) ||
    (r.attachments?.length ? 'Anexo' : '');

  const Group = ({ label, items }: { label: string; items: QuickReply[] }) => {
    if (!items.length) return null;
    return (
      <div className="mb-2">
        <div className="flex items-center gap-1 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          <Tag className="h-3 w-3" /> {label}
          <span className="font-normal normal-case tracking-normal text-zinc-300 dark:text-zinc-600">
            · {items.length}
          </span>
        </div>
        {items.map((r) => (
          <div
            key={r.id}
            className="group flex items-stretch gap-1 pr-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            {/* Corpo clicável: insere o texto na caixa pra revisar/editar. */}
            <button
              type="button"
              onClick={() => onPick(r)}
              title="Inserir na caixa de mensagem"
              className="min-w-0 flex-1 py-2 pl-3 text-left"
            >
              {/* Linha 1: título (dominante) + selos + atalho discreto no fim. */}
              <span className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                  {r.title}
                </span>
                {r.attachments && r.attachments.length > 0 && (
                  <Paperclip className="h-3 w-3 shrink-0 text-zinc-400" />
                )}
                {r.userId && (
                  <span className="shrink-0 rounded bg-amber-100 px-1 text-[9px] font-medium uppercase tracking-wide text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                    Pessoal
                  </span>
                )}
                <code className="inline-block max-w-[6rem] shrink-0 truncate rounded bg-zinc-100 px-1 align-middle text-[10px] font-medium text-zinc-400 dark:bg-zinc-800">
                  /{r.shortcut}
                </code>
              </span>
              {/* Linha 2: prévia do conteúdo (início). */}
              <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                {preview(r)}
              </span>
            </button>
            {/* Botão de ENVIO DIRETO ao cliente (texto + anexos), sem caixa. */}
            <button
              type="button"
              onClick={() => onSendDirect(r)}
              title="Enviar direto para o cliente"
              className="my-1 flex w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-primary hover:text-primary-foreground"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  };

  return (
    <aside className="flex w-72 shrink-0 flex-col border-l border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
          <MessageSquareText className="h-4 w-4" /> Respostas rápidas
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          aria-label="Fechar respostas rápidas"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-zinc-200 p-2 dark:border-zinc-800">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar resposta ou /atalho"
            className="w-full rounded-md border border-zinc-200 bg-zinc-50 py-1.5 pl-7 pr-2 text-xs text-zinc-800 outline-none focus:border-primary dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {isLoading ? (
          <div className="px-3 py-6 text-center text-xs text-zinc-400">
            Carregando…
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-zinc-400">
            {replies.length === 0
              ? 'Nenhuma resposta cadastrada.'
              : 'Nenhuma resposta encontrada.'}
          </div>
        ) : (
          <>
            {groups.map((g) => (
              <Group key={g.key} label={g.key} items={g.rows} />
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

/**
 * Resposta por BOTÃO (WhatsApp Oficial): toque num botão de modelo
 * ({type:'button', button:{text}}) ou de mensagem interativa (button_reply /
 * list_reply). Mensagens antigas ficaram gravadas como INTERACTIVE com
 * "[button]" — o texto real está no payload cru.
 * Ex.: metadata.rawPayload.button.text = 'Já Comprei' → 'Já Comprei'
 */
function buttonReplyText(msg: { type?: string; content?: any; metadata?: any }): string | null {
  const raw = (msg as any)?.metadata?.rawPayload ?? {};
  const fromRaw = raw?.button?.text ?? raw?.interactive?.button_reply?.title ?? raw?.interactive?.list_reply?.title;
  if (typeof fromRaw === 'string' && fromRaw.trim()) return fromRaw.trim();
  if (msg.type !== 'INTERACTIVE') return null;
  const t = msg.content?.text;
  return typeof t === 'string' && t.trim() && !/^\[(button|interactive message|interactive)\]$/i.test(t.trim()) ? t.trim() : null;
}

function ButtonReply({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">botão</span>
      <span>{text}</span>
    </div>
  );
}
