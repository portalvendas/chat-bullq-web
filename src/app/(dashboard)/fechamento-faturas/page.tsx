'use client';

/**
 * Fechamento de faturas — EXCLUSIVO DO DONO DA CONTA (a API recusa os demais).
 *
 * Sobe um ZIP com os XMLs das notas do fornecedor (fábrica); cada nota é
 * vinculada ao pedido do CRM citado na observação ("HELENA 11914 BRASPRESS").
 * Listas de trabalho: notas sem vínculo/divergentes (com a observação do que
 * conferir) e pedidos de venda com N+ dias sem nota. Pedidos com nota mostram
 * venda × custo da nota × margem.
 */
import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Eye,
  FileArchive,
  FileCode2,
  Link2,
  Loader2,
  Receipt,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { useAuthStore } from '@/stores/auth-store';
import {
  fiscalCloseService,
  type FiscalInvoiceRow,
  type InvoiceStatus,
  type MonthOrder,
  type PedidoStatus,
  type PartialOrder,
  type Ajuste,
  type AjusteComPedido,
  type Sugestao,
  type OrderOption,
  type UploadReport,
} from '@/features/fiscal-close/services/fiscal-close.service';
import { InvoiceViewer } from '@/features/fiscal-close/components/invoice-viewer';
import { PeriodClose } from '@/features/fiscal-close/components/period-close';

const brl = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dia = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

