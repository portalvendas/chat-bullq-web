'use client';

/**
 * Rechamadas — os leads que o vendedor agendou para voltar a falar.
 * Atrasadas / Hoje / Próximas (e as concluídas dos últimos 30 dias).
 * Gestores (OWNER/ADMIN) podem ver as da equipe.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlarmClock, BellRing, Check, ExternalLink, Loader2, X } from 'lucide-react';
import { useAuthStore } from '@/stores/auth-store';
import {
  callbacksService,
  quandoTxt,
  type LeadCallback,
} from '@/features/callbacks/services/callbacks.service';
import { enablePush, pushPermission } from '@/features/notifications/push';

const btn =
  'inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800';

function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function RechamadasPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { organizations, activeOrgId } = useAuthStore();
  const role = organizations.find((o) => o.id === activeOrgId)?.role;
  const isManager = role === 'OWNER' || role === 'ADMIN';
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState<'pending' | 'done'>('pending');
  const [push, setPush] = useState(pushPermission());

  const { data, isLoading } = useQuery({
    queryKey: ['callbacks', 'list', scope, status],
    queryFn: () => callbacksService.list({ scope, status }),
    refetchInterval: 60_000,
  });
  const items = data?.items ?? [];

  const update = useMutation({
    mutationFn: (v: { id: string; body: Parameters<typeof callbacksService.update>[1] }) => callbacksService.update(v.id, v.body),
    onSuccess: (cb, v) => {
      toast.success(
        v.body.status === 'DONE' ? 'Rechamada concluída' : v.body.status === 'CANCELED' ? 'Rechamada cancelada' : `Remarcada para ${quandoTxt(cb.scheduledAt)}`,
      );
      qc.invalidateQueries({ queryKey: ['callbacks'] });
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao atualizar'),
  });

  const grupos: Array<{ key: string; titulo: string; cls: string; rows: LeadCallback[] }> =
    status === 'pending'
      ? [
          { key: 'atrasada', titulo: 'Atrasadas', cls: 'text-red-600 dark:text-red-400', rows: items.filter((i) => i.situacao === 'atrasada') },
          { key: 'hoje', titulo: 'Hoje', cls: 'text-violet-700 dark:text-violet-300', rows: items.filter((i) => i.situacao === 'hoje') },
          { key: 'proxima', titulo: 'Próximas', cls: 'text-zinc-700 dark:text-zinc-200', rows: items.filter((i) => i.situacao === 'proxima') },
        ]
      : [{ key: 'done', titulo: 'Concluídas e canceladas (30 dias)', cls: 'text-zinc-700 dark:text-zinc-200', rows: items }];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-zinc-900 dark:text-zinc-100">
              <AlarmClock className="h-5 w-5 text-primary" /> Rechamadas
            </h1>
            <p className="text-sm text-zinc-500">
              Leads para voltar a falar. Agende pela conversa (botão “Rechamada” no topo) ou pelo card do funil.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isManager && (
              <div className="flex rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-zinc-800">
                {(['mine', 'all'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setScope(s)}
                    className={`rounded-md px-2.5 py-1 font-medium ${scope === s ? 'bg-primary text-primary-foreground' : 'text-zinc-600 dark:text-zinc-300'}`}
                  >
                    {s === 'mine' ? 'Minhas' : 'Equipe'}
                  </button>
                ))}
              </div>
            )}
            <div className="flex rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-zinc-800">
              {(['pending', 'done'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatus(s)}
                  className={`rounded-md px-2.5 py-1 font-medium ${status === s ? 'bg-primary text-primary-foreground' : 'text-zinc-600 dark:text-zinc-300'}`}
                >
                  {s === 'pending' ? 'A fazer' : 'Concluídas'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {push !== 'granted' && push !== 'unsupported' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            <span>Ative o aviso no navegador/celular para ser lembrado mesmo com o Kortia fechado.</span>
            <button
              className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
              onClick={async () => {
                const st = await enablePush(true).catch(() => 'default' as const);
                setPush(st);
                if (st === 'granted') toast.success('Aviso ativado neste navegador');
                else if (st === 'disabled-server') toast.error('Push ainda não configurado no servidor — os avisos chegam pelo sino.');
                else if (st === 'denied') toast.error('O navegador bloqueou as notificações deste site.');
              }}
            >
              <BellRing className="h-3.5 w-3.5" /> Ativar aviso
            </button>
          </div>
        )}

        {status === 'pending' && data && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi label="Atrasadas" value={data.totais.atrasadas} cls="text-red-600 dark:text-red-400" />
            <Kpi label="Hoje" value={data.totais.hoje} cls="text-violet-700 dark:text-violet-300" />
            <Kpi label="Próximas" value={data.totais.proximas} cls="text-zinc-900 dark:text-zinc-100" />
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-400 dark:border-zinc-700">
            {status === 'pending' ? 'Nenhuma rechamada agendada.' : 'Nenhuma rechamada concluída nos últimos 30 dias.'}
          </div>
        ) : (
          grupos
            .filter((g) => g.rows.length > 0)
            .map((g) => (
              <section key={g.key} className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                <div className={`border-b border-zinc-100 px-4 py-2.5 text-sm font-semibold dark:border-zinc-800 ${g.cls}`}>
                  {g.titulo} · {g.rows.length}
                </div>
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {g.rows.map((c) => (
                    <Row
                      key={c.id}
                      c={c}
                      showSeller={scope === 'all'}
                      busy={update.isPending}
                      onOpen={() => router.push(c.url)}
                      onUpdate={(body) => update.mutate({ id: c.id, body })}
                    />
                  ))}
                </ul>
              </section>
            ))
        )}
      </div>
    </div>
  );
}

function Kpi({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${cls}`}>{value}</div>
    </div>
  );
}

function Row({
  c,
  showSeller,
  busy,
  onOpen,
  onUpdate,
}: {
  c: LeadCallback;
  showSeller: boolean;
  busy: boolean;
  onOpen: () => void;
  onUpdate: (body: Parameters<typeof callbacksService.update>[1]) => void;
}) {
  const [remarcando, setRemarcando] = useState(false);
  const [when, setWhen] = useState('');
  const pendente = c.status === 'PENDING';
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-semibold tabular-nums ${c.situacao === 'atrasada' ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-zinc-100'}`}>
            {quandoTxt(c.scheduledAt)}
          </span>
          <button onClick={onOpen} className="truncate text-sm font-medium text-zinc-800 hover:text-primary hover:underline dark:text-zinc-100">
            {c.contact?.name || c.card?.title || 'Lead'}
          </button>
          {c.contact?.phone && <span className="text-xs text-zinc-400">{c.contact.phone}</span>}
          {showSeller && c.assignedTo && (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              {c.assignedTo.name}
            </span>
          )}
          {!pendente && (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-500 dark:bg-zinc-800">
              {c.status === 'CANCELED' ? 'cancelada' : c.doneHow === 'mensagem' ? 'concluída (mensagem enviada)' : 'concluída'}
            </span>
          )}
        </div>
        {c.note && <div className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{c.note}</div>}
        {remarcando && (
          <div className="mt-2 flex items-center gap-1.5">
            <input
              type="datetime-local"
              value={when}
              min={toLocalInput(new Date())}
              onChange={(e) => setWhen(e.target.value)}
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
            <button
              className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
              disabled={!when || busy}
              onClick={() => {
                onUpdate({ scheduledAt: new Date(when).toISOString() });
                setRemarcando(false);
              }}
            >
              Salvar
            </button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className={btn} onClick={onOpen}>
          <ExternalLink className="h-3.5 w-3.5" /> Abrir lead
        </button>
        {pendente && (
          <>
            <button
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              disabled={busy}
              onClick={() => onUpdate({ status: 'DONE' })}
            >
              <Check className="h-3.5 w-3.5" /> Concluir
            </button>
            <button className={btn} disabled={busy} onClick={() => setRemarcando((v) => !v)}>
              Remarcar
            </button>
            <button
              className="rounded-md p-1 text-zinc-400 hover:text-red-600 disabled:opacity-50"
              disabled={busy}
              title="Cancelar rechamada"
              onClick={() => window.confirm('Cancelar esta rechamada?') && onUpdate({ status: 'CANCELED' })}
            >
              <X className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </li>
  );
}
