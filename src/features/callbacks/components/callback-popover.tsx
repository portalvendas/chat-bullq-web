'use client';

/**
 * "Rechamada" — agenda quando voltar a falar com o lead e mostra as
 * rechamadas pendentes (concluir, remarcar, cancelar). Usado no cabeçalho da
 * conversa e no card do funil. Na hora agendada o vendedor recebe aviso fixo
 * no sino + push no navegador/celular.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlarmClock, BellRing, Check, ChevronDown, Loader2, X } from 'lucide-react';
import { callbacksService, quandoTxt, type LeadCallback } from '../services/callbacks.service';
import { enablePush, pushPermission } from '@/features/notifications/push';

/** Date → valor de <input type="datetime-local"> no fuso do navegador. */
function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function at(base: Date, addDays: number, h: number, m = 0): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Atalhos de horário (só os que ainda estão no futuro). */
function atalhos(now: Date): Array<{ label: string; date: Date }> {
  const emUmaHora = new Date(now.getTime() + 60 * 60_000);
  emUmaHora.setSeconds(0, 0);
  const list = [
    { label: 'Em 1 hora', date: emUmaHora },
    { label: 'Hoje 17h', date: at(now, 0, 17) },
    { label: 'Amanhã 9h', date: at(now, 1, 9) },
    { label: 'Amanhã 14h', date: at(now, 1, 14) },
    { label: 'Em 2 dias 9h', date: at(now, 2, 9) },
    { label: 'Em 1 semana 9h', date: at(now, 7, 9) },
  ];
  return list.filter((a) => a.date.getTime() > now.getTime() + 5 * 60_000);
}

