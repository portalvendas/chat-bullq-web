'use client';

/**
 * Filtros do gatilho "Orçamento lançado no CRM" (Salesbot PROPOSAL). Cada
 * orçamento do Tiny que passa nos filtros entra no bot UMA vez; a varredura
 * roda a cada 15 min. "Ver quem entra agora" mostra a prévia do servidor.
 */
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  cadencesService,
  type ProposalPreview,
  type ProposalTriggerConfig,
} from '../services/cadences.service';

export const DEFAULT_PROPOSAL_TRIGGER: ProposalTriggerConfig = {
  minDays: 2,
  maxDays: 30,
  noReplyDays: 2,
  excludePedido: true,
  minValue: null,
  pipelineId: null,
  stageId: null,
};

const brl = (v: number | null) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const num =
  'w-16 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm outline-none focus:border-primary dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

export function ProposalTriggerPanel({
  value,
  onChange,
  cadenceId,
  pipelines,
}: {
  value: ProposalTriggerConfig;
  onChange: (v: ProposalTriggerConfig) => void;
  cadenceId: string | null;
  pipelines: Array<{ id: string; name: string; stages?: Array<{ id: string; name: string }> }>;
}) {
  const [preview, setPreview] = useState<ProposalPreview | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const set = (patch: Partial<ProposalTriggerConfig>) => {
    setPreview(null);
    onChange({ ...value, ...patch });
  };
  const run = useMutation({
    mutationFn: () => cadencesService.proposalPreview(value, cadenceId),
    onSuccess: (p) => {
      setErro(null);
      setPreview(p);
    },
    onError: (e: any) => setErro(e?.response?.data?.message ?? 'Falha ao consultar'),
  });
  const etapas = pipelines.find((p) => p.id === value.pipelineId)?.stages ?? [];
  const intOr = (s: string, d: number) => (s.trim() === '' ? d : Math.max(0, Math.trunc(Number(s)) || 0));

  return (
    <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-semibold text-zinc-800 dark:text-zinc-100">Entra cada orçamento do CRM:</span>
        <label className="flex items-center gap-1.5">
          lançado há
          <input type="number" min={0} className={num} value={value.minDays} onChange={(e) => set({ minDays: intOr(e.target.value, 0) })} />
          a
          <input type="number" min={1} className={num} value={value.maxDays} onChange={(e) => set({ maxDays: intOr(e.target.value, 1) })} />
          dias
        </label>
        <label className="flex items-center gap-1.5">
          cliente sem responder há
          <input type="number" min={0} className={num} value={value.noReplyDays} onChange={(e) => set({ noReplyDays: intOr(e.target.value, 0) })} />
          dia(s)
        </label>
        <label className="flex items-center gap-1.5">
          valor mínimo R$
          <input
            type="number"
            min={0}
            className="w-24 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm outline-none focus:border-primary dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            value={value.minValue ?? ''}
            placeholder="qualquer"
            onChange={(e) => set({ minValue: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
          />
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={value.excludePedido} onChange={(e) => set({ excludePedido: e.target.checked })} />
          excluir quem já tem pedido (qualquer data)
        </label>
        <label className="flex items-center gap-1.5">
          funil
          <select
            value={value.pipelineId ?? ''}
            onChange={(e) => set({ pipelineId: e.target.value || null, stageId: null })}
            className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            <option value="">qualquer</option>
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {value.pipelineId && (
            <select
              value={value.stageId ?? ''}
              onChange={(e) => set({ stageId: e.target.value || null })}
              className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="">qualquer etapa</option>
              {etapas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </label>
        <button
          type="button"
          onClick={() => run.mutate()}
          disabled={run.isPending}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
        >
          {run.isPending && <Loader2 className="h-3 w-3 animate-spin" />} Ver quem entra agora
        </button>
      </div>
      {erro && <div className="mt-1.5 text-red-600">{erro}</div>}
      {preview && (
        <div className="mt-1.5">
          <b>{preview.total}</b> orçamento(s) de <b>{preview.clientes}</b> cliente(s) entrariam agora
          {preview.total > 0 ? ' (um por cliente; os demais ficam para depois):' : '.'}
          {preview.amostra.length > 0 && (
            <span className="ml-1 text-zinc-500">
              {preview.amostra
                .map((a) => `#${a.orcamento ?? '—'} ${a.cliente ?? ''} ${brl(a.valor)}`)
                .join(' · ')}
            </span>
          )}
        </div>
      )}
      <div className="mt-1 text-[11px] text-zinc-400">
        Cada orçamento entra uma vez; o mesmo cliente não recebe de novo dentro da janela. Só dispara em conversas de canais sem trava de
        follow-up (WhatsApp Oficial). Varredura a cada 15 min.
      </div>
    </div>
  );
}