function currentMonth(): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const STATUS: Record<InvoiceStatus, { label: string; cls: string }> = {
  vinculada: { label: 'Vinculada', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  divergente: { label: 'Conferir', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' },
  sem_vinculo: { label: 'Sem vínculo', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' },
  ignorada: { label: 'Ignorada', cls: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400' },
};

type Tab = 'pedidos' | 'parciais' | 'validar' | 'semNota' | 'notas' | 'periodo';

const PED_STATUS: Record<PedidoStatus, { label: string; cls: string }> = {
  com_nota: { label: 'Com nota', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  parcial: { label: 'Faturamento parcial', cls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400' },
  conferir: { label: 'Nota a conferir', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' },
  aguardando: { label: 'Aguardando nota', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400' },
  sem_nota: { label: 'Sem nota', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' },
  dispensado: { label: 'Não precisa de NF', cls: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400' },
};

/** "2026-09" → "set/2026". */
function mesLabel(key: string | null | undefined): string {
  if (!key) return '—';
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15))
    .toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .replace('. de ', '/')
    .replace(' de ', '/');
}

export default function FechamentoFaturasPage() {
  const { organizations, activeOrgId } = useAuthStore();
  const role = organizations.find((o) => o.id === activeOrgId)?.role;
  if (role !== 'OWNER') {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <ShieldAlert className="mx-auto h-8 w-8 text-zinc-300" />
          <h1 className="mt-3 text-base font-semibold text-zinc-800 dark:text-zinc-100">Acesso restrito</h1>
          <p className="mt-1 text-sm text-zinc-500">O fechamento de faturas está disponível apenas para o dono da conta.</p>
        </div>
      </div>
    );
  }
  return <Fechamento />;
}

function Fechamento() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(currentMonth());
  const [tab, setTab] = useState<Tab>('pedidos');
  const [pendAll, setPendAll] = useState(false);
  const [pedFilter, setPedFilter] = useState<PedidoStatus | 'todos'>('todos');
  const [report, setReport] = useState<UploadReport | null>(null);
  const [linking, setLinking] = useState<FiscalInvoiceRow | null>(null);
  /** Nota aberta no visualizador (id). */
  const [viewing, setViewing] = useState<string | null>(null);
  /** Pedido com o diálogo de abatimento aberto. */
  const [adjusting, setAdjusting] = useState<MonthOrder | null>(null);
  const [cfgOpen, setCfgOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['fiscal-close', month, pendAll],
    queryFn: () => fiscalCloseService.overview(month, pendAll ? 'todas' : 'mes'),
    placeholderData: (p) => p,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['fiscal-close'] });

  const upload = useMutation({
    mutationFn: (f: File) => fiscalCloseService.upload(f),
    onSuccess: (r) => {
      setReport(r);
      toast.success(`${r.notas} nota(s) processada(s): ${r.vinculadas} vinculada(s)`);
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao processar o arquivo'),
  });

  const review = useMutation({
    mutationFn: (v: { id: string; acao: 'confirmar' | 'ignorar' | 'reabrir'; nota?: string | null }) =>
      fiscalCloseService.reviewInvoice(v.id, v.acao, v.nota),
    onSuccess: () => {
      toast.success('Nota atualizada');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao atualizar a nota'),
  });

  /** Marca em qual fatura (mês) o abatimento foi descontado (null = a descontar). */
  const setAbatido = useMutation({
    mutationFn: (v: { id: string; abatidoMes: string | null }) => fiscalCloseService.updateAdjustment(v.id, { abatidoMes: v.abatidoMes }),
    onSuccess: () => {
      toast.success('Abatimento atualizado');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao atualizar o abatimento'),
  });

  /** Vínculo em 1 clique a partir de uma sugestão. */
  const quickLink = useMutation({
    mutationFn: (v: { invoiceId: string; s: Sugestao }) => fiscalCloseService.link(v.invoiceId, v.s.pedidoId),
    onSuccess: (_r, v) => {
      toast.success(`Nota vinculada ao pedido #${v.s.numero}`);
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao vincular'),
  });

  const reviewOrder = useMutation({
    mutationFn: (v: { id: string; noInvoiceNeeded?: boolean; nota?: string | null; invoicingComplete?: boolean | null }) =>
      fiscalCloseService.reviewOrder(v.id, { noInvoiceNeeded: v.noInvoiceNeeded, nota: v.nota, invoicingComplete: v.invoicingComplete }),
    onSuccess: () => {
      toast.success('Pedido atualizado');
      refresh();
    },
    onError: () => toast.error('Falha ao atualizar o pedido'),
  });

  function pickFile(f: File | undefined | null) {
    if (!f) return;
    if (!/\.(zip|xml)$/i.test(f.name)) {
      toast.error('Envie um arquivo .zip com os XMLs (ou um .xml)');
      return;
    }
    upload.mutate(f);
  }

  async function downloadXml(id: string, numero: string | null) {
    try {
      const blob = await fiscalCloseService.downloadXml(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nfe-${numero ?? id}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Falha ao baixar o XML');
    }
  }

  const t = data?.totais;
  const tabs: Array<{ key: Tab; label: string; n?: number; warn?: boolean }> = [
    { key: 'pedidos', label: 'Pedidos do mês · venda × custo', n: t?.pedidosMes },
    { key: 'parciais', label: 'Faturamento parcial (todos os meses)', n: t?.parciaisTodos, warn: !!t?.parciaisAtrasados },
    { key: 'validar', label: 'Notas a validar', n: t?.notasAValidar, warn: !!t?.notasAValidar },
    { key: 'semNota', label: `Sem nota ${data?.config.staleDays ?? 20}+ dias (todos os meses)`, n: t?.pedidosSemNota, warn: !!t?.pedidosSemNota },
    { key: 'notas', label: 'Fatura da fábrica (notas emitidas no mês)', n: t?.notasMes },
    { key: 'periodo', label: data?.periodo?.status === 'CLOSED' ? 'Fechamento do mês · fechado' : 'Fechamento do mês' },
  ];
  /** Mês fechado: números congelados e alterações travadas até reabrir. */
  const locked = data?.periodo?.status === 'CLOSED';
  const pedidosFiltrados = (data?.pedidosDoMes ?? []).filter((p) => pedFilter === 'todos' || p.status === pedFilter);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100">
              <Receipt className="h-6 w-6 text-primary" /> Fechamento de faturas
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              Notas fiscais do fornecedor × pedidos do CRM, pela referência na observação da nota. Visível apenas para o dono da conta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value || currentMonth())}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            />
            <button
              onClick={() => setCfgOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Settings2 className="h-4 w-4" /> Configurar
            </button>
          </div>
        </div>

        {cfgOpen && data && (
          <ConfigPanel
            startDate={data.config.startDate}
            staleDays={data.config.staleDays}
            onSaved={() => {
              setCfgOpen(false);
              refresh();
            }}
          />
        )}

        {/* Upload */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            pickFile(e.dataTransfer.files?.[0]);
          }}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 bg-white p-6 text-center dark:border-zinc-700 dark:bg-zinc-900"
        >
          {upload.isPending ? (
            <>
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
              <p className="text-sm text-zinc-600 dark:text-zinc-300">Processando as notas…</p>
            </>
          ) : (
            <>
              <FileArchive className="h-7 w-7 text-zinc-400" />
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                Arraste o <b>.zip</b> com os XMLs das notas (ou um <b>.xml</b>) ou
              </p>
              <button
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                <Upload className="h-4 w-4" /> Escolher arquivo
              </button>
              <p className="text-[11px] text-zinc-400">Reenviar o mesmo arquivo não duplica notas; vínculos feitos à mão são mantidos.</p>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.xml,application/zip,text/xml,application/xml"
            className="hidden"
            onChange={(e) => {
              pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {report && <UploadResult r={report} onClose={() => setReport(null)} />}

        {/* Prazo do fechamento — o mês é o do PEDIDO (competência da venda) */}
        {data && t && (
          <div
            className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm ${
              data.fechamento.pronto
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            <CalendarCheck className="h-4 w-4 shrink-0" />
            <span className="flex-1">
              Fechamento de <b>{mesLabel(data.month)}</b> (pedidos criados no mês):{' '}
              {locked
                ? `fechado em ${dia(data.periodo.closedAt)} — números congelados e alterações travadas até reabrir para edição.`
                : data.fechamento.pronto
                ? 'pronto para fechar — todos os pedidos têm nota ou foram justificados.'
                : data.fechamento.prazoPassou
                  ? `prazo de faturamento encerrado em ${dia(data.fechamento.prazo)} — ${t.semNotaMes + t.aguardando} pedido(s) sem nota${t.parciais ? ` e ${t.parciais} com faturamento parcial` : ''}.`
                  : `aguardando faturamento até ${dia(data.fechamento.prazo)} (fim do mês + ${data.config.staleDays} dias) · ${t.aguardando} pedido(s) dentro do prazo${t.parciais ? ` · ${t.parciais} com faturamento parcial` : ''}.`}
            </span>
            <button className={btnGhost} onClick={() => setTab('periodo')}>
              {locked ? 'Ver fechamento' : 'Fechar o mês'}
            </button>
          </div>
        )}

        {/* KPIs — mês do pedido */}
        {t && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label="Pedidos do mês" value={String(t.pedidosMes)} hint={`Venda ${brl(t.vendaMes)}`} />
            <Kpi
              label="Com nota"
              value={String(t.pedidosComNota)}
              hint={`${t.coberturaPct != null ? `${t.coberturaPct.toLocaleString('pt-BR')}% dos pedidos` : '—'}${
                t.dispensados ? ` · ${t.dispensados} sem NF necessária` : ''
              }`}
            />
            <Kpi
              label="Margem (venda × custo NF)"
              value={t.margemPct != null ? `${t.margemPct.toLocaleString('pt-BR')}%` : '—'}
              hint={`Venda ${brl(t.vendaComNota)} · custo ${brl(t.custo)}`}
              strong
            />
            <Kpi
              label="Sem nota / aguardando / parcial"
              value={`${t.semNotaMes} / ${t.aguardando} / ${t.parciais}`}
              hint={`${brl(t.valorSemNotaMes)} sem nota · ${brl(t.valorAguardando)} no prazo${t.parciais ? ` · ${brl(t.valorParciais)} parcial (fora da margem)` : ''}`}
              warn={t.semNotaMes > 0}
            />
            <Kpi
              label="Fatura da fábrica a pagar"
              value={brl(t.valorAPagarMes)}
              hint={`${t.notasMes} nota(s) · ${brl(t.valorNotasMes)}${t.valorAbatidoMes ? ` − abatimentos ${brl(t.valorAbatidoMes)}` : ''}${
                t.creditosPendentes ? ` · ${brl(t.valorCreditosPendentes)} a descontar` : ''
              }`}
            />
          </div>
        )}

        {/* Abas */}
        <div className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800">
          {tabs.map((x) => (
            <button
              key={x.key}
              onClick={() => setTab(x.key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                tab === x.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {x.label}
              {x.n != null && (
                <span
                  className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                    x.warn ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800'
                  }`}
                >
                  {x.n}
                </span>
              )}
            </button>
          ))}
        </div>

        {isLoading && !data ? (
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        ) : data ? (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {tab === 'pedidos' && (
              <div>
                <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 p-3 dark:border-zinc-800">
                  {(['todos', 'com_nota', 'parcial', 'conferir', 'aguardando', 'sem_nota', 'dispensado'] as const).map((k) => {
                    const n = k === 'todos' ? data.pedidosDoMes.length : data.pedidosDoMes.filter((p) => p.status === k).length;
                    return (
                      <button
                        key={k}
                        onClick={() => setPedFilter(k)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          pedFilter === k
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {k === 'todos' ? 'Todos' : PED_STATUS[k].label} ({n})
                      </button>
                    );
                  })}
                </div>
                <MonthOrdersTable
                  rows={pedidosFiltrados}
                  month={data.month}
                  onView={setViewing}
                  onNote={(p) => {
                    const nota = window.prompt('Observação para este pedido:', p.nota ?? '');
                    if (nota !== null) reviewOrder.mutate({ id: p.pedidoId, nota });
                  }}
                  onNoInvoice={(p, value) => {
                    const nota = value ? window.prompt('Por que este pedido não precisa de nota do fornecedor? (opcional)', '') : '';
                    if (nota !== null) reviewOrder.mutate({ id: p.pedidoId, noInvoiceNeeded: value, nota: value ? nota : undefined });
                  }}
                  onInvoicing={(p, value) => reviewOrder.mutate({ id: p.pedidoId, invoicingComplete: value })}
                  onAdjust={setAdjusting}
                  locked={locked}
                />
              </div>
            )}
            {tab === 'validar' && (
              <div className="flex items-center justify-end gap-2 border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={pendAll} onChange={(e) => setPendAll(e.target.checked)} />
                  Mostrar de todos os meses (senão, só as emitidas em {mesLabel(data.month)})
                </label>
              </div>
            )}
            {tab === 'validar' && (
              <InvoiceTable
                rows={data.notasAValidar}
                month={data.month}
                empty="Nenhuma nota para validar."
                onLink={setLinking}
                onReview={(id, acao, nota) => review.mutate({ id, acao, nota })}
                onQuickLink={(invoiceId, s) => quickLink.mutate({ invoiceId, s })}
                linking={quickLink.isPending}
                onXml={downloadXml}
                onView={setViewing}
              />
            )}
            {tab === 'notas' && (
              <FaturaResumo
                month={data.month}
                valorNotas={t?.valorNotasMes ?? 0}
                valorAbatido={t?.valorAbatidoMes ?? 0}
                valorAPagar={t?.valorAPagarMes ?? 0}
                abatidos={data.creditos.abatidosNoMes}
                pendentes={data.creditos.pendentes}
                onSet={(a, abatidoMes) => setAbatido.mutate({ id: a.id, abatidoMes })}
                busy={setAbatido.isPending}
              />
            )}
            {tab === 'notas' && (
              <InvoiceTable
                rows={data.notasDoMes}
                month={data.month}
                empty="Nenhuma nota com emissão neste mês."
                onLink={setLinking}
                onReview={(id, acao, nota) => review.mutate({ id, acao, nota })}
                onQuickLink={(invoiceId, s) => quickLink.mutate({ invoiceId, s })}
                linking={quickLink.isPending}
                onXml={downloadXml}
                onView={setViewing}
              />
            )}
            {tab === 'periodo' && <PeriodClose key={data.month} month={data.month} />}
            {tab === 'parciais' && (
              <PartialTable
                rows={data.parciais}
                alertaDias={data.parcialAlertaDias}
                onView={setViewing}
                onComplete={(p) => reviewOrder.mutate({ id: p.pedidoId, invoicingComplete: true })}
                onNote={(p) => {
                  const nota = window.prompt('Observação para este pedido:', p.nota ?? '');
                  if (nota !== null) reviewOrder.mutate({ id: p.pedidoId, nota });
                }}
              />
            )}
            {tab === 'semNota' && (
              <table className="w-full min-w-[900px] text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
                  <tr>
                    <th className="px-4 py-2 font-medium">Pedido</th>
                    <th className="px-2 py-2 font-medium">Cliente</th>
                    <th className="px-2 py-2 font-medium">Vendedor</th>
                    <th className="px-2 py-2 font-medium">Data</th>
                    <th className="px-2 py-2 text-right font-medium">Valor</th>
                    <th className="px-2 py-2 font-medium">Observação</th>
                    <th className="px-4 py-2 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pedidosSemNota.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                        Nenhum pedido com {data.config.staleDays}+ dias sem nota.
                      </td>
                    </tr>
                  )}
                  {data.pedidosSemNota.map((p) => (
                    <tr key={p.pedidoId} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-zinc-800 dark:text-zinc-100">#{p.pedido}</div>
                        {p.empresa && <div className="text-[11px] text-zinc-400">{p.empresa}</div>}
                      </td>
                      <td className="px-2 py-2.5">{p.cliente ?? '—'}</td>
                      <td className="px-2 py-2.5 text-zinc-500">{p.vendedor ?? '—'}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        {dia(p.data)}
                        <span
                          className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            (p.dias ?? 0) >= 40 ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'
                          }`}
                        >
                          {p.dias}d
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{brl(p.valor)}</td>
                      <td className="px-2 py-2.5 text-xs">
                        <div className="text-amber-700 dark:text-amber-400">{p.observacao}</div>
                        {p.nota && <div className="mt-0.5 text-zinc-500">Sua nota: {p.nota}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            className={btnGhost}
                            onClick={() => {
                              const nota = window.prompt('Observação para este pedido:', p.nota ?? '');
                              if (nota !== null) reviewOrder.mutate({ id: p.pedidoId, nota });
                            }}
                          >
                            Observação
                          </button>
                          <button
                            className={btnGhost}
                            title="Pedido que não depende da nota do fornecedor (estoque, outro fornecedor…)"
                            onClick={() => {
                              const nota = window.prompt('Por que este pedido não precisa de nota do fornecedor? (opcional)', '');
                              if (nota !== null) reviewOrder.mutate({ id: p.pedidoId, noInvoiceNeeded: true, nota });
                            }}
                          >
                            Não precisa de NF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null}
      </div>

      {viewing && (
        <InvoiceViewer
          invoiceId={viewing}
          onClose={() => setViewing(null)}
          onLink={setLinking}
          onXml={downloadXml}
        />
      )}

      {adjusting && (
        <AdjustmentDialog
          pedido={adjusting}
          month={month}
          onClose={() => setAdjusting(null)}
          onChanged={refresh}
        />
      )}

      {linking && (
        <LinkDialog
          invoice={linking}
          onClose={() => setLinking(null)}
          onDone={() => {
            setLinking(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

const btnGhost =
  'inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800';

function Kpi({ label, value, hint, strong, warn }: { label: string; value: string; hint?: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="text-xs text-zinc-500">{label}</div>
      <div
        className={`mt-1 text-2xl font-bold tabular-nums ${
          warn ? 'text-amber-600 dark:text-amber-400' : strong ? 'text-primary' : 'text-zinc-900 dark:text-zinc-100'
        }`}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-zinc-400">{hint}</div>}
    </div>
  );
}

function UploadResult({ r, onClose }: { r: UploadReport; onClose: () => void }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-100">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          {r.notas} nota(s) de {r.arquivos} arquivo(s) · {r.novas} nova(s), {r.atualizadas} já existia(m)
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <span className={`rounded-full px-2 py-0.5 ${STATUS.vinculada.cls}`}>{r.vinculadas} vinculada(s)</span>
        <span className={`rounded-full px-2 py-0.5 ${STATUS.divergente.cls}`}>{r.divergentes} para conferir</span>
        <span className={`rounded-full px-2 py-0.5 ${STATUS.sem_vinculo.cls}`}>{r.semVinculo} sem vínculo</span>
        {r.erros.length > 0 && <span className={`rounded-full px-2 py-0.5 ${STATUS.ignorada.cls}`}>{r.erros.length} arquivo(s) com erro</span>}
      </div>
      {r.erros.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-red-600 dark:text-red-400">
          {r.erros.slice(0, 10).map((e) => (
            <li key={e.arquivo}>
              {e.arquivo}: {e.erro}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InvoiceTable({
  rows,
  month,
  empty,
  onLink,
  onReview,
  onXml,
  onView,
  onQuickLink,
  linking,
}: {
  rows: FiscalInvoiceRow[];
  /** Vincula a nota ao pedido sugerido (1 clique). */
  onQuickLink: (invoiceId: string, s: Sugestao) => void;
  linking: boolean;
  /** Mês exibido (AAAA-MM): marca notas de pedidos de outro mês. */
  month: string;
  empty: string;
  onLink: (r: FiscalInvoiceRow) => void;
  onReview: (id: string, acao: 'confirmar' | 'ignorar' | 'reabrir', nota?: string | null) => void;
  onXml: (id: string, numero: string | null) => void;
  onView: (id: string) => void;
}) {
  return (
    <table className="w-full min-w-[980px] text-sm">
      <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
        <tr>
          <th className="px-4 py-2 font-medium">Nota</th>
          <th className="px-2 py-2 font-medium">Emitente</th>
          <th className="px-2 py-2 text-right font-medium">Valor</th>
          <th className="px-2 py-2 font-medium">Referência na nota</th>
          <th className="px-2 py-2 font-medium">Pedido</th>
          <th className="px-2 py-2 font-medium">Observação</th>
          <th className="px-4 py-2 text-right font-medium">Ações</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
              {empty}
            </td>
          </tr>
        )}
        {rows.map((n) => (
          <tr key={n.id} className="border-t border-zinc-100 align-top dark:border-zinc-800">
            <td className="px-4 py-2.5">
              <button
                className="font-medium text-zinc-800 underline-offset-2 hover:text-primary hover:underline dark:text-zinc-100"
                onClick={() => onView(n.id)}
                title="Ver a nota"
              >
                NF {n.numero ?? '—'}
              </button>
              <div className="text-[11px] text-zinc-400">{dia(n.emissao)}</div>
              <span className={`mt-1 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${STATUS[n.status].cls}`}>
                {STATUS[n.status].label}
              </span>
            </td>
            <td className="px-2 py-2.5 text-zinc-600 dark:text-zinc-300">{n.emitente ?? '—'}</td>
            <td className="px-2 py-2.5 text-right tabular-nums">{brl(n.valor)}</td>
            <td className="px-2 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-300">{n.referencia ?? '—'}</td>
            <td className="px-2 py-2.5">
              {n.pedido ? (
                <div>
                  <div className="font-medium">
                    #{n.pedido.numero}
                    {n.mesPedido && n.mesPedido !== month && (
                      <span className="ml-1.5 rounded bg-sky-50 px-1 text-[10px] font-normal text-sky-700 dark:bg-sky-500/10 dark:text-sky-400">
                        pedido de {mesLabel(n.mesPedido)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {n.pedido.cliente ?? '—'} · {brl(n.pedido.valor)}
                  </div>
                </div>
              ) : n.sugestoes?.length ? (
                <div className="space-y-1">
                  {n.sugestoes.slice(0, 2).map((s, i) => (
                    <div key={s.pedidoId} className={i > 0 ? 'opacity-75' : ''}>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-primary">{i === 0 ? 'Sugestão' : 'Outra opção'}</div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">#{s.numero}</span>
                        {s.parcial && (
                          <span className="rounded bg-violet-50 px-1 text-[10px] text-violet-700 dark:bg-violet-500/10 dark:text-violet-400">parcial</span>
                        )}
                        <button
                          className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                          disabled={linking}
                          onClick={() => onQuickLink(n.id, s)}
                          title={`Vincular a nota ao pedido #${s.numero}`}
                        >
                          <Link2 className="h-3 w-3" /> Vincular
                        </button>
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {s.cliente ?? '—'} · {brl(s.valor)}
                      </div>
                      <div className="text-[10px] text-zinc-400">{s.motivos.join(' · ')}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-zinc-400">—</span>
              )}
            </td>
            <td className="max-w-xs px-2 py-2.5 text-xs">
              {n.alerta && (
                <div className="flex gap-1 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{n.alerta}</span>
                </div>
              )}
              {n.nota && <div className="mt-0.5 text-zinc-500">Sua nota: {n.nota}</div>}
              {n.matchedBy === 'manual' && <div className="mt-0.5 text-[11px] text-zinc-400">validada manualmente</div>}
            </td>
            <td className="px-4 py-2.5 text-right">
              <div className="flex flex-wrap justify-end gap-1.5">
                <button className={btnGhost} onClick={() => onView(n.id)}>
                  <Eye className="h-3.5 w-3.5" /> Ver nota
                </button>
                {n.status !== 'ignorada' && (
                  <button className={btnGhost} onClick={() => onLink(n)}>
                    <Link2 className="h-3.5 w-3.5" /> {n.pedido ? 'Trocar pedido' : 'Vincular'}
                  </button>
                )}
                {n.status === 'divergente' && n.pedido && (
                  <button
                    className={btnGhost}
                    onClick={() => {
                      const nota = window.prompt('Confirmar o vínculo. Observação (opcional):', '');
                      if (nota !== null) onReview(n.id, 'confirmar', nota);
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar
                  </button>
                )}
                {n.status !== 'ignorada' ? (
                  <button
                    className={btnGhost}
                    onClick={() => {
                      const nota = window.prompt('Ignorar esta nota (não é de pedido de cliente). Motivo:', '');
                      if (nota !== null) onReview(n.id, 'ignorar', nota);
                    }}
                  >
                    Ignorar
                  </button>
                ) : (
                  <button className={btnGhost} onClick={() => onReview(n.id, 'reabrir')}>
                    <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                  </button>
                )}
                <button className={btnGhost} title="Baixar XML" onClick={() => onXml(n.id, n.numero)}>
                  <FileCode2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LinkDialog({ invoice, onClose, onDone }: { invoice: FiscalInvoiceRow; onClose: () => void; onDone: () => void }) {
  const firstNumber = invoice.referencia?.match(/\d{3,7}/)?.[0] ?? '';
  const [q, setQ] = useState(firstNumber);
  const [nota, setNota] = useState(invoice.nota ?? '');
  const { data: results, isFetching } = useQuery({
    queryKey: ['fiscal-close-search', q],
    queryFn: () => fiscalCloseService.searchOrders(q),
    enabled: q.trim().length >= 2,
  });
  const { data: sugestoes, isLoading: loadingSug } = useQuery({
    queryKey: ['fiscal-close', 'suggestions', invoice.id],
    queryFn: () => fiscalCloseService.suggestions(invoice.id),
  });
  const link = useMutation({
    mutationFn: (o: { id: string } | null) => fiscalCloseService.link(invoice.id, o?.id ?? null, nota),
    onSuccess: () => {
      toast.success('Vínculo salvo');
      onDone();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao vincular'),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Vincular NF {invoice.numero}</h2>
            <p className="text-xs text-zinc-500">
              {brl(invoice.valor)} · referência: <span className="font-mono">{invoice.referencia ?? '—'}</span>
            </p>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Sugestões</div>
          {loadingSug ? (
            <div className="text-xs text-zinc-400">procurando pedidos parecidos…</div>
          ) : !sugestoes?.length ? (
            <div className="text-xs text-zinc-400">Nenhum pedido parecido. Busque abaixo pelo número ou cliente.</div>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-md border border-primary/20 bg-primary/5">
              {sugestoes.map((s) => (
                <button
                  key={s.pedidoId}
                  disabled={link.isPending}
                  onClick={() => link.mutate({ id: s.pedidoId })}
                  className="flex w-full items-start justify-between gap-2 border-b border-primary/10 px-3 py-2 text-left text-sm last:border-0 hover:bg-primary/10"
                >
                  <span>
                    <b>#{s.numero}</b> · {s.cliente ?? '—'}
                    {s.parcial && (
                      <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">parcial</span>
                    )}
                    <span className="block text-[11px] text-zinc-500">
                      {dia(s.data)}
                      {s.empresa ? ` · ${s.empresa}` : ''} · {s.motivos.join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-300">{brl(s.valor)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative mt-4">
          <Search className="absolute left-2.5 top-2 h-4 w-4 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Número do pedido ou nome do cliente"
            autoFocus
            className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          />
        </div>
        <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-zinc-100 dark:border-zinc-800">
          {isFetching && <div className="p-3 text-xs text-zinc-400">buscando…</div>}
          {!isFetching && (results ?? []).length === 0 && <div className="p-3 text-xs text-zinc-400">Nenhum pedido encontrado.</div>}
          {(results ?? []).map((o) => (
            <button
              key={o.id}
              disabled={link.isPending}
              onClick={() => link.mutate(o)}
              className="flex w-full items-center justify-between gap-2 border-b border-zinc-50 px-3 py-2 text-left text-sm last:border-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800"
            >
              <span>
                <b>#{o.numero}</b> · {o.cliente ?? '—'}
                <span className="block text-[11px] text-zinc-500">
                  {dia(o.data)} · {o.situacao ?? '—'}
                  {o.empresa ? ` · ${o.empresa}` : ''}
                </span>
              </span>
              <span className="tabular-nums text-zinc-600 dark:text-zinc-300">{brl(o.valor)}</span>
            </button>
          ))}
        </div>
        <label className="mt-3 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Observação (opcional)</label>
        <input
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
        {invoice.pedido && (
          <button onClick={() => link.mutate(null)} disabled={link.isPending} className="mt-3 text-xs text-red-600 hover:underline">
            Desvincular do pedido #{invoice.pedido.numero}
          </button>
        )}
      </div>
    </div>
  );
}

function ConfigPanel({ startDate, staleDays, onSaved }: { startDate: string; staleDays: number; onSaved: () => void }) {
  const [start, setStart] = useState(new Date(startDate).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
  const [days, setDays] = useState(String(staleDays));
  const save = useMutation({
    mutationFn: () => fiscalCloseService.updateConfig({ startDate: start, staleDays: Number(days) }),
    onSuccess: () => {
      toast.success('Configuração salva');
      onSaved();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao salvar'),
  });
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Controlar pedidos a partir de</label>
        <input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className="mt-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Dias sem nota até alertar</label>
        <input
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="mt-1 w-24 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </div>
      <button
        onClick={() => save.mutate()}
        disabled={save.isPending}
        className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
      </button>
    </div>
  );
}

/** Pedidos criados no mês × nota(s) da fábrica (qualquer emissão): venda × custo × margem. */
function MonthOrdersTable({
  rows,
  month,
  onView,
  onNote,
  onNoInvoice,
  onInvoicing,
  onAdjust,
  locked,
}: {
  rows: MonthOrder[];
  month: string;
  onView: (invoiceId: string) => void;
  onNote: (p: MonthOrder) => void;
  onNoInvoice: (p: MonthOrder, value: boolean) => void;
  /** true = faturamento completo; false = aguardar outra nota; null = automático. */
  onInvoicing: (p: MonthOrder, value: boolean | null) => void;
  /** Abre o diálogo de abatimento de custo do pedido. */
  onAdjust: (p: MonthOrder) => void;
  /** Mês fechado: esconde as ações que alteram custo/pendências. */
  locked?: boolean;
}) {
  // Margem do total: só pedidos com faturamento completo (parcial fica de fora).
  const total = rows.reduce(
    (a, p) => {
      const conta = p.custo != null && !p.margemProvisoria;
      return {
        venda: a.venda + p.venda,
        custo: a.custo + (conta ? (p.custo ?? 0) : 0),
        vendaComNota: a.vendaComNota + (conta ? p.venda : 0),
      };
    },
    { venda: 0, custo: 0, vendaComNota: 0 },
  );
  const margemPct = total.vendaComNota > 0 ? ((total.vendaComNota - total.custo) / total.vendaComNota) * 100 : null;
  const pctCls = (v: number | null) =>
    v == null
      ? 'text-zinc-400'
      : v < 20
        ? 'text-red-600 dark:text-red-400'
        : v < 40
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400';

  return (
    <table className="w-full min-w-[1060px] text-sm">
      <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
        <tr>
          <th className="px-4 py-2 font-medium">Pedido</th>
          <th className="px-2 py-2 font-medium">Cliente</th>
          <th className="px-2 py-2 font-medium">Vendedor</th>
          <th className="px-2 py-2 font-medium">Nota(s) da fábrica</th>
          <th className="px-2 py-2 text-right font-medium">Venda</th>
          <th className="px-2 py-2 text-right font-medium">Custo NF</th>
          <th className="px-2 py-2 text-right font-medium">Margem</th>
          <th className="px-2 py-2 text-right font-medium">%</th>
          <th className="px-4 py-2 text-right font-medium">Situação</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={9} className="px-4 py-8 text-center text-zinc-400">
              Nenhum pedido neste filtro.
            </td>
          </tr>
        )}
        {rows.map((p) => (
          <tr key={p.pedidoId} className="border-t border-zinc-100 align-top dark:border-zinc-800">
            <td className="px-4 py-2.5">
              <div className="font-medium text-zinc-800 dark:text-zinc-100">#{p.pedido}</div>
              <div className="text-[11px] text-zinc-400">
                {dia(p.data)}
                {p.empresa ? ` · ${p.empresa}` : ''}
              </div>
            </td>
            <td className="px-2 py-2.5">{p.cliente ?? '—'}</td>
            <td className="px-2 py-2.5 text-zinc-500">{p.vendedor ?? '—'}</td>
            <td className="px-2 py-2.5 text-xs">
              {p.notas.length === 0 ? (
                <span className="text-zinc-400">—</span>
              ) : (
                p.notas.map((n) => (
                  <div key={n.id} className="whitespace-nowrap">
                    <button
                      className="inline-flex items-center gap-1 font-medium text-zinc-700 underline-offset-2 hover:text-primary hover:underline dark:text-zinc-200"
                      onClick={() => onView(n.id)}
                      title="Ver a nota"
                    >
                      <Eye className="h-3.5 w-3.5" /> NF {n.numero ?? '—'}
                    </button>{' '}
                    · {dia(n.emissao)} · {brl(n.valor)}
                    {n.outroMes && (
                      <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-700 dark:bg-sky-500/10 dark:text-sky-400">
                        emitida em outro mês
                      </span>
                    )}
                  </div>
                ))
              )}
              {p.faturamento && p.faturamento.itensPedido != null && (
                <div
                  className={`mt-0.5 text-[11px] ${p.faturamento.status === 'parcial' ? 'text-violet-600 dark:text-violet-400' : 'text-zinc-400'}`}
                  title="Soma das quantidades dos itens das notas × itens do pedido no Tiny"
                >
                  {p.faturamento.itensNotas.toLocaleString('pt-BR')} de {p.faturamento.itensPedido.toLocaleString('pt-BR')} itens faturados
                </div>
              )}
              {p.itensFaltando && p.itensFaltando.length > 0 && <FaltaList itens={p.itensFaltando} />}
            </td>
            <td className="px-2 py-2.5 text-right tabular-nums">{brl(p.venda)}</td>
            <td className="px-2 py-2.5 text-right tabular-nums text-zinc-500">
              {p.custo != null ? brl(p.custo) : '—'}
              {p.abatimentos > 0 && p.custoNotas != null && (
                <div
                  className="whitespace-nowrap text-[10px] text-emerald-600 dark:text-emerald-400"
                  title={p.ajustes.map((a) => `${brl(a.valor)} — ${a.motivo}`).join('\n')}
                >
                  NF {brl(p.custoNotas)} − abat. {brl(p.abatimentos)}
                </div>
              )}
            </td>
            <td
              className={`px-2 py-2.5 text-right font-medium tabular-nums ${p.margemProvisoria ? 'italic text-zinc-400' : ''}`}
              title={p.margemProvisoria ? 'Margem provisória: faltam notas deste pedido (fora da margem do mês)' : undefined}
            >
              {p.margem != null ? brl(p.margem) : '—'}
            </td>
            <td
              className={`px-2 py-2.5 text-right font-semibold tabular-nums ${p.margemProvisoria ? 'italic text-zinc-400' : pctCls(p.margemPct)}`}
            >
              {p.margemPct != null ? `${p.margemPct.toLocaleString('pt-BR')}%` : '—'}
              {p.margemProvisoria && <div className="text-[10px] font-normal not-italic">provisória</div>}
            </td>
            <td className="px-4 py-2.5 text-right">
              <span className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${PED_STATUS[p.status].cls}`}>
                {PED_STATUS[p.status].label}
                {(p.status === 'aguardando' || p.status === 'sem_nota') && p.dias != null ? ` · ${p.dias}d` : ''}
              </span>
              {p.observacao && <div className="mt-0.5 text-[11px] text-zinc-500">{p.observacao}</div>}
              {p.nota && <div className="mt-0.5 text-[11px] text-zinc-500">Sua nota: {p.nota}</div>}
              {p.faturamento && !locked && (
                <div className="mt-1 flex flex-wrap justify-end gap-1">
                  <button
                    className={btnGhost}
                    title="Abatimento concedido pela fábrica (ex.: nota com produto diferente) — reduz o custo do pedido"
                    onClick={() => onAdjust(p)}
                  >
                    {p.ajustes.length ? `Abatimento (${p.ajustes.length})` : 'Abatimento'}
                  </button>
                  {p.faturamento.status === 'parcial' ? (
                    <button
                      className={btnGhost}
                      title="A fábrica já faturou tudo (ex.: agrupou itens numa nota): entra na margem do mês"
                      onClick={() => onInvoicing(p, true)}
                    >
                      Faturamento completo
                    </button>
                  ) : (
                    <button
                      className={btnGhost}
                      title="Ainda falta nota da fábrica para este pedido: sai da margem do mês até completar"
                      onClick={() => onInvoicing(p, false)}
                    >
                      Aguardar outra nota
                    </button>
                  )}
                  {p.faturamento.origem === 'manual' && (
                    <button
                      className={btnGhost}
                      title="Volta a decidir pelos itens do pedido × itens das notas"
                      onClick={() => onInvoicing(p, null)}
                    >
                      Automático
                    </button>
                  )}
                </div>
              )}
              {!locked && (p.status === 'aguardando' || p.status === 'sem_nota' || p.status === 'dispensado') && (
                <div className="mt-1 flex justify-end gap-1">
                  <button className={btnGhost} onClick={() => onNote(p)}>
                    Observação
                  </button>
                  <button className={btnGhost} onClick={() => onNoInvoice(p, p.status !== 'dispensado')}>
                    {p.status === 'dispensado' ? 'Precisa de NF' : 'Não precisa de NF'}
                  </button>
                </div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
      {rows.length > 0 && (
        <tfoot>
          <tr className="border-t-2 border-zinc-200 font-semibold dark:border-zinc-700">
            <td className="px-4 py-2.5" colSpan={4}>
              Total {mesLabel(month)} ({rows.length} pedidos)
            </td>
            <td className="px-2 py-2.5 text-right tabular-nums">{brl(total.venda)}</td>
            <td className="px-2 py-2.5 text-right tabular-nums">{brl(total.custo)}</td>
            <td className="px-2 py-2.5 text-right tabular-nums">{brl(total.vendaComNota - total.custo)}</td>
            <td className={`px-2 py-2.5 text-right tabular-nums ${pctCls(margemPct)}`}>
              {margemPct != null ? `${(Math.round(margemPct * 10) / 10).toLocaleString('pt-BR')}%` : '—'}
            </td>
            <td className="px-4 py-2.5 text-right text-[11px] font-normal text-zinc-400">
              custo e margem só de pedidos com faturamento completo
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** "Falta: 3× Nicho 40cm · 1× Painel" (lista curta; o resto no tooltip). */
function FaltaList({ itens }: { itens: Array<{ descricao: string | null; quantidade: number }> }) {
  const txt = itens.map((i) => `${i.quantidade.toLocaleString('pt-BR')}× ${i.descricao ?? 'item'}`);
  return (
    <div className="mt-0.5 max-w-xs text-[11px] text-violet-700 dark:text-violet-400" title={txt.join('\n')}>
      <span className="font-semibold">Falta:</span> {txt.slice(0, 3).join(' · ')}
      {txt.length > 3 ? ` · +${txt.length - 3}` : ''}
    </div>
  );
}

/** Fila de pedidos com faturamento parcial (todos os meses), mais atrasados primeiro. */
function PartialTable({
  rows,
  alertaDias,
  onView,
  onComplete,
  onNote,
}: {
  rows: PartialOrder[];
  alertaDias: number;
  onView: (invoiceId: string) => void;
  onComplete: (p: PartialOrder) => void;
  onNote: (p: PartialOrder) => void;
}) {
  return (
    <div>
      <div className="border-b border-zinc-100 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800">
        Pedidos em que a fábrica faturou só parte dos itens. Em vermelho: sem nota nova há {alertaDias}+ dias — vale cobrar a
        fábrica. Se a fábrica juntou itens numa nota, use “Faturamento completo”.
      </div>
      <table className="w-full min-w-[980px] text-sm">
        <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
          <tr>
            <th className="px-4 py-2 font-medium">Pedido</th>
            <th className="px-2 py-2 font-medium">Cliente</th>
            <th className="px-2 py-2 font-medium">Notas recebidas</th>
            <th className="px-2 py-2 font-medium">O que falta</th>
            <th className="px-2 py-2 text-right font-medium">Venda</th>
            <th className="px-2 py-2 font-medium">Última nota</th>
            <th className="px-4 py-2 text-right font-medium">Ações</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                Nenhum pedido com faturamento parcial.
              </td>
            </tr>
          )}
          {rows.map((p) => (
            <tr key={p.pedidoId} className={`border-t border-zinc-100 align-top dark:border-zinc-800 ${p.atrasado ? 'bg-red-50/40 dark:bg-red-950/10' : ''}`}>
              <td className="px-4 py-2.5">
                <div className="font-medium text-zinc-800 dark:text-zinc-100">#{p.pedido}</div>
                <div className="text-[11px] text-zinc-400">
                  {dia(p.data)}
                  {p.empresa ? ` · ${p.empresa}` : ''}
                </div>
              </td>
              <td className="px-2 py-2.5">
                {p.cliente ?? '—'}
                {p.vendedor && <div className="text-[11px] text-zinc-400">{p.vendedor}</div>}
              </td>
              <td className="px-2 py-2.5 text-xs">
                {p.notas.map((n) => (
                  <div key={n.id} className="whitespace-nowrap">
                    <button
                      className="inline-flex items-center gap-1 font-medium text-zinc-700 underline-offset-2 hover:text-primary hover:underline dark:text-zinc-200"
                      onClick={() => onView(n.id)}
                    >
                      <Eye className="h-3.5 w-3.5" /> NF {n.numero ?? '—'}
                    </button>{' '}
                    · {dia(n.emissao)} · {brl(n.valor)}
                  </div>
                ))}
                {p.faturamento.itensPedido != null && (
                  <div className="mt-0.5 text-[11px] text-violet-600 dark:text-violet-400">
                    {p.faturamento.itensNotas.toLocaleString('pt-BR')} de {p.faturamento.itensPedido.toLocaleString('pt-BR')} itens faturados
                  </div>
                )}
              </td>
              <td className="px-2 py-2.5 text-xs">
                {p.itensFaltando?.length ? (
                  <ul className="space-y-0.5 text-violet-700 dark:text-violet-400">
                    {p.itensFaltando.map((i, k) => (
                      <li key={k}>
                        {i.quantidade.toLocaleString('pt-BR')}× {i.descricao ?? 'item'}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-zinc-500">{p.observacao}</span>
                )}
                {p.nota && <div className="mt-0.5 text-[11px] text-zinc-500">Sua nota: {p.nota}</div>}
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums">{brl(p.venda)}</td>
              <td className="px-2 py-2.5 text-xs">
                <div>{dia(p.ultimaNota)}</div>
                {p.diasUltimaNota != null && (
                  <div className={p.atrasado ? 'font-semibold text-red-600 dark:text-red-400' : 'text-zinc-400'}>
                    há {p.diasUltimaNota} dia{p.diasUltimaNota === 1 ? '' : 's'}
                    {p.atrasado ? ' · cobrar a fábrica' : ''}
                  </div>
                )}
              </td>
              <td className="px-4 py-2.5 text-right">
                <div className="flex flex-wrap justify-end gap-1">
                  <button className={btnGhost} onClick={() => onNote(p)}>
                    Observação
                  </button>
                  <button className={btnGhost} onClick={() => onComplete(p)} title="A fábrica já faturou tudo (agrupou itens numa nota)">
                    Faturamento completo
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "R$ 1.234,56" / "1234,56" / "1234.56" → número. */
function parseValor(s: string): number {
  const t = s.replace(/[^\d,.-]/g, '');
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Abatimento de custo concedido pela fábrica para um pedido (ex.: nota com
 * produto diferente; a diferença é descontada em faturas futuras). Mostra a
 * margem antes/depois para conferir que volta ao normal.
 */
function AdjustmentDialog({
  pedido,
  month,
  onClose,
  onChanged,
}: {
  pedido: MonthOrder;
  month: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [ajustes, setAjustes] = useState<Ajuste[]>(pedido.ajustes);
  const [valorTxt, setValorTxt] = useState('');
  const [motivo, setMotivo] = useState('');
  const [jaDescontado, setJaDescontado] = useState(false);
  const [mes, setMes] = useState(month);
  const custoNotas = pedido.custoNotas ?? 0;
  const valor = parseValor(valorTxt);
  const abatAtual = ajustes.reduce((s, a) => s + a.valor, 0);
  const margem = (abat: number) => {
    const custo = Math.max(0, custoNotas - abat);
    return pedido.venda > 0 ? ((pedido.venda - custo) / pedido.venda) * 100 : null;
  };
  const pctTxt = (v: number | null) => (v == null ? '—' : `${(Math.round(v * 10) / 10).toLocaleString('pt-BR')}%`);
  const novoAbat = abatAtual + (Number.isFinite(valor) && valor > 0 ? valor : 0);

  const add = useMutation({
    mutationFn: () =>
      fiscalCloseService.addAdjustment(pedido.pedidoId, {
        valor,
        motivo: motivo.trim(),
        abatidoMes: jaDescontado ? mes : null,
      }),
    onSuccess: (a) => {
      setAjustes((xs) => [...xs, a]);
      setValorTxt('');
      setMotivo('');
      setJaDescontado(false);
      toast.success('Abatimento registrado');
      onChanged();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao registrar o abatimento'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => fiscalCloseService.deleteAdjustment(id),
    onSuccess: (_r, id) => {
      setAjustes((xs) => xs.filter((x) => x.id !== id));
      toast.success('Abatimento removido');
      onChanged();
    },
    onError: () => toast.error('Falha ao remover'),
  });
  const podeSalvar = Number.isFinite(valor) && valor > 0 && motivo.trim().length >= 3 && (!jaDescontado || /^\d{4}-\d{2}$/.test(mes));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Abatimento · pedido #{pedido.pedido}</h2>
            <p className="text-xs text-zinc-500">
              {pedido.cliente ?? '—'} · venda {brl(pedido.venda)} · notas {brl(custoNotas)}
            </p>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        {ajustes.length > 0 && (
          <div className="mt-4">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Abatimentos registrados</div>
            <ul className="divide-y divide-zinc-100 rounded-md border border-zinc-100 text-sm dark:divide-zinc-800 dark:border-zinc-800">
              {ajustes.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-2 px-3 py-2">
                  <div>
                    <b className="tabular-nums">{brl(a.valor)}</b> — {a.motivo}
                    <div className="text-[11px] text-zinc-500">
                      {a.abatidoMes ? `descontado na fatura de ${mesLabel(a.abatidoMes)}` : 'a descontar em fatura futura'}
                    </div>
                  </div>
                  <button
                    className="text-xs text-red-600 hover:underline disabled:opacity-50"
                    disabled={remove.isPending}
                    onClick={() => window.confirm('Remover este abatimento?') && remove.mutate(a.id)}
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 grid gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Valor do abatimento (R$)</label>
            <input
              value={valorTxt}
              onChange={(e) => setValorTxt(e.target.value)}
              placeholder="ex.: 450,00"
              inputMode="decimal"
              autoFocus
              className="mt-1 w-40 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Motivo</label>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={2}
              placeholder="ex.: NF 20929 veio com produto diferente do pedido — fábrica concedeu crédito da diferença"
              className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={jaDescontado} onChange={(e) => setJaDescontado(e.target.checked)} />
              Já foi descontado na fatura de
            </label>
            <input
              type="month"
              value={mes}
              disabled={!jaDescontado}
              onChange={(e) => setMes(e.target.value)}
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/50 dark:text-zinc-300">
            Custo {brl(Math.max(0, custoNotas - abatAtual))} → <b>{brl(Math.max(0, custoNotas - novoAbat))}</b> · margem{' '}
            {pctTxt(margem(abatAtual))} → <b>{pctTxt(margem(novoAbat))}</b>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              Sem “já descontado”, o valor fica na lista “a descontar” da Fatura da fábrica até você marcar a fatura em que a fábrica abateu.
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button className={btnGhost} onClick={onClose}>
            Fechar
          </button>
          <button
            disabled={!podeSalvar || add.isPending}
            onClick={() => add.mutate()}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Registrar abatimento
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fatura da fábrica do mês: notas − abatimentos descontados = a pagar; e os abatimentos ainda a descontar. */
function FaturaResumo({
  month,
  valorNotas,
  valorAbatido,
  valorAPagar,
  abatidos,
  pendentes,
  onSet,
  busy,
}: {
  month: string;
  valorNotas: number;
  valorAbatido: number;
  valorAPagar: number;
  abatidos: AjusteComPedido[];
  pendentes: AjusteComPedido[];
  onSet: (a: AjusteComPedido, abatidoMes: string | null) => void;
  busy: boolean;
}) {
  const totalPend = pendentes.reduce((s, a) => s + a.valor, 0);
  const linha = (a: AjusteComPedido, acao: ReactNode) => (
    <li key={a.id} className="flex items-start justify-between gap-2 py-1.5">
      <div>
        <b className="tabular-nums">{brl(a.valor)}</b> · pedido #{a.pedido.numero} {a.pedido.cliente ? `· ${a.pedido.cliente}` : ''}
        <div className="text-[11px] text-zinc-500">{a.motivo}</div>
      </div>
      {acao}
    </li>
  );
  return (
    <div className="border-b border-zinc-100 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <span className="text-zinc-500">Notas emitidas em {mesLabel(month)}</span>
        <b className="tabular-nums">{brl(valorNotas)}</b>
        <span className="text-zinc-400">−</span>
        <span className="text-zinc-500">abatimentos descontados</span>
        <b className="tabular-nums text-emerald-600 dark:text-emerald-400">{brl(valorAbatido)}</b>
        <span className="text-zinc-400">=</span>
        <span className="text-zinc-500">a pagar</span>
        <b className="tabular-nums text-zinc-900 dark:text-zinc-100">{brl(valorAPagar)}</b>
      </div>
      {(abatidos.length > 0 || pendentes.length > 0) && (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              A descontar (todos os meses) · {brl(totalPend)}
            </div>
            {pendentes.length === 0 ? (
              <div className="mt-1 text-xs text-zinc-400">Nenhum abatimento pendente.</div>
            ) : (
              <ul className="mt-1 divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
                {pendentes.map((a) =>
                  linha(
                    a,
                    <button className={btnGhost} disabled={busy} onClick={() => onSet(a, month)} title="A fábrica descontou este valor na fatura deste mês">
                      Descontado em {mesLabel(month)}
                    </button>,
                  ),
                )}
              </ul>
            )}
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Descontados nesta fatura · {brl(valorAbatido)}
            </div>
            {abatidos.length === 0 ? (
              <div className="mt-1 text-xs text-zinc-400">Nenhum abatimento descontado neste mês.</div>
            ) : (
              <ul className="mt-1 divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
                {abatidos.map((a) =>
                  linha(
                    a,
                    <button className={btnGhost} disabled={busy} onClick={() => onSet(a, null)}>
                      Desfazer
                    </button>,
                  ),
                )}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
