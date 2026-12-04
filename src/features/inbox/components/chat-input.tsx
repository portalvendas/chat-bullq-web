'use client';

import {
  useState,
  useRef,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { Send, Paperclip, Mic, Trash2, Square, Loader2, X, FileText, Film } from 'lucide-react';
import { toast } from 'sonner';
import { useAudioRecorder } from '../hooks/use-audio-recorder';
import { useQuery } from '@tanstack/react-query';
import {
  quickRepliesService,
  renderQuickReplyVars,
  type QuickReply,
  type QuickReplyAttachment,
} from '@/features/quick-replies/services/quick-replies.service';

interface ChatInputProps {
  onSend: (text: string) => Promise<void>;
  onSendAudio?: (blob: Blob) => Promise<void>;
  /** Envia UM arquivo (a fila de vários chama em sequência, na ordem escolhida). */
  onSendFile?: (file: File, caption?: string, isFirst?: boolean) => Promise<void>;
  disabled?: boolean;
  /** Contexto p/ variáveis das respostas rápidas ({{cliente}}/{{vendedor}}). */
  contactName?: string | null;
  agentName?: string | null;
  /** Envia anexos (já no storage) que foram "carregados" de uma resposta
   *  rápida na caixa; o texto atual vira legenda do 1º anexo. */
  onSendStagedMedia?: (
    atts: QuickReplyAttachment[],
    caption?: string,
  ) => Promise<void> | void;
}

// Espelha o whitelist do backend (UploadsService.ALLOWED_MEDIA_MIME) — o
// accept é só UX; a validação real acontece no upload.
const FILE_ACCEPT = [
  'image/*',
  'video/*',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
].join(',');

/** Máximo de arquivos por envio (o WhatsApp aceita 30; 20 mantém o envio rápido). */
const MAX_FILES = 20;

interface StagedFile {
  id: string;
  file: File;
  /** URL local de prévia (só imagens). */
  preview: string | null;
}

export interface ChatInputHandle {
  applyQuickReply: (reply: QuickReply) => void;
}

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(
  function ChatInput(
    {
      onSend,
      onSendAudio,
      onSendFile,
      disabled,
      contactName,
      agentName,
      onSendStagedMedia,
    }: ChatInputProps,
    ref,
  ) {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSendingAudio, setIsSendingAudio] = useState(false);
  const [isSendingFile, setIsSendingFile] = useState(false);
  // Anexos "carregados" de uma resposta rápida, aguardando revisão/envio.
  const [pendingAtts, setPendingAtts] = useState<QuickReplyAttachment[]>([]);
  // Arquivos escolhidos (clipe, arrastar ou colar), aguardando revisão/envio.
  const [files, setFiles] = useState<StagedFile[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorder = useAudioRecorder();

  // ── Respostas rápidas ("/") ──────────────────────────────
  const [qrIndex, setQrIndex] = useState(0);
  const [qrDismissed, setQrDismissed] = useState(false);
  const { data: quickReplies = [] } = useQuery({
    queryKey: ['quick-replies'],
    queryFn: () => quickRepliesService.list(),
    staleTime: 60_000,
  });
  const qrQuery = text.startsWith('/') ? text.slice(1).toLowerCase() : null;
  const qrMatches = useMemo(() => {
    if (qrQuery === null || qrDismissed) return [];
    const q = qrQuery.trim();
    return quickReplies
      .filter(
        (r) =>
          q === '' ||
          r.shortcut.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const as = a.shortcut.toLowerCase().startsWith(q) ? 0 : 1;
        const bs = b.shortcut.toLowerCase().startsWith(q) ? 0 : 1;
        return as - bs;
      });
  }, [qrQuery, qrDismissed, quickReplies]);
  const qrOpen = qrMatches.length > 0;
  const qrActive = qrOpen ? Math.min(qrIndex, qrMatches.length - 1) : 0;

  const applyQuickReply = useCallback(
    (reply: QuickReply) => {
      // Sempre insere o texto (com variáveis resolvidas) no campo pra
      // revisar/editar antes de enviar. O envio direto — inclusive de
      // anexos — é feito pelo botão de envio ao lado de cada resposta.
      const rendered = renderQuickReplyVars(reply.content, {
        contactName,
        agentName,
      });
      setText(rendered);
      setPendingAtts(reply.attachments ?? []);
      setQrDismissed(true);
      setQrIndex(0);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(rendered.length, rendered.length);
          el.style.height = 'auto';
          el.style.height = Math.min(el.scrollHeight, 160) + 'px';
        }
      });
    },
    [contactName, agentName],
  );

  useImperativeHandle(ref, () => ({ applyQuickReply }), [applyQuickReply]);

  const onChangeText = (v: string) => {
    setText(v);
    if (!v.startsWith('/')) setQrDismissed(false);
    setQrIndex(0);
  };

  const handleSubmit = useCallback(async () => {
    const trimmed = text.trim();
    const hasAtts = pendingAtts.length > 0;
    // Vários arquivos: envia um por um, na ordem; o texto vira legenda do 1º.
    if (files.length > 0 && onSendFile) {
      if (isSending) return;
      setIsSending(true);
      setIsSendingFile(true);
      const fila = files;
      const falhas: string[] = [];
      setProgress({ done: 0, total: fila.length });
      try {
        for (let i = 0; i < fila.length; i++) {
          try {
            await onSendFile(fila[i].file, i === 0 ? trimmed || undefined : undefined, i === 0);
          } catch (err: any) {
            falhas.push(fila[i].file.name);
            toast.error(
              `${fila[i].file.name}: ${err?.response?.data?.message || err?.message || 'erro ao enviar'}`,
            );
          }
          setProgress({ done: i + 1, total: fila.length });
        }
        fila.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
        setFiles([]);
        setText('');
        if (textareaRef.current) textareaRef.current.style.height = 'auto';
        if (fila.length > 1 && !falhas.length) toast.success(`${fila.length} arquivos enviados`);
      } finally {
        setProgress(null);
        setIsSending(false);
        setIsSendingFile(false);
      }
      return;
    }
    // Precisa de texto OU de anexo carregado pra enviar.
    if ((!trimmed && !hasAtts) || isSending) return;
    setIsSending(true);
    try {
      if (hasAtts && onSendStagedMedia) {
        // Envia os anexos carregados (texto vira legenda do 1º) e limpa tudo.
        await onSendStagedMedia(pendingAtts, trimmed || undefined);
        setPendingAtts([]);
        setText('');
      } else if (trimmed) {
        await onSend(trimmed);
        setText('');
      }
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    } finally {
      setIsSending(false);
    }
  }, [text, isSending, onSend, pendingAtts, onSendStagedMedia, files, onSendFile]);

  /** Adiciona arquivos à fila (clipe, arrastar ou colar). */
  const addFiles = useCallback(
    (list: FileList | File[] | null | undefined) => {
      const arr = Array.from(list ?? []).filter((f) => f.size > 0);
      if (!arr.length || !onSendFile) return;
      setFiles((prev) => {
        const livre = MAX_FILES - prev.length;
        if (arr.length > livre) toast.error(`Máximo de ${MAX_FILES} arquivos por envio`);
        const novos = arr.slice(0, Math.max(0, livre)).map((file) => ({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
        }));
        return [...prev, ...novos];
      });
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [onSendFile],
  );

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const f = prev.find((x) => x.id === id);
      if (f?.preview) URL.revokeObjectURL(f.preview);
      return prev.filter((x) => x.id !== id);
    });
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (qrOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setQrIndex((i) => (i + 1) % qrMatches.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setQrIndex((i) => (i - 1 + qrMatches.length) % qrMatches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyQuickReply(qrMatches[qrActive]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setQrDismissed(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleInput = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  };

  const handleSendAudio = useCallback(async () => {
    if (!recorder.blob || !onSendAudio) return;
    setIsSendingAudio(true);
    try {
      await onSendAudio(recorder.blob);
      recorder.reset();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || err?.message || 'Erro ao enviar áudio',
      );
    } finally {
      setIsSendingAudio(false);
    }
  }, [recorder, onSendAudio]);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      addFiles(e.target.files);
      // Limpa o value pra permitir escolher o MESMO arquivo de novo —
      // sem isso o onChange não dispara na segunda escolha.
      e.target.value = '';
    },
    [addFiles],
  );

  const formatElapsed = (ms: number) => {
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (disabled) {
    return (
      <div className="border-t border-zinc-200 bg-zinc-50 px-4 py-3 text-center text-sm text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/50">
        Conversa encerrada — reabra para enviar mensagens
      </div>
    );
  }

  // RECORDING MODE: shows a big bar with a pulsing red dot and the timer.
  if (recorder.state === 'recording') {
    return (
      <div className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900/40 dark:bg-red-500/10">
          <button
            onClick={recorder.cancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/20"
            aria-label="Cancelar gravação"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <div className="flex flex-1 items-center gap-2 text-sm text-red-700 dark:text-red-300">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
            <span className="font-medium tabular-nums">{formatElapsed(recorder.elapsedMs)}</span>
            <span className="text-xs opacity-70">Gravando…</span>
          </div>
          <button
            onClick={recorder.stop}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500 text-white hover:bg-red-600"
            aria-label="Parar gravação"
          >
            <Square className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // PREVIEW MODE: the recording finished, user can listen/discard/send.
  if (recorder.state === 'stopped' && recorder.blob) {
    const audioSrc = URL.createObjectURL(recorder.blob);
    return (
      <div className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-900">
          <button
            onClick={recorder.cancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-red-500 dark:hover:bg-zinc-800"
            aria-label="Descartar áudio"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <audio
            controls
            src={audioSrc}
            className="h-9 flex-1 min-w-0"
          />
          <button
            onClick={handleSendAudio}
            disabled={isSendingAudio}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            aria-label="Enviar áudio"
          >
            {isSendingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Enviar
          </button>
        </div>
        {recorder.error && (
          <p className="mt-1 text-xs text-red-500">{recorder.error}</p>
        )}
      </div>
    );
  }

  // IDLE MODE: text input + mic button.
  const canRecord = !!onSendAudio;
  const hasPendingAtts = pendingAtts.length > 0;
  const hasFiles = files.length > 0;
  const showMic = canRecord && !text.trim() && !hasPendingAtts && !hasFiles;

  return (
    <div
      className={`relative border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950 ${
        dragging ? 'ring-2 ring-inset ring-primary' : ''
      }`}
      onDragOver={(e) => {
        if (!onSendFile || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragging(false);
      }}
      onDrop={(e) => {
        if (!onSendFile || !e.dataTransfer.files?.length) return;
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-primary/5 text-sm font-medium text-primary">
          Solte os arquivos para anexar
        </div>
      )}
      {qrOpen && (
        <div className="absolute bottom-full left-3 right-3 z-30 mb-2 max-h-64 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            Respostas rápidas
          </div>
          {qrMatches.map((r, i) => (
            <button
              key={r.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyQuickReply(r);
              }}
              onMouseEnter={() => setQrIndex(i)}
              className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left ${
                i === qrActive
                  ? 'bg-primary/10'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <code className="mt-0.5 shrink-0 rounded bg-zinc-100 px-1 text-[11px] font-medium text-primary dark:bg-zinc-800">
                /{r.shortcut}
              </code>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                  {r.title}
                  {r.attachments && r.attachments.length > 0 && (
                    <Paperclip className="h-3 w-3 shrink-0 text-zinc-400" />
                  )}
                </span>
                <span className="block truncate text-[11px] text-zinc-500">
                  {r.content || (r.attachments?.length ? 'Anexo' : '')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {hasFiles && (
        <div className="mb-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-500">
            <span>
              {progress
                ? `Enviando ${progress.done} de ${progress.total}…`
                : `${files.length} arquivo${files.length > 1 ? 's' : ''} · o texto digitado vira legenda do primeiro`}
            </span>
            {!progress && (
              <button
                type="button"
                onClick={() => {
                  files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
                  setFiles([]);
                }}
                className="text-zinc-400 hover:text-red-600"
              >
                Remover todos
              </button>
            )}
          </div>
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {files.map((f, i) => (
              <div
                key={f.id}
                className={`group relative h-16 w-16 overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-800 ${
                  progress && i < progress.done ? 'opacity-40' : ''
                }`}
                title={f.file.name}
              >
                {f.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.preview} alt={f.file.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 p-1 text-zinc-500">
                    {f.file.type.startsWith('video/') ? <Film className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                    <span className="w-full truncate text-center text-[9px]">{f.file.name}</span>
                  </div>
                )}
                {!progress && (
                  <button
                    type="button"
                    onClick={() => removeFile(f.id)}
                    className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                    aria-label={`Remover ${f.file.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {!progress && files.length < MAX_FILES && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-16 w-16 items-center justify-center rounded-md border border-dashed border-zinc-300 text-zinc-400 hover:border-primary hover:text-primary dark:border-zinc-600"
                aria-label="Adicionar mais arquivos"
              >
                <Paperclip className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}
      {hasPendingAtts && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {pendingAtts.map((a, i) => (
            <span
              key={`${a.url}-${i}`}
              className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 py-1 pl-2 pr-1 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
            >
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">{a.fileName || a.type}</span>
              <button
                type="button"
                onClick={() =>
                  setPendingAtts((prev) => prev.filter((_, idx) => idx !== i))
                }
                className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-600 dark:hover:bg-zinc-700"
                aria-label="Remover anexo"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept={FILE_ACCEPT}
          multiple
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={!onSendFile || isSendingFile}
          className="mb-1 rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-zinc-800"
          aria-label="Anexar arquivo"
        >
          {isSendingFile ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Paperclip className="h-5 w-5" />
          )}
        </button>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => onChangeText(e.target.value)}
          onKeyDown={handleKeyDown}
          onInput={handleInput}
          onPaste={(e) => {
            // Colar imagem/arquivo (Ctrl+V / Cmd+V) anexa em vez de colar texto.
            if (onSendFile && e.clipboardData?.files?.length) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          placeholder={hasFiles ? 'Legenda (opcional)…' : 'Digite uma mensagem...'}
          rows={1}
          className="max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-sm placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        {showMic ? (
          <button
            onClick={recorder.start}
            type="button"
            className="mb-1 rounded-lg bg-zinc-100 p-2.5 text-zinc-600 transition-colors hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            aria-label="Gravar áudio"
          >
            <Mic className="h-5 w-5" />
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={(!text.trim() && !hasPendingAtts && !hasFiles) || isSending}
            className="mb-1 rounded-lg bg-primary p-2.5 text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            aria-label="Enviar mensagem"
          >
            {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
          </button>
        )}
      </div>
      {recorder.error && (
        <p className="mt-1.5 text-xs text-red-500">{recorder.error}</p>
      )}
    </div>
  );
});
