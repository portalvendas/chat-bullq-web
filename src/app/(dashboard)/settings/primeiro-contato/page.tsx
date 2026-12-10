'use client';

/**
 * Configurações → 1º contato. Lead que só preenche o formulário da LP (ou do
 * Facebook) e não chama no WhatsApp recebe, depois da carência, um modelo
 * aprovado pelo WhatsApp Oficial — {{1}} = nome do cliente, {{2}} = vendedora.
 * A conversa já nasce com a vendedora do card; só sai no expediente.
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Send } from 'lucide-react';
import { firstContactService, type FirstContactConfig } from '@/features/settings/services/first-contact.service';

const STATUS: Record<string, { label: string; cls: string }> = {
  enviado: { label: 'Enviado', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  pulado: { label: 'Não precisou', cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300' },
  erro: { label: 'Não saiu', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' },
  processando: { label: 'Enviando', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400' },
};

const MODELO_SUGERIDO =
  'Olá, {{1}}! Aqui é a {{2}}, da Armazém Decora. Recebemos seu cadastro no nosso site sobre organizadores sob medida. Posso te ajudar com o orçamento?';

const inputCls =
  'mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900';

export default function PrimeiroContatoPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['first-contact'], queryFn: () => firstContactService.get() });
  const [cfg, setCfg] = useState<FirstContactConfig | null>(null);
  useEffect(() => {
    if (data) setCfg(data.config);
  }, [data]);

  const save = useMutation({
    mutationFn: (c: FirstContactConfig) => firstContactService.save(c),
    onSuccess: (d) => {
      qc.setQueryData(['first-contact'], d);
      setCfg(d.config);
      toast.success(d.config.enabled ? '1º contato automático ligado' : 'Configuração salva');
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao salvar'),
  });

  const modelo = useMemo(() => data?.opcoes.modelos.find((m) => m.id === cfg?.templateId) ?? null, [data, cfg?.templateId]);
  const previa = modelo ? modelo.bodyText.replace(/\{\{1\}\}/g, 'Ricardo').replace(/\{\{2\}\}/g, 'Gabriella') : null;

  if (isLoading || !data || !cfg) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> carregando…
      </div>
    );
  }
  const set = (patch: Partial<FirstContactConfig>) => setCfg({ ...cfg, ...patch });
  const semModelo = data.opcoes.modelos.length === 0;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          <Send className="h-5 w-5 text-primary" /> 1º contato automático
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Lead que preenche o formulário da LP ou do Facebook e <b>não</b> chama no WhatsApp recebe uma mensagem pelo WhatsApp Oficial,
          já com a vendedora do card. Só sai no horário de expediente; quem escreveu ou já foi chamado não recebe.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <label className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-100">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Ligado
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Esperar depois do formulário (minutos)
            <input
              type="number"
              min={1}
              max={120}
              value={cfg.delayMinutes}
              onChange={(e) => set({ delayMinutes: Number(e.target.value) })}
              className={inputCls}
            />
            <span className="mt-0.5 block font-normal text-zinc-400">Tempo para o lead clicar no WhatsApp da LP sozinho.</span>
          </label>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Enviar pelo WhatsApp Oficial
            <select value={cfg.channelId ?? ''} onChange={(e) => set({ channelId: e.target.value || null })} className={inputCls}>
              <option value="">Escolha…</option>
              {data.opcoes.canais.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="mt-0.5 block font-normal text-zinc-400">Se a LP mostrou outro número oficial ao lead, usa esse.</span>
          </label>
        </div>

        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Modelo de mensagem (aprovado pela Meta)
          <select value={cfg.templateId ?? ''} onChange={(e) => set({ templateId: e.target.value || null })} className={inputCls}>
            <option value="">Escolha…</option>
            {data.opcoes.modelos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.category === 'UTILITY' ? 'utilidade' : m.category === 'MARKETING' ? 'marketing' : m.category}
                {m.variaveis ? ` · ${m.variaveis} variável(is)` : ''}
              </option>
            ))}
          </select>
        </label>
        {previa ? (
          <div className="rounded-lg bg-emerald-50 p-3 text-sm text-zinc-800 dark:bg-emerald-500/10 dark:text-zinc-100">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Prévia</div>
            {previa}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-zinc-300 p-3 text-xs text-zinc-500 dark:border-zinc-700">
            {semModelo ? 'Nenhum modelo aprovado ainda. ' : ''}
            Crie o modelo em{' '}
            <Link href="/templates" className="text-primary hover:underline">
              Modelos
            </Link>{' '}
            (WhatsApp Oficial, português). Sugestão de texto, com botões de resposta rápida &quot;Quero orçamento&quot; e &quot;Agora não&quot;:
            <div className="mt-1.5 rounded bg-zinc-50 p-2 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">{MODELO_SUGERIDO}</div>
            <div className="mt-1">{'{{1}}'} vira o primeiro nome do cliente e {'{{2}}'} o da vendedora.</div>
          </div>
        )}

        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Depois de enviar, mover o card para
          <select value={cfg.toStageId ?? ''} onChange={(e) => set({ toStageId: e.target.value || null })} className={inputCls}>
            <option value="">Não mover</option>
            {data.opcoes.funis.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {p.etapas.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="mt-0.5 block font-normal text-zinc-400">Só move cards do mesmo funil da etapa escolhida.</span>
        </label>

        <div className="flex justify-end">
          <button
            onClick={() => save.mutate(cfg)}
            disabled={save.isPending}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Últimos 7 dias</h2>
        <div className="mt-2 grid grid-cols-3 gap-3 text-sm">
          <Kpi label="Enviados" value={data.resumo.enviado} />
          <Kpi label="Não precisou" value={data.resumo.pulado} />
          <Kpi label="Não saiu" value={data.resumo.erro} warn={data.resumo.erro > 0} />
        </div>
        {Object.keys(data.resumo.motivos).length > 0 && (
          <p className="mt-2 text-xs text-zinc-500">
            {Object.entries(data.resumo.motivos)
              .map(([k, n]) => `${n} ${k}`)
              .join(' · ')}
          </p>
        )}
        {data.recentes.length > 0 && (
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-[10px] uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="py-1 font-medium">Lead</th>
                <th className="py-1 font-medium">Vendedora</th>
                <th className="py-1 font-medium">Situação</th>
                <th className="py-1 text-right font-medium">Quando</th>
              </tr>
            </thead>
            <tbody>
              {data.recentes.map((r) => {
                const st = STATUS[r.status ?? ''] ?? STATUS.processando;
                return (
                  <tr key={r.cardId} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="py-1.5">{r.lead}</td>
                    <td className="py-1.5 text-zinc-500">{r.vendedora ?? '—'}</td>
                    <td className="py-1.5">
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${st.cls}`}>{st.label}</span>
                      {r.motivo && <span className="ml-1.5 text-[11px] text-zinc-500">{r.motivo}</span>}
                    </td>
                    <td className="py-1.5 text-right text-xs tabular-nums text-zinc-500">
                      {r.at ? new Date(r.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-lg border border-zinc-100 p-3 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${warn ? 'text-red-600' : 'text-zinc-900 dark:text-zinc-100'}`}>{value}</div>
    </div>
  );
}