export function CallbackPopover({
  conversationId,
  cardId,
  align = 'right',
}: {
  conversationId?: string | null;
  cardId?: string | null;
  align?: 'left' | 'right';
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [push, setPush] = useState(pushPermission());
  const key = ['callbacks', 'for', conversationId ?? null, cardId ?? null];

  const { data: pending = [] } = useQuery({
    queryKey: key,
    queryFn: () => callbacksService.forTarget({ conversationId: conversationId ?? undefined, cardId: cardId ?? undefined }),
    enabled: !!(conversationId || cardId),
    refetchInterval: 60_000,
  });
  const next = pending[0];
  const now = new Date();
  const late = next ? new Date(next.scheduledAt).getTime() <= now.getTime() : false;
  const quick = useMemo(() => atalhos(new Date()), [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['callbacks'] });
    qc.invalidateQueries({ queryKey: ['pipeline-board'] });
  };

  const create = useMutation({
    mutationFn: (iso: string) =>
      callbacksService.create({ conversationId: conversationId ?? null, cardId: cardId ?? null, scheduledAt: iso, note: note.trim() || null }),
    onSuccess: (cb) => {
      toast.success(`Rechamada agendada para ${quandoTxt(cb.scheduledAt)}`);
      setWhen('');
      setNote('');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao agendar'),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; body: Parameters<typeof callbacksService.update>[1] }) => callbacksService.update(v.id, v.body),
    onSuccess: (cb, v) => {
      toast.success(
        v.body.status === 'DONE'
          ? 'Rechamada concluída'
          : v.body.status === 'CANCELED'
            ? 'Rechamada cancelada'
            : `Remarcada para ${quandoTxt(cb.scheduledAt)}`,
      );
      setEditing(null);
      setWhen('');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao atualizar'),
  });

  const schedule = (d: Date) => {
    const iso = d.toISOString();
    if (editing) update.mutate({ id: editing, body: { scheduledAt: iso } });
    else create.mutate(iso);
  };
  const busy = create.isPending || update.isPending;

  const ativarPush = async () => {
    try {
      const st = await enablePush(true);
      setPush(st);
      if (st === 'granted') toast.success('Aviso no navegador/celular ativado');
      else if (st === 'denied') toast.error('O navegador bloqueou as notificações. Libere nas configurações do site.');
      else if (st === 'disabled-server') toast.error('Push ainda não configurado no servidor — os avisos chegam pelo sino.');
      else if (st === 'unsupported') toast.error('Este navegador não suporta push. No iPhone, adicione o Kortia à Tela de Início.');
    } catch {
      toast.error('Não foi possível ativar o push');
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Agendar rechamada: o Kortia avisa você na hora (sino + celular)"
        className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
          next
            ? late
              ? 'bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-500/15 dark:text-red-300'
              : 'bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-300'
            : open
              ? 'bg-primary/10 text-primary dark:bg-primary/15'
              : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
        }`}
      >
        <AlarmClock className="h-3.5 w-3.5" />
        <span>{next ? `${late ? 'Atrasada · ' : ''}${quandoTxt(next.scheduledAt)}` : 'Rechamada'}</span>
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-zinc-200 bg-white p-3 text-sm shadow-lg dark:border-zinc-800 dark:bg-zinc-900`}
          >
            {pending.length > 0 && (
              <div className="mb-3">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Agendadas</div>
                <ul className="space-y-1.5">
                  {pending.map((c) => (
                    <PendingRow
                      key={c.id}
                      c={c}
                      editing={editing === c.id}
                      busy={busy}
                      onDone={() => update.mutate({ id: c.id, body: { status: 'DONE' } })}
                      onCancel={() => update.mutate({ id: c.id, body: { status: 'CANCELED' } })}
                      onReschedule={() => {
                        setEditing(editing === c.id ? null : c.id);
                        setWhen('');
                      }}
                    />
                  ))}
                </ul>
              </div>
            )}

            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              {editing ? 'Remarcar para' : 'Agendar rechamada'}
            </div>
            <div className="flex flex-wrap gap-1">
              {quick.map((a) => (
                <button
                  key={a.label}
                  disabled={busy}
                  onClick={() => schedule(a.date)}
                  className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:border-primary hover:text-primary disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  {a.label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="datetime-local"
                value={when}
                min={toLocalInput(new Date())}
                onChange={(e) => setWhen(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button
                disabled={!when || busy}
                onClick={() => schedule(new Date(when))}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                {editing ? 'Remarcar' : 'Agendar'}
              </button>
            </div>
            {!editing && (
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="Lembrete (opcional): ex. ligar para fechar o orçamento"
                className="mt-2 w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            )}

            {push !== 'granted' && push !== 'unsupported' && (
              <button
                onClick={ativarPush}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
              >
                <BellRing className="h-3.5 w-3.5" /> Ativar aviso no navegador/celular
              </button>
            )}
            <p className="mt-2 text-[10px] text-zinc-400">
              Na hora você recebe um aviso fixo no sino (e no celular, se ativado). Mandar mensagem ao lead perto do horário
              conclui a rechamada sozinha.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function PendingRow({
  c,
  editing,
  busy,
  onDone,
  onCancel,
  onReschedule,
}: {
  c: LeadCallback;
  editing: boolean;
  busy: boolean;
  onDone: () => void;
  onCancel: () => void;
  onReschedule: () => void;
}) {
  const late = c.situacao === 'atrasada';
  return (
    <li
      className={`rounded-md border p-2 ${
        editing ? 'border-primary' : late ? 'border-red-200 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20' : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold ${late ? 'text-red-600 dark:text-red-400' : 'text-zinc-800 dark:text-zinc-100'}`}>
          {late ? 'Atrasada · ' : ''}
          {quandoTxt(c.scheduledAt)}
        </span>
        <span className="text-[10px] text-zinc-400">{c.assignedTo?.name ?? ''}</span>
      </div>
      {c.note && <div className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-300">{c.note}</div>}
      <div className="mt-1.5 flex gap-1">
        <button
          disabled={busy}
          onClick={onDone}
          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Check className="h-3 w-3" /> Concluir
        </button>
        <button
          disabled={busy}
          onClick={onReschedule}
          className="rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
        >
          {editing ? 'Cancelar remarcação' : 'Remarcar'}
        </button>
        <button
          disabled={busy}
          onClick={onCancel}
          className="ml-auto inline-flex items-center rounded px-1 text-[11px] text-zinc-400 hover:text-red-600 disabled:opacity-50"
          title="Cancelar rechamada"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </li>
  );
}
