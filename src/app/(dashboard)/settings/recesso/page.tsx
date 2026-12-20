'use client';

/**
 * Configurações → Recesso. Enquanto a equipe está de folga:
 *  - quem escreve recebe o aviso do recesso UMA vez e ganha rechamada na volta;
 *  - lead novo de formulário recebe o modelo de recesso pelo WhatsApp Oficial;
 *  - salesbots automáticos e follow-ups em andamento esperam a volta.
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Palmtree } from 'lucide-react';
import { recessService, type RecessConfig } from '@/features/settings/services/recess.service';

const MODELO_SUGERIDO =
  'Olá, {{1}}! Obrigado pelo seu contato com a Armazém Decora. Estamos em recesso de fim de ano e voltamos em 04/01/2027. A {{2}} já está com seu atendimento agendado e vai te chamar por aqui nesse dia. Boas festas!';

const inputCls =
  'mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900';

const br = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

function firstName(s: string) {
  return s.split(' ')[0];
}

export default function RecessoPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['recess'], queryFn: () => recessService.get() });
  const [cfg, setCfg] = useState<RecessConfig | null>(null);
  useEffect(() => {
    if (data) setCfg(data.config);
  }, [data]);

  const save = useMutation({
    mutationFn: (c: RecessConfig) => recessService.save(c),
    onSuccess: (d) => {
      qc.setQueryData(['recess'], d);
      setCfg(d.config);
      toast.success(d.config.enabled ? (d.ativo ? 'Modo recesso ligado — já está valendo' : 'Modo recesso agendado') : 'Configuração salva');
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao salvar'),
  });

  const previa = useMemo(() => {
    if (!cfg) return '';
    return cfg.message
      .replace(/\{nome\}/g, 'Ricardo')
      .replace(/\{vendedora\}/g, firstName('Gabriella'))
      .replace(/\{retorno\}/g, br(cfg.returnDate));
  }, [cfg]);
  const modelo = data?.modelos.find((m) => m.id === cfg?.templateId) ?? null;

  if (isLoading || !data || !cfg) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> carregando…
      </div>
    );
  }
  const set = (patch: Partial<RecessConfig>) => setCfg({ ...cfg, ...patch });
  const form = data.resumo.formularios;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          <Palmtree className="h-5 w-5 text-primary" /> Modo recesso
          {data.ativo && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
              valendo agora
            </span>
          )}
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Durante o recesso, quem escreve no WhatsApp recebe o aviso abaixo <b>uma vez</b>, e lead novo do formulário é chamado pelo WhatsApp
          Oficial. Em ambos os casos o Kortia agenda uma <b>rechamada</b> na data de retorno para a vendedora do card.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <label className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-100">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Ligado
        </label>

        <div className="grid gap-4 sm:grid-cols-4">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Início
            <input type="date" value={cfg.start ?? ''} onChange={(e) => set({ start: e.target.value || null })} className={inputCls} />
          </label>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Fim (último dia)
            <input type="date" value={cfg.end ?? ''} onChange={(e) => set({ end: e.target.value || null })} className={inputCls} />
          </label>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Retorno
            <input type="date" value={cfg.returnDate ?? ''} onChange={(e) => set({ returnDate: e.target.value || null })} className={inputCls} />
          </label>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Hora da rechamada
            <input type="time" value={cfg.callbackTime} onChange={(e) => set({ callbackTime: e.target.value })} className={inputCls} />
          </label>
        </div>

        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Resposta a quem escrever
          <textarea rows={4} value={cfg.message} onChange={(e) => set({ message: e.target.value })} className={inputCls} />
          <span className="mt-0.5 block font-normal text-zinc-400">
            {'{nome}'} = primeiro nome do cliente · {'{vendedora}'} = vendedora do card · {'{retorno}'} = data de retorno.
          </span>
        </label>
        <div className="rounded-lg bg-emerald-50 p-3 text-sm text-zinc-800 dark:bg-emerald-500/10 dark:text-zinc-100">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Prévia</div>
          {previa}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Modelo para lead de formulário (aprovado pela Meta)
            <select value={cfg.templateId ?? ''} onChange={(e) => set({ templateId: e.target.value || null })} className={inputCls}>
              <option value="">Não chamar leads de formulário</option>
              {data.modelos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {m.category === 'UTILITY' ? 'utilidade' : m.category === 'MARKETING' ? 'marketing' : m.category}
                </option>
              ))}
            </select>
            <span className="mt-0.5 block font-normal text-zinc-400">
              Também é usado no WhatsApp Oficial quando o cliente escreveu há mais de 24h.
            </span>
          </label>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Enviar pelo WhatsApp Oficial
            <select value={cfg.channelId ?? ''} onChange={(e) => set({ channelId: e.target.value || null })} className={inputCls}>
              <option value="">Automático (o número que a LP mostrou)</option>
              {data.canais.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!modelo && (
          <div className="rounded-lg border border-dashed border-zinc-300 p-3 text-xs text-zinc-500 dark:border-zinc-700">
            Crie o modelo em{' '}
            <Link href="/templates" className="text-primary hover:underline">
              Modelos
            </Link>{' '}
            (Utilidade, português). Sugestão:
            <div className="mt-1.5 rounded bg-zinc-50 p-2 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">{MODELO_SUGERIDO}</div>
            <div className="mt-1">Leads que entrarem antes da aprovação são chamados assim que o modelo for aprovado.</div>
          </div>
        )}

        <label className="flex items-start gap-2 text-sm text-zinc-800 dark:text-zinc-100">
          <input type="checkbox" className="mt-1" checked={cfg.pauseSalesbots} onChange={(e) => set({ pauseSalesbots: e.target.checked })} />
          <span>
            Pausar salesbots durante o recesso
            <span className="block text-xs text-zinc-500">
              Boas-vindas, follow-ups e recuperação não disparam; os que já estavam rodando continuam em {br(cfg.returnDate)} às {cfg.callbackTime}.
              Salesbot iniciado à mão durante o recesso funciona normalmente.
            </span>
          </span>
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
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Neste recesso</h2>
        <div className="mt-2 grid grid-cols-3 gap-3 text-sm">
          <Kpi label="Mensagens enviadas" value={data.resumo.mensagens} />
          <Kpi label="Leads de formulário chamados" value={form.enviado ?? 0} />
          <Kpi label="Rechamadas agendadas" value={data.resumo.rechamadas} />
        </div>
        {((form.erro ?? 0) > 0 || (form.pulado ?? 0) > 0) && (
          <p className="mt-2 text-xs text-zinc-500">
            {form.pulado ?? 0} formulário(s) não precisaram (lead já estava conversando) · {form.erro ?? 0} não saíram (telefone inválido ou falha)
          </p>
        )}
        <p className="mt-2 text-xs text-zinc-500">
          As rechamadas aparecem em{' '}
          <Link href="/rechamadas" className="text-primary hover:underline">
            Rechamadas
          </Link>{' '}
          e avisam a vendedora no dia do retorno.
        </p>
      </section>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-zinc-100 p-3 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{value}</div>
    </div>
  );
}
