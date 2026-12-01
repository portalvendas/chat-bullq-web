'use client';

/**
 * Tela "Pedidos & Propostas" (Tiny ERP). Filtro de período, cards de totais +
 * card por vendedor, abas Pedidos/Propostas com o LEAD vinculado e os ITENS
 * num subcampo expansível (buscados sob demanda no Tiny).
 *
 * Regra de negócio (padrão): pedidos = só venda efetiva — exclui Cancelado/
 * Dados Incompletos, exclui origem marketplace (ML/Shopee/Magalu/Amazon) e só
 * natureza de operação "Venda". Aplicado no backend.
 */
import { useState, useEffect, type MouseEvent, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShoppingCart,
  FileText,
  ChevronRight,
  ChevronDown,
  Loader2,
  User,
  Phone,
  Link2Off,
  Link2,
  Search,
  X,
  Users,
  MessageSquare,
  PhoneCall,
  Pencil,
  TrendingUp,
  TrendingDown,
  Minus,
  UserX,
  CalendarDays,
  Clock,
  Paperclip,
  AlertCircle,
  Check,
  Sparkles,
  Download,
} from 'lucide-react';
import {
  tinyService,
  type TinyOrderRow,
  type TinyPeriod,
  type TinyVendors,
  type TinyReceipt,
  type LeadEntrada,
} from '@/features/tiny/services/tiny.service';
import { pipelinesService } from '@/features/pipelines/services/pipelines.service';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth-store';

function brl(v: number | null | undefined): string {
  if (v == null) return '—';
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function fmtDate(v: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}
function situacaoCls(s: string | null): string {
  const t = (s ?? '').toLowerCase();
  if (/aprovad|faturad|conclu|entregu|paga/.test(t))
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
  if (/cancel|não aprov|nao aprov|não entreg/.test(t))
    return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
  return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
}

// ── Períodos ─────────────────────────────────────────────────────────
type PeriodKey = 'hoje' | 'ontem' | '7d' | '30d' | 'mes' | 'tudo' | 'custom';
const PERIOD_LABELS: Record<PeriodKey, string> = {
  hoje: 'Hoje',
  ontem: 'Ontem',
  '7d': '7 dias',
  '30d': '30 dias',
  mes: 'Este mês',
  tudo: 'Tudo',
  custom: 'Personalizado',
};
function periodRange(k: PeriodKey, customFrom?: string, customTo?: string): TinyPeriod {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);
  switch (k) {
    case 'hoje':
      return { from: startOfDay(now).toISOString(), to: endOfDay(now).toISOString() };
    case 'ontem': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: startOfDay(y).toISOString(), to: endOfDay(y).toISOString() };
    }
    case '7d': {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      return { from: startOfDay(s).toISOString(), to: endOfDay(now).toISOString() };
    }
    case '30d': {
      const s = new Date(now);
      s.setDate(s.getDate() - 29);
      return { from: startOfDay(s).toISOString(), to: endOfDay(now).toISOString() };
    }
    case 'mes': {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: startOfDay(s).toISOString(), to: endOfDay(now).toISOString() };
    }
    case 'custom': {
      if (!customFrom || !customTo) return {};
      const f = new Date(`${customFrom}T00:00:00`);
      const t = new Date(`${customTo}T00:00:00`);
      if (isNaN(f.getTime()) || isNaN(t.getTime())) return {};
      const [a, b] = f <= t ? [f, t] : [t, f];
      return { from: startOfDay(a).toISOString(), to: endOfDay(b).toISOString() };
    }
    default:
      return {};
  }
}

/** % de variação entre atual e anterior. previous=0 → 100% se cresceu, senão 0. */
function calcTrend(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

/** Chip de variação vs período anterior (seta + % + verde/vermelho). */
function TrendBadge({ value }: { value: number }) {
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-medium text-zinc-400">
        <Minus className="h-3 w-3" /> 0%
      </span>
    );
  }
  const Icon = value > 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${
        value > 0 ? 'text-green-600' : 'text-red-500'
      }`}
    >
      <Icon className="h-3 w-3" />
      {Math.abs(value)}%
    </span>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  trend,
}: {
  icon: typeof ShoppingCart;
  label: string;
  value: string;
  sub?: string;
  /** Variação % vs período anterior. undefined = esconde o chip (ex.: "Tudo"). */
  trend?: number;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
        <Icon className="h-4 w-4" />
        {label}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{value}</span>
        {trend !== undefined && <TrendBadge value={trend} />}
      </div>
      {sub && <div className="mt-0.5 text-xs text-zinc-400">{sub}</div>}
    </div>
  );
}

/** Linha de resumo (label + valor) no rodapé dos itens. */
function ResumoLinha({
  label,
  note,
  value,
  strong,
}: {
  label: string;
  /** Texto discreto ao lado do label (ex.: "12%"). */
  note?: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between ${
        strong ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-500'
      }`}
    >
      <span>
        {label}
        {note && <span className="ml-1 text-zinc-400">({note})</span>}
      </span>
      <span className={`tabular-nums ${strong ? 'font-bold' : 'font-medium'}`}>{value}</span>
    </div>
  );
}

/** Linha de resumo com valor textual (forma de recebimento, conta, etc.). */
function ResumoInfo({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-zinc-500">
      <span>{label}</span>
      <span className="truncate text-right font-medium text-zinc-700 dark:text-zinc-300">
        {value}
      </span>
    </div>
  );
}

/** Itens do documento + resumo financeiro — busca lazy ao expandir. */
function ItemsSubTable({ docId }: { docId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['tiny-items', docId],
    queryFn: () => tinyService.items(docId),
    staleTime: 5 * 60_000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-4 py-3 text-xs text-zinc-400">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> carregando itens…
      </div>
    );
  }
  const items = data?.items ?? [];
  const r = data?.resumo;
  if (items.length === 0 && !r?.total) {
    return <div className="px-4 py-3 text-xs text-zinc-400">Sem itens.</div>;
  }
  return (
    <div className="px-4 py-3">
      {items.length > 0 && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-zinc-400">
              <th className="pb-1 font-medium">Produto</th>
              <th className="pb-1 text-right font-medium">Qtd</th>
              <th className="pb-1 text-right font-medium">Unit.</th>
              <th className="pb-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="text-zinc-700 dark:text-zinc-300">
            {items.map((it, i) => (
              <tr key={i} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1.5">
                  {it.descricao}
                  {it.sku && <span className="ml-1 text-zinc-400">({it.sku})</span>}
                </td>
                <td className="py-1.5 text-right tabular-nums">{it.quantidade}</td>
                <td className="py-1.5 text-right tabular-nums">{brl(it.valorUnitario)}</td>
                <td className="py-1.5 text-right font-medium tabular-nums">{brl(it.valorTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Resumo financeiro do pedido */}
      {r && (
        <div className="ml-auto mt-3 max-w-xs space-y-1 border-t border-zinc-200 pt-2 text-xs dark:border-zinc-700">
          {r.totalProdutos != null && (
            <ResumoLinha label="Produtos" value={brl(r.totalProdutos)} />
          )}
          {r.desconto != null && r.desconto > 0 && (
            <ResumoLinha
              label="Desconto"
              note={
                r.descontoPercent && r.descontoPercent > 0
                  ? `${r.descontoPercent.toLocaleString('pt-BR', {
                      maximumFractionDigits: 2,
                    })}%`
                  : undefined
              }
              value={`- ${brl(r.desconto)}`}
            />
          )}
          {r.frete != null && r.frete > 0 && (
            <ResumoLinha label="Frete" value={brl(r.frete)} />
          )}
          {r.outrasDespesas != null && r.outrasDespesas > 0 && (
            <ResumoLinha label="Outras despesas" value={brl(r.outrasDespesas)} />
          )}
          {r.total != null && (
            <ResumoLinha label="Total do pedido" value={brl(r.total)} strong />
          )}
          {r.condicaoPagamento && (
            <div className="flex items-center justify-between pt-1 text-zinc-500">
              <span>Pagamento</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {r.condicaoPagamento}
              </span>
            </div>
          )}
          {(r.formaRecebimento || r.meioPagamento || r.contaBancaria) && (
            <div className="mt-1 space-y-1 border-t border-zinc-100 pt-1 dark:border-zinc-800">
              {r.formaRecebimento && (
                <ResumoInfo
                  label="Forma de recebimento"
                  value={
                    r.meioPagamento
                      ? `${r.formaRecebimento} · ${r.meioPagamento}`
                      : r.formaRecebimento
                  }
                />
              )}
              {r.contaBancaria && (
                <ResumoInfo label="Conta bancária" value={r.contaBancaria} />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Popover de busca pra vincular MANUALMENTE um lead ao pedido/orçamento quando
 * o match automático não achou. Busca por nome/telefone/CPF/e-mail.
 */
function LeadLinker({
  docId,
  defaultQuery,
  onClose,
  onLinked,
}: {
  docId: string;
  defaultQuery: string;
  onClose: () => void;
  onLinked: () => void;
}) {
  const [q, setQ] = useState(defaultQuery);
  const [debounced, setDebounced] = useState(defaultQuery.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data: results, isFetching } = useQuery({
    queryKey: ['tiny-lead-search', debounced],
    queryFn: () => tinyService.searchLeads(debounced),
    enabled: debounced.length >= 2,
    staleTime: 30_000,
  });
  const linkMut = useMutation({
    mutationFn: (contactId: string) => tinyService.setLead(docId, contactId),
    onSuccess: () => {
      onLinked();
      onClose();
    },
  });
  return (
    <div
      className="absolute left-0 top-full z-20 mt-1 w-72 rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 rounded-md border border-zinc-200 px-2 py-1 dark:border-zinc-700">
        <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nome, telefone, CPF ou e-mail…"
          className="w-full bg-transparent text-xs text-zinc-800 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
        />
        <button type="button" onClick={onClose} title="Fechar">
          <X className="h-3.5 w-3.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200" />
        </button>
      </div>
      <div className="mt-1 max-h-56 overflow-y-auto">
        {debounced.length < 2 ? (
          <p className="px-2 py-3 text-[11px] text-zinc-400">Digite ao menos 2 caracteres.</p>
        ) : isFetching ? (
          <p className="flex items-center gap-1 px-2 py-3 text-[11px] text-zinc-400">
            <Loader2 className="h-3 w-3 animate-spin" /> buscando…
          </p>
        ) : results && results.length > 0 ? (
          results.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={linkMut.isPending}
              onClick={() => linkMut.mutate(c.id)}
              className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-zinc-100 disabled:opacity-60 dark:hover:bg-zinc-800"
            >
              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                {c.name || '(sem nome)'}
              </span>
              <span className="text-[10px] text-zinc-400">
                {[c.phone, c.email].filter(Boolean).join(' · ') || '—'}
              </span>
            </button>
          ))
        ) : (
          <p className="px-2 py-3 text-[11px] text-zinc-400">Nenhum lead encontrado.</p>
        )}
      </div>
      {linkMut.isError && (
        <p className="px-2 pt-1 text-[10px] text-red-500">Falha ao vincular. Tente de novo.</p>
      )}
    </div>
  );
}

function OrderRow({
  row,
  vendorOptions,
  showEmpresa = false,
}: {
  row: TinyOrderRow;
  vendorOptions?: TinyVendors;
  /** Mostra o selo da empresa (só quando há mais de uma conta do Tiny). */
  showEmpresa?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const [editingVend, setEditingVend] = useState(false);
  const qc = useQueryClient();
  const vendMut = useMutation({
    mutationFn: (v: string | null) => tinyService.setVendedor(row.id, v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tiny-orders'] });
      qc.invalidateQueries({ queryKey: ['tiny-summary'] });
      qc.invalidateQueries({ queryKey: ['tiny-vendors'] });
      setEditingVend(false);
    },
  });
  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['tiny-orders'] });
    qc.invalidateQueries({ queryKey: ['tiny-summary'] });
  };
  const unlinkMut = useMutation({
    mutationFn: () => tinyService.setLead(row.id, null),
    onSuccess: () => invalidateAll(),
  });
  const router = useRouter();
  const [calling, setCalling] = useState(false);
  const [callErr, setCallErr] = useState<string | null>(null);

  // "Chamar": resolve (ou inicia) a conversa do lead e navega pro inbox.
  async function handleChamar(e: MouseEvent) {
    e.stopPropagation();
    if (calling) return;
    setCalling(true);
    setCallErr(null);
    try {
      const { conversationId } = await tinyService.openConversation(row.id);
      router.push(`/inbox?conversationId=${conversationId}`);
    } catch (err: any) {
      setCallErr(
        err?.response?.data?.message || 'Não foi possível abrir a conversa.',
      );
      setCalling(false);
    }
  }

  return (
    <>
      <tr
        className="cursor-pointer border-t border-zinc-100 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/40"
        onClick={() => setOpen((o) => !o)}
      >
        <td className="py-2 pl-2 pr-1 align-middle">
          {open ? (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-zinc-400" />
          )}
        </td>
        <td className="py-2 pr-3 font-medium text-zinc-800 dark:text-zinc-200">
          #{row.numero ?? row.tinyId}
          {showEmpresa && row.empresa && (
            <span
              title="Empresa (conta do Tiny) do documento"
              className="mt-0.5 block w-fit rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {row.empresa}
            </span>
          )}
        </td>
        <td className="py-2 pr-3">
          <div className="flex flex-col items-start gap-1">
            {row.situacao && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${situacaoCls(row.situacao)}`}>
                {row.situacao}
              </span>
            )}
            {row.kind === 'PEDIDO' && (
              <ComprovanteBadge status={row.comprovanteStatus} />
            )}
          </div>
        </td>
        <td className="py-2 pr-3 text-xs text-zinc-500">{fmtDate(row.data)}</td>
        <td className="relative py-2 pr-3">
          {row.lead ? (
            <div className="flex flex-col">
              <span className="inline-flex items-center gap-1 text-sm text-zinc-800 dark:text-zinc-200">
                <User className="h-3.5 w-3.5 text-zinc-400" />
                {row.lead.name || 'Lead'}
                {(row.matchedBy === 'name_partial' || row.matchedBy === 'name') && (
                  <span
                    title="Vínculo por semelhança de nome — confira se é o lead certo"
                    className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                  >
                    aprox.
                  </span>
                )}
              </span>
              {row.lead.phone && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Phone className="h-3 w-3" /> {row.lead.phone}
                </span>
              )}
              {row.lead.conversationId ? (
                <Link
                  href={`/inbox?conversationId=${row.lead.conversationId}`}
                  onClick={(e) => e.stopPropagation()}
                  className="mt-0.5 inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  <MessageSquare className="h-3 w-3" /> Ver conversa
                </Link>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleChamar}
                    disabled={calling}
                    className="mt-0.5 inline-flex w-fit items-center gap-1 text-[11px] font-medium text-emerald-600 hover:underline disabled:opacity-60 dark:text-emerald-400"
                    title="Procurar uma conversa deste lead ou iniciar uma nova no WhatsApp"
                  >
                    {calling ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <PhoneCall className="h-3 w-3" />
                    )}
                    {calling ? 'Abrindo…' : 'Chamar'}
                  </button>
                  {callErr && (
                    <span className="text-[10px] text-red-500">{callErr}</span>
                  )}
                </>
              )}
              <div
                className="mt-0.5 flex items-center gap-2 text-[10px] text-zinc-400"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setLinking(true)}
                  className="hover:text-zinc-600 hover:underline dark:hover:text-zinc-300"
                >
                  trocar
                </button>
                <span>·</span>
                <button
                  type="button"
                  disabled={unlinkMut.isPending}
                  onClick={() => unlinkMut.mutate()}
                  className="hover:text-red-500 hover:underline disabled:opacity-60"
                >
                  desvincular
                </button>
              </div>
            </div>
          ) : (
            <div
              className="flex flex-col gap-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                <Link2Off className="h-3.5 w-3.5" />
                {row.clienteNome ? `${row.clienteNome} (sem lead)` : 'sem lead'}
              </span>
              <button
                type="button"
                onClick={() => setLinking(true)}
                className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <Link2 className="h-3 w-3" /> Vincular lead
              </button>
            </div>
          )}
          {linking && (
            <LeadLinker
              docId={row.id}
              defaultQuery={row.clienteNome ?? ''}
              onClose={() => setLinking(false)}
              onLinked={invalidateAll}
            />
          )}
        </td>
        <td
          className="py-2 pr-3 text-xs tabular-nums text-zinc-500"
          title="Dias entre a data do orçamento/pedido e a última mensagem enviada ao cliente"
        >
          {row.diasOrcamentoUltimaMsg == null
            ? '—'
            : `${row.diasOrcamentoUltimaMsg} d`}
        </td>
        <td
          className="py-2 pr-3 text-xs text-zinc-500"
          onClick={(e) => e.stopPropagation()}
        >
          {editingVend ? (
            <select
              autoFocus
              defaultValue={row.vendedor ?? ''}
              disabled={vendMut.isPending}
              onChange={(e) => vendMut.mutate(e.target.value || null)}
              onBlur={() => setEditingVend(false)}
              className="rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
            >
              <option value="">Sem vendedor</option>
              {(vendorOptions?.vendedores ?? []).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              {row.vendedor &&
                !(vendorOptions?.vendedores ?? []).includes(row.vendedor) && (
                  <option value={row.vendedor}>{row.vendedor}</option>
                )}
            </select>
          ) : (
            <button
              type="button"
              onClick={() => setEditingVend(true)}
              className="group inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              title="Editar vendedor"
            >
              {vendMut.isPending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Pencil className="h-3 w-3 text-zinc-300 group-hover:text-zinc-500" />
              )}
              {row.vendedor || '—'}
            </button>
          )}
        </td>
        <td className="py-2 pr-3 text-right font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
          {brl(row.valor)}
        </td>
      </tr>
      {open && (
        <tr className="bg-zinc-50/60 dark:bg-zinc-900/40">
          <td colSpan={8}>
            <ItemsSubTable docId={row.id} />
            {row.kind === 'PEDIDO' && (
              <ComprovantesSection docId={row.id} total={row.valor} />
            )}
          </td>
        </tr>
      )}
    </>
  );
}

/** Pílula de status do comprovante na linha do pedido. */
function ComprovanteBadge({
  status,
}: {
  status?: 'sem' | 'parcial' | 'confere' | 'excedente' | 'na';
}) {
  if (!status || status === 'na') return null;
  const map: Record<string, { label: string; cls: string }> = {
    sem: {
      label: 'Sem comprovante',
      cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
    },
    parcial: {
      label: 'Comprov. parcial',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
    },
    excedente: {
      label: 'Comprov. acima do total',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
    },
    confere: {
      label: 'Comprovante OK',
      cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    },
  };
  const m = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${m.cls}`}
    >
      {status === 'confere' ? (
        <Check className="h-3 w-3" />
      ) : (
        <AlertCircle className="h-3 w-3" />
      )}
      {m.label}
    </span>
  );
}

const METODO_LABEL: Record<string, string> = {
  pix: 'Pix',
  cartao: 'Cartão',
  parcelamento: 'Parcelamento',
  boleto: 'Boleto',
  transferencia: 'Transferência',
  dinheiro: 'Dinheiro',
  outro: 'Outro',
  desconhecido: 'Não identificado',
};

/** Seção de comprovantes do pedido (upload, lista, soma vs total, editar). */
function ComprovantesSection({
  docId,
  total,
}: {
  docId: string;
  total: number | null;
}) {
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const { data: receipts = [], isLoading } = useQuery({
    queryKey: ['tiny-receipts', docId],
    queryFn: () => tinyService.listReceipts(docId),
  });

  const soma = receipts.reduce((s, r) => s + (r.valor ?? 0), 0);
  const diff = total != null ? soma - total : null;
  const confere = diff != null && Math.abs(diff) <= 0.01;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tiny-receipts', docId] });
    qc.invalidateQueries({ queryKey: ['tiny-orders'] });
  };

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const r = await tinyService.uploadReceipt(docId, file);
      if (r.ehComprovante === false) {
        toast.warning(
          'O arquivo não parece ser um comprovante de pagamento — confira.',
        );
      } else {
        toast.success('Comprovante anexado e lido.');
      }
      refresh();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || 'Não foi possível anexar o comprovante.',
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
          <Paperclip className="h-4 w-4" /> Comprovantes de pagamento
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/40">
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Paperclip className="h-3.5 w-3.5" />
          )}
          {uploading ? 'Enviando…' : 'Anexar comprovante'}
          <input
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            disabled={uploading}
            onChange={handleFile}
          />
        </label>
      </div>

      {isLoading ? (
        <div className="py-4 text-center text-zinc-400">
          <Loader2 className="mx-auto h-4 w-4 animate-spin" />
        </div>
      ) : receipts.length === 0 ? (
        <p className="py-2 text-xs text-zinc-400">
          Nenhum comprovante anexado. Pedido sem comprovante informado.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {receipts.map((r) => (
            <ReceiptRow key={r.id} docId={docId} receipt={r} onChange={refresh} />
          ))}
        </ul>
      )}

      {receipts.length > 0 && (
        <div className="mt-2 flex items-center justify-end gap-3 text-xs">
          <span className="text-zinc-500">
            Soma dos comprovantes:{' '}
            <strong className="tabular-nums text-zinc-800 dark:text-zinc-200">
              {brl(soma)}
            </strong>{' '}
            · Total do pedido:{' '}
            <strong className="tabular-nums text-zinc-800 dark:text-zinc-200">
              {brl(total)}
            </strong>
          </span>
          {diff != null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                confere
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
              }`}
            >
              {confere ? (
                <>
                  <Check className="h-3 w-3" /> Confere
                </>
              ) : (
                <>
                  <AlertCircle className="h-3 w-3" />
                  {diff < 0 ? `Falta ${brl(Math.abs(diff))}` : `Excede ${brl(diff)}`}
                </>
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Uma linha de comprovante: arquivo, método/valor/data editáveis, remover. */
function ReceiptRow({
  docId,
  receipt,
  onChange,
}: {
  docId: string;
  receipt: TinyReceipt;
  onChange: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [metodo, setMetodo] = useState(receipt.metodo ?? '');
  const [valor, setValor] = useState(
    receipt.valor != null ? String(receipt.valor) : '',
  );
  const [data, setData] = useState(
    receipt.dataPagamento ? receipt.dataPagamento.slice(0, 10) : '',
  );
  const [parcelas, setParcelas] = useState(
    receipt.parcelas != null ? String(receipt.parcelas) : '',
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await tinyService.updateReceipt(docId, receipt.id, {
        metodo: metodo || null,
        valor: valor.trim() === '' ? null : Number(valor.replace(',', '.')),
        dataPagamento: data || null,
        parcelas: parcelas.trim() === '' ? null : Math.trunc(Number(parcelas)),
      });
      toast.success('Comprovante atualizado.');
      setEditing(false);
      onChange();
    } catch {
      toast.error('Não foi possível atualizar.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm('Remover este comprovante?')) return;
    try {
      await tinyService.deleteReceipt(docId, receipt.id);
      onChange();
    } catch {
      toast.error('Não foi possível remover.');
    }
  }

  const metodoLabel = receipt.metodo
    ? METODO_LABEL[receipt.metodo] ?? receipt.metodo
    : '—';

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
      <a
        href={receipt.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
      >
        <FileText className="h-3.5 w-3.5" />
        {receipt.fileName || 'Comprovante'}
      </a>

      {editing ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={metodo}
            onChange={(e) => setMetodo(e.target.value)}
            className="rounded-md border border-zinc-300 px-1.5 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
          >
            <option value="">Forma…</option>
            {Object.entries(METODO_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="Valor"
            className="w-24 rounded-md border border-zinc-300 px-1.5 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="number"
            min={1}
            value={parcelas}
            onChange={(e) => setParcelas(e.target.value)}
            placeholder="Parc."
            title="Nº de parcelas"
            className="w-16 rounded-md border border-zinc-300 px-1.5 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className="rounded-md border border-zinc-300 px-1.5 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-60"
          >
            {saving ? '…' : 'Salvar'}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-md px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-zinc-600 dark:text-zinc-300">
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium dark:bg-zinc-800">
            {metodoLabel}
            {receipt.parcelas && receipt.parcelas > 1
              ? ` · ${receipt.parcelas}x`
              : ''}
          </span>
          <span className="tabular-nums">{brl(receipt.valor)}</span>
          {receipt.dataPagamento && (
            <span className="text-zinc-400">
              {fmtDate(receipt.dataPagamento)}
            </span>
          )}
          {receipt.statusExtracao === 'falhou' && (
            <span className="text-[10px] text-amber-600">
              não li automaticamente — preencha à mão
            </span>
          )}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-100"
            title="Editar"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={remove}
            className="text-zinc-400 hover:text-red-500"
            title="Remover"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </li>
  );
}

function convPct(a: number, b: number): number | null {
  return b > 0 ? (a / b) * 100 : null;
}
function convPctLabel(v: number | null): string {
  return v == null
    ? '—'
    : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

/** Uma taxa do funil: rótulo, % e "num / den". */
function ConversionRow({
  label,
  num,
  den,
  denLabel,
  value,
}: {
  label: string;
  num: number;
  den: number;
  denLabel: string;
  /** Opcional: conversão também em R$ (valor pedidos / valor propostas). */
  value?: { num: number; den: number };
}) {
  const p = convPct(num, den);
  const pv = value ? convPct(value.num, value.den) : null;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-zinc-600 dark:text-zinc-300">{label}</span>
        <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
          {convPctLabel(p)}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.min(100, p ?? 0)}%` }}
          />
        </div>
        <span className="whitespace-nowrap text-[11px] tabular-nums text-zinc-400">
          {num.toLocaleString('pt-BR')} / {den.toLocaleString('pt-BR')} {denLabel}
        </span>
      </div>
      {value && (
        <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
          <span>
            em valor (R$):{' '}
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">
              {convPctLabel(pv)}
            </span>
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {brl(value.num)} / {brl(value.den)}
          </span>
        </div>
      )}
    </div>
  );
}

export default function TinyOrdersPage({
  embedded = false,
  from,
  to,
}: {
  embedded?: boolean;
  from?: string;
  to?: string;
}) {
  // Quando embutido no Dashboard, o período vem de fora (filtro único).
  const controlled = embedded && !!from && !!to;
  const [tab, setTab] = useState<'PEDIDO' | 'ORCAMENTO'>('PEDIDO');
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState<PeriodKey>('tudo');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [vendedor, setVendedor] = useState(''); // '' = todos; '__sem__' = sem vendedor
  const [channels, setChannels] = useState<string[]>([]); // [] = todos os canais (origem)
  const [empresa, setEmpresa] = useState(''); // '' = todas as empresas (contas do Tiny)
  const empresas = empresa ? [empresa] : [];
  const [comprovante, setComprovante] = useState(''); // '' = todos; sem|parcial|confere|excedente
  const [leadsOpen, setLeadsOpen] = useState(false); // modal "leads sem resposta"
  const [unassignedOpen, setUnassignedOpen] = useState(false); // modal "leads sem vendedor"
  // modal "origem dos leads por canal": undefined = fechado; null = geral; string = vendedor
  const [channelFor, setChannelFor] = useState<string | null | undefined>(undefined);
  const range = controlled
    ? { from: from!, to: to! }
    : periodRange(period, customFrom, customTo);

  // IMPORTANTE: a queryKey precisa refletir o RANGE efetivamente buscado
  // (range.from/range.to), não o estado interno `period/customFrom/customTo`.
  // Quando a tela é embutida no Dashboard (`controlled`), o período vem por
  // prop (from/to) e o estado interno fica congelado — se a key dependesse
  // dele, o React Query serviria o cache e nunca refazia a busca ao trocar o
  // período. Keyar por range.from/range.to deixa esta aba consistente com
  // Atendimento/Comercial/Custos. `placeholderData` evita flicker na troca.
  const { data: summary } = useQuery({
    queryKey: ['tiny-summary', range.from, range.to, vendedor, channels, empresa],
    queryFn: () => tinyService.summary(range, vendedor || undefined, channels, empresas),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  // Opcoes do dropdown de vendedor -- independem do vendedor selecionado.
  const { data: vendorOptions } = useQuery({
    queryKey: ['tiny-vendors', range.from, range.to],
    queryFn: () => tinyService.vendors(range),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
  const { data: channelOptions } = useQuery({
    queryKey: ['tiny-lead-channels'],
    queryFn: () => tinyService.leadChannels(),
    staleTime: 300_000,
  });
  // Empresas = contas do Tiny conectadas (o filtro só aparece com 2 ou mais).
  const { data: tinyAccounts } = useQuery({
    queryKey: ['tiny-accounts'],
    queryFn: () => tinyService.accounts(),
    staleTime: 300_000,
  });
  const empresaOptions = (tinyAccounts ?? []).filter((a) => a.documents > 0 || a.connected);

  // Filtro de comprovante só se aplica a Pedidos.
  const comprovanteFiltro = tab === 'PEDIDO' ? comprovante : '';
  const { data: orders, isLoading } = useQuery({
    queryKey: [
      'tiny-orders',
      tab,
      page,
      range.from,
      range.to,
      vendedor,
      comprovanteFiltro,
      channels,
      empresa,
    ],
    queryFn: () =>
      tinyService.orders(
        tab,
        page,
        30,
        range,
        vendedor || undefined,
        comprovanteFiltro || undefined,
        channels,
        empresas,
      ),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });

  // Exporta o relatório com EXATAMENTE os filtros da tela.
  const [exporting, setExporting] = useState(false);
  async function handleExport() {
    try {
      setExporting(true);
      const blob = await tinyService.exportReport(range, vendedor || undefined, comprovante || undefined);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = (v?: string) => (v ? v.slice(0, 10) : 'tudo');
      a.href = url;
      a.download = `vendas_${d(range.from)}_a_${d(range.to)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Relatório exportado.');
    } catch {
      toast.error('Falha ao exportar o relatório.');
    } finally {
      setExporting(false);
    }
  }

  const qc = useQueryClient();
  const enrichMut = useMutation({
    mutationFn: () => tinyService.enrichContacts(),
    onSuccess: (r) => {
      toast.success(
        r.enriched > 0
          ? `${r.enriched} lead(s) enriquecido(s) com dados dos pedidos/orçamentos`
          : 'Nada novo para enriquecer — os leads já estão completos',
      );
      qc.invalidateQueries({ queryKey: ['tiny-orders'] });
    },
    onError: () => toast.error('Não foi possível enriquecer os leads agora.'),
  });

  const switchTab = (t: 'PEDIDO' | 'ORCAMENTO') => {
    setTab(t);
    setPage(1);
  };
  const switchPeriod = (p: PeriodKey) => {
    if (p === 'custom' && (!customFrom || !customTo)) {
      const now = new Date();
      const s = new Date(now);
      s.setDate(s.getDate() - 29);
      const iso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      setCustomFrom(iso(s));
      setCustomTo(iso(now));
    }
    setPeriod(p);
    setPage(1);
  };

  const rows = orders?.items ?? [];
  const totalPages = orders?.pagination.totalPages ?? 1;
  const vendors = summary?.porVendedor ?? [];

  return (
    <div className={embedded ? '' : 'h-full overflow-y-auto'}>
      <div className={embedded ? '' : 'mx-auto w-full max-w-6xl p-6'}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          {!embedded && (
            <div>
              <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                Pedidos &amp; Propostas
              </h1>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Vendas efetivas do Tiny ERP (sem marketplace/cancelados) vinculadas aos leads.
              </p>
            </div>
          )}
          {/* Filtro de período (oculto quando o Dashboard controla o período) */}
          {!controlled && (
            <div className="flex flex-wrap gap-1 rounded-lg border border-zinc-200 p-1 dark:border-zinc-800">
              {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((k) => (
                <button
                  key={k}
                  onClick={() => switchPeriod(k)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    period === k
                      ? 'bg-primary text-white'
                      : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {PERIOD_LABELS[k]}
                </button>
              ))}
            </div>
          )}
          {/* Filtro por vendedor */}
          <select
            value={vendedor}
            onChange={(e) => {
              setVendedor(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <option value="">Todos os vendedores</option>
            {(vendorOptions?.vendedores ?? []).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
            {vendorOptions?.hasSemVendedor && <option value="__sem__">Sem vendedor</option>}
          </select>
          {empresaOptions.length > 1 && (
            <select
              value={empresa}
              onChange={(e) => {
                setEmpresa(e.target.value);
                setPage(1);
              }}
              title="Filtrar por empresa (conta do Tiny)"
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <option value="">Todas as empresas</option>
              {empresaOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          )}
          <ChannelMultiSelect
            options={channelOptions ?? []}
            value={channels}
            onChange={(next) => {
              setChannels(next);
              setPage(1);
            }}
          />
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            title="Baixa em Excel o que está na tela, com os filtros aplicados: resumo, por vendedor, pedidos e propostas."
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Exportar relatório
          </button>
          <button
            type="button"
            onClick={() => enrichMut.mutate()}
            disabled={enrichMut.isPending}
            title="Preenche e-mail, CPF e endereço VAZIOS dos leads com os dados dos pedidos/orçamentos vinculados (não sobrescreve)."
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {enrichMut.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Enriquecer leads
          </button>
          {period === 'custom' && (
            <div className="flex w-full flex-wrap justify-end gap-2">
              <label className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                De
                <input
                  type="date"
                  value={customFrom}
                  max={customTo || undefined}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Até
                <input
                  type="date"
                  value={customTo}
                  min={customFrom || undefined}
                  onChange={(e) => {
                    setCustomTo(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </label>
            </div>
          )}
        </div>

        {/* Cards de totais */}
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            icon={ShoppingCart}
            label="Total em pedidos"
            value={brl(summary?.pedidos.total ?? 0)}
            sub={`${summary?.pedidos.count ?? 0} pedidos`}
            trend={
              summary?.previous
                ? calcTrend(summary.pedidos.total, summary.previous.pedidos.total)
                : undefined
            }
          />
          <StatCard
            icon={FileText}
            label="Total em propostas"
            value={brl(summary?.orcamentos.total ?? 0)}
            sub={`${summary?.orcamentos.count ?? 0} propostas`}
            trend={
              summary?.previous
                ? calcTrend(summary.orcamentos.total, summary.previous.orcamentos.total)
                : undefined
            }
          />
          <StatCard
            icon={ShoppingCart}
            label="Qtd. de pedidos"
            value={String(summary?.pedidos.count ?? 0)}
            trend={
              summary?.previous
                ? calcTrend(summary.pedidos.count, summary.previous.pedidos.count)
                : undefined
            }
          />
          <StatCard
            icon={FileText}
            label="Qtd. de propostas"
            value={String(summary?.orcamentos.count ?? 0)}
            trend={
              summary?.previous
                ? calcTrend(summary.orcamentos.count, summary.previous.orcamentos.count)
                : undefined
            }
          />
        </div>

        {/* Card de LEADS: leads/dia (vs período anterior) + sem resposta */}
        {summary && (
          <div className="mt-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
              <Users className="h-4 w-4" /> Leads
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <CalendarDays className="h-4 w-4" /> Leads/dia
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                    {summary.leads.perDay != null
                      ? summary.leads.perDay.toLocaleString('pt-BR', {
                          maximumFractionDigits: 1,
                        })
                      : '—'}
                  </span>
                  {summary.previous && summary.leads.perDay != null && (
                    <TrendBadge
                      value={calcTrend(
                        summary.leads.perDay,
                        summary.previous.leads.perDay,
                      )}
                    />
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  média no período ·{' '}
                  <button
                    type="button"
                    onClick={() => setChannelFor(null)}
                    className="font-medium text-primary hover:underline"
                    title="Ver a origem dos leads por canal e o tempo de resposta"
                  >
                    {summary.leads.count} leads · por canal
                  </button>
                  {summary.previous ? ' · vs período anterior' : ''}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <UserX className="h-4 w-4" /> Sem resposta
                </div>
                {summary.leads.noResponse > 0 ? (
                  <button
                    type="button"
                    onClick={() => setLeadsOpen(true)}
                    className="mt-1 text-2xl font-bold text-primary hover:underline"
                    title="Ver a lista de leads sem resposta"
                  >
                    {summary.leads.noResponse.toLocaleString('pt-BR')}
                  </button>
                ) : (
                  <div className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                    0
                  </div>
                )}
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  leads sem resposta do time no período
                  {summary.leads.noResponse > 0 && ' · clique para ver a lista'}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Card de conversão (funil) */}
        {summary && (
          <div className="mt-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
              <TrendingUp className="h-4 w-4" /> Conversão (funil)
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <ConversionRow
                label="Leads → Propostas"
                num={summary.orcamentos.count}
                den={summary.leads.count}
                denLabel="leads"
              />
              <ConversionRow
                label="Leads → Pedidos"
                num={summary.pedidos.count}
                den={summary.leads.count}
                denLabel="leads"
              />
              <ConversionRow
                label="Propostas → Pedidos"
                num={summary.pedidos.count}
                den={summary.orcamentos.count}
                denLabel="propostas"
                value={{ num: summary.pedidos.total, den: summary.orcamentos.total }}
              />
            </div>
            <p className="mt-3 text-[11px] text-zinc-400">
              Leads = criados no período (toda a base, não filtram por vendedor).
              Propostas e Pedidos seguem o filtro de vendedor selecionado.
            </p>
          </div>
        )}

        {/* Card por vendedor */}
        {vendors.length > 0 && (
          <div className="mt-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
              <Users className="h-4 w-4" /> Por vendedor
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
                  <tr>
                    <th className="pb-2 pr-3 font-medium">Vendedor</th>
                    <th className="pb-2 pr-3 text-right font-medium" title="Leads (cards) criados no período com o vendedor como responsável">Leads</th>
                    <th className="pb-2 pr-3 text-right font-medium" title="Pedidos ÷ leads do período">Lead → Pedido</th>
                    <th className="pb-2 pr-3 text-right font-medium">Pedidos</th>
                    <th className="pb-2 pr-3 text-right font-medium">R$ pedidos</th>
                    <th className="pb-2 pr-3 text-right font-medium">Propostas</th>
                    <th className="pb-2 pr-3 text-right font-medium">R$ propostas</th>
                    <th className="pb-2 pr-3 text-right font-medium" title="Propostas que viraram pedido (quantidade)">Conv.</th>
                    <th className="pb-2 pr-3 text-right font-medium" title="Conversão em valor: R$ pedidos ÷ R$ propostas">Conv. R$</th>
                    <th className="pb-2 text-right font-medium" title="Ticket médio por pedido">Ticket médio</th>
                  </tr>
                </thead>
                <tbody className="text-zinc-700 dark:text-zinc-300">
                  {vendors.map((v) => {
                    const convQtd =
                      v.propostasCount > 0 ? (v.pedidosCount / v.propostasCount) * 100 : null;
                    const convVal =
                      v.propostasTotal > 0 ? (v.pedidosTotal / v.propostasTotal) * 100 : null;
                    const ticket = v.pedidosCount > 0 ? v.pedidosTotal / v.pedidosCount : 0;
                    const leads = v.leadsCount ?? 0;
                    const convLead = leads > 0 ? (v.pedidosCount / leads) * 100 : null;
                    const fmtPct = (n: number | null) =>
                      n == null ? '—' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
                    const convColor =
                      convQtd == null
                        ? 'text-zinc-400'
                        : convQtd >= 40
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : convQtd >= 20
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400';
                    return (
                      <tr key={v.vendedor} className="border-t border-zinc-100 dark:border-zinc-800">
                        <td className="py-1.5 pr-3 font-medium text-zinc-800 dark:text-zinc-200">
                          {v.vendedor}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {v.vendedor === 'Sem vendedor' && leads > 0 ? (
                            <button
                              type="button"
                              onClick={() => setUnassignedOpen(true)}
                              className="font-semibold text-primary hover:underline"
                              title="Ver os leads sem vendedor e o motivo"
                            >
                              {leads}
                            </button>
                          ) : leads > 0 ? (
                            <button
                              type="button"
                              onClick={() => setChannelFor(v.vendedor)}
                              className="font-semibold text-primary hover:underline"
                              title="Ver a origem dos leads por canal e o tempo de resposta deste vendedor"
                            >
                              {leads}
                            </button>
                          ) : (
                            leads
                          )}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{fmtPct(convLead)}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{v.pedidosCount}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{brl(v.pedidosTotal)}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{v.propostasCount}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{brl(v.propostasTotal)}</td>
                        <td className={`py-1.5 pr-3 text-right font-semibold tabular-nums ${convColor}`}>
                          {fmtPct(convQtd)}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{fmtPct(convVal)}</td>
                        <td className="py-1.5 text-right tabular-nums">{brl(ticket)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] text-zinc-400">
              Leads = cards criados no período com o vendedor como responsável · Lead → Pedido = pedidos ÷ leads ·
              Conv. = propostas que viraram pedido (qtd) · Conv. R$ = R$ pedidos ÷ R$ propostas · Ticket médio = R$ pedidos ÷ nº de pedidos.
            </p>
          </div>
        )}

        {/* Abas */}
        <nav className="mt-8 flex items-end gap-1 border-b border-zinc-200 dark:border-zinc-800">
          {(
            [
              { k: 'PEDIDO', label: 'Pedidos', Icon: ShoppingCart },
              { k: 'ORCAMENTO', label: 'Propostas', Icon: FileText },
            ] as const
          ).map(({ k, label, Icon }) => (
            <button
              key={k}
              onClick={() => switchTab(k)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
                tab === k
                  ? 'border-primary text-primary'
                  : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
          {tab === 'PEDIDO' && (
            <div className="ml-auto flex items-center gap-2 pb-2 pr-1">
              <span className="text-[11px] text-zinc-400">Comprovante:</span>
              <select
                value={comprovante}
                onChange={(e) => {
                  setComprovante(e.target.value);
                  setPage(1);
                }}
                className="rounded-md border border-zinc-200 px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800"
              >
                <option value="">Todos</option>
                <option value="sem">Sem comprovante</option>
                <option value="parcial">Parcial (falta)</option>
                <option value="excedente">Excede o total</option>
                <option value="confere">Confere</option>
              </select>
            </div>
          )}
        </nav>

        {/* Tabela */}
        <div className="mt-4 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : rows.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-400">
              Nenhum {tab === 'PEDIDO' ? 'pedido' : 'proposta'} no período.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left text-[11px] uppercase tracking-wide text-zinc-400 dark:bg-zinc-900/50">
                <tr>
                  <th className="w-8 py-2 pl-2" />
                  <th className="py-2 pr-3 font-medium">Número</th>
                  <th className="py-2 pr-3 font-medium">Situação</th>
                  <th className="py-2 pr-3 font-medium">Data</th>
                  <th className="py-2 pr-3 font-medium">Lead vinculado</th>
                  <th className="py-2 pr-3 font-medium" title="Dias entre a data do orçamento/pedido e a última mensagem enviada ao cliente">Dias (orç.→últ. msg)</th>
                  <th className="py-2 pr-3 font-medium">Vendedor</th>
                  <th className="py-2 pr-3 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <OrderRow key={row.id} row={row} vendorOptions={vendorOptions} showEmpresa={empresaOptions.length > 1} />
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-zinc-400">
              Página {page} de {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>

      {unassignedOpen && (
        <LeadsUnassignedModal range={range} onClose={() => setUnassignedOpen(false)} />
      )}
      {channelFor !== undefined && (
        <LeadsByChannelModal range={range} vendedor={channelFor} onClose={() => setChannelFor(undefined)} />
      )}

      {leadsOpen && (
        <LeadsNoResponseModal
          range={range}
          channels={channels}
          onClose={() => setLeadsOpen(false)}
        />
      )}
    </div>
  );
}

/** Filtro multi-seleção por ORIGEM/canal do lead. [] = todos. */
function ChannelMultiSelect({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const label =
    value.length === 0
      ? 'Todos os canais'
      : value.length === 1
        ? value[0]
        : `${value.length} canais`;
  const toggle = (opt: string) =>
    onChange(value.includes(opt) ? value.filter((v) => v !== opt) : [...value, opt]);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Filtrar por origem/canal do lead"
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
      >
        <span className="max-w-[9rem] truncate">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-hidden
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 cursor-default"
          />
          <div className="absolute right-0 z-40 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => onChange([])}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Todos os canais
              {value.length === 0 && <Check className="h-3.5 w-3.5 text-primary" />}
            </button>
            <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
            {options.map((opt) => {
              const on = value.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggle(opt)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <span className="truncate">{opt}</span>
                  {on && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Modal com a lista dos LEADS SEM RESPOSTA do período (drill-down do card).
 * Mostra origem (WhatsApp x Card no funil) e, quando há conversa, link pro
 * inbox. Paginado (Anterior/Próxima).
 */
function LeadsNoResponseModal({
  range,
  channels,
  onClose,
}: {
  range: { from?: string; to?: string };
  channels?: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['tiny-leads-no-response', range.from, range.to, page, channels],
    queryFn: () => tinyService.leadsNoResponse(range, page, 50, channels),
    placeholderData: (prev) => prev,
  });
  // Canais de WhatsApp pra "Iniciar conversa" (precisa escolher o número).
  const { data: waChannels } = useQuery({
    queryKey: ['wa-channels'],
    queryFn: () => pipelinesService.listWhatsappChannels(),
    staleTime: 60_000,
  });

  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;

  async function doStart(cardId: string, channelId: string) {
    setPickerFor(null);
    setStartingId(cardId);
    try {
      const { conversationId } = await pipelinesService.startWhatsapp(
        cardId,
        channelId,
      );
      onClose();
      router.push(`/inbox?conversationId=${conversationId}`);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || 'Não foi possível iniciar a conversa.',
      );
      setStartingId(null);
    }
  }

  function handleStart(cardId: string) {
    const chs = waChannels ?? [];
    if (chs.length === 0) {
      toast.error('Nenhum canal de WhatsApp configurado para iniciar a conversa.');
      return;
    }
    if (chs.length === 1) {
      void doStart(cardId, chs[0].id);
      return;
    }
    // Vários números: abre o seletor inline pra escolher por qual enviar.
    setPickerFor((cur) => (cur === cardId ? null : cardId));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative z-50 flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 p-4 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <UserX className="h-5 w-5 text-zinc-500" />
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Leads sem resposta
              </h2>
              <p className="text-xs text-zinc-500">
                {total} lead{total === 1 ? '' : 's'} sem resposta humana no período (robô na 1ª mensagem conta como resposta)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:text-zinc-600"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              Nenhum lead sem resposta no período.
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((lead) => {
                const info = (
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
                        {lead.name || 'Lead'}
                      </span>
                      <OrigemBadge origem={lead.origem} />
                    </div>
                    <div className="mt-0.5 ml-5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
                      {lead.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" /> {lead.phone}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1" title="Quando o lead entrou no CRM">
                        <CalendarDays className="h-3 w-3" />
                        entrou {fmtDataHora(lead.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-1" title="Desde a última mensagem do cliente sem resposta (ou desde a entrada, se nunca houve contato)">
                        <Clock className="h-3 w-3" />
                        esperando desde {fmtDataHora(lead.lastContactAt)} ({fmtTempoSemContato(lead.lastContactAt)})
                      </span>
                    </div>
                    <div className="mt-0.5 ml-5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${lead.vendedor ? 'text-zinc-600 dark:text-zinc-300' : 'text-red-500'}`}
                        title="Vendedora atribuída ao lead"
                      >
                        <User className="h-3 w-3" />
                        {lead.vendedor ?? 'Sem vendedora'}
                      </span>
                      {lead.motivo && (
                        <span className="text-amber-600 dark:text-amber-400">{MOTIVO_SEM_RESPOSTA[lead.motivo]}</span>
                      )}
                    </div>
                  </div>
                );
                const chs = waChannels ?? [];
                return (
                  <li key={lead.cardId} className="rounded-md">
                    <div className="flex items-center justify-between gap-3 px-2 py-2.5">
                      {lead.conversationId ? (
                        <Link
                          href={`/inbox?conversationId=${lead.conversationId}`}
                          onClick={onClose}
                          className="min-w-0 flex-1"
                        >
                          {info}
                        </Link>
                      ) : (
                        info
                      )}
                      {lead.conversationId ? (
                        <Link
                          href={`/inbox?conversationId=${lead.conversationId}`}
                          onClick={onClose}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/40"
                        >
                          <MessageSquare className="h-3 w-3" /> Abrir inbox
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStart(lead.cardId)}
                          disabled={startingId === lead.cardId}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 px-2.5 py-1 text-[11px] font-medium text-emerald-600 hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-900/50 dark:text-emerald-400 dark:hover:bg-emerald-900/20"
                        >
                          {startingId === lead.cardId ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <PhoneCall className="h-3 w-3" />
                          )}
                          Iniciar conversa
                        </button>
                      )}
                    </div>
                    {/* Seletor de número quando há mais de um canal de WhatsApp */}
                    {pickerFor === lead.cardId && chs.length > 1 && (
                      <div className="mb-2 ml-7 mr-2 flex flex-wrap gap-1.5">
                        {chs.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => doStart(lead.cardId, ch.id)}
                            className="rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800/40"
                          >
                            Enviar por {ch.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-zinc-200 p-3 text-sm dark:border-zinc-800">
            <span className="text-zinc-400">
              Página {page} de {totalPages}
              {isFetching && !isLoading ? ' · atualizando…' : ''}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** "tempo sem contato" relativo (há X min/h/dias/meses). */
/** ISO → "26/10 14:32" (hoje: só a hora "14:32"), no fuso de São Paulo. */
function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  const tz = 'America/Sao_Paulo';
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: tz });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  if (dia(d) === dia(new Date())) return `hoje ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit' })} ${hora}`;
}

function fmtTempoSemContato(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `há ${d} dia${d > 1 ? 's' : ''}`;
  const mo = Math.floor(d / 30);
  return `há ${mo} ${mo > 1 ? 'meses' : 'mês'}`;
}

const ENTRADA_LABEL: Record<LeadEntrada, string> = {
  marketplace: 'Marketplace',
  lead_ads: 'Lead Ads',
  landing_page: 'Landing Page',
  whatsapp: 'WhatsApp',
  automacao: 'Automação',
  importacao: 'Importação',
  manual: 'Manual',
};

/**
 * Modal com os LEADS SEM VENDEDOR do período (drill-down do "Sem vendedor").
 * Topo: por que ficaram sem dono (motivo × quantidade) e em quais funis. Lista:
 * cada lead com funil/etapa, como entrou e o motivo, com atalho pro inbox ou
 * pro funil. Paginado.
 */
function LeadsUnassignedModal({
  range,
  onClose,
}: {
  range: { from?: string; to?: string };
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const { organizations, activeOrgId } = useAuthStore();
  const role = organizations.find((o) => o.id === activeOrgId)?.role;
  const isAdmin = role === 'OWNER' || role === 'ADMIN';
  const redistribute = useMutation({
    mutationFn: () => tinyService.redistributeUnassigned(range),
    onSuccess: (r) => {
      toast.success(
        r.assigned > 0
          ? `${r.assigned} lead(s) distribuído(s)${r.stillUnassigned ? ` · ${r.stillUnassigned} continuam sem vendedor (veja o motivo)` : ''}`
          : 'Nenhum lead pôde ser distribuído — veja o motivo de cada um.',
      );
      queryClient.invalidateQueries({ queryKey: ['tiny-leads-unassigned'] });
      queryClient.invalidateQueries({ queryKey: ['tiny-summary'] });
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.message || 'Não foi possível distribuir agora.'),
  });
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['tiny-leads-unassigned', range.from, range.to, page],
    queryFn: () => tinyService.leadsUnassigned(range, page, 50),
    placeholderData: (prev) => prev,
  });
  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative z-50 flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-2xl dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 p-4 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <UserX className="h-5 w-5 text-zinc-500" />
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Leads sem vendedor</h2>
              <p className="text-xs text-zinc-500">
                {total} lead{total === 1 ? '' : 's'} do período sem responsável no card
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && total > 0 && (
              <button
                type="button"
                disabled={redistribute.isPending}
                onClick={() => {
                  if (window.confirm('Aplicar a distribuição agora nos leads ABERTOS sem vendedor deste período? (Marketplace fica de fora.)')) {
                    redistribute.mutate();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                {redistribute.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />}
                Distribuir agora
              </button>
            )}
            <button onClick={onClose} className="rounded-md p-1 text-zinc-400 hover:text-zinc-600" aria-label="Fechar">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {data && (
          <div className="grid gap-4 border-b border-zinc-200 p-4 text-xs sm:grid-cols-2 dark:border-zinc-800">
            <div>
              <div className="mb-1.5 font-semibold uppercase tracking-wide text-zinc-400">Por que ficaram sem vendedor</div>
              <ul className="space-y-1">
                {data.breakdown.porMotivo.map((m) => (
                  <li key={m.motivo} className="flex items-start justify-between gap-3">
                    <span className="text-zinc-600 dark:text-zinc-300">{m.label}</span>
                    <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{m.count}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="mb-1.5 font-semibold uppercase tracking-wide text-zinc-400">Por funil</div>
              <ul className="space-y-1">
                {data.breakdown.porFunil.map((f) => (
                  <li key={f.pipeline} className="flex justify-between gap-3">
                    <span className="truncate text-zinc-600 dark:text-zinc-300">{f.pipeline}</span>
                    <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{f.count}</span>
                  </li>
                ))}
              </ul>
              {!data.distribution.enabled ? (
                <p className="mt-2 text-amber-600 dark:text-amber-400">
                  A distribuição de leads está desligada.{' '}
                  <Link href="/settings/distribuicao" className="underline" onClick={onClose}>Configurar</Link>
                </p>
              ) : data.distribution.funisSemRegra.length > 0 ? (
                <p className="mt-2 text-amber-600 dark:text-amber-400">
                  Funis sem regra de distribuição: {data.distribution.funisSemRegra.join(', ')}.{' '}
                  <Link href="/settings/distribuicao" className="underline" onClick={onClose}>Configurar</Link>
                </p>
              ) : null}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-400">Nenhum lead sem vendedor no período.</div>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((lead) => (
                <li key={lead.cardId} className="flex items-center justify-between gap-3 px-2 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">{lead.name || 'Lead'}</span>
                      <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {ENTRADA_LABEL[lead.entrada] ?? lead.entrada}
                      </span>
                    </div>
                    <div className="mt-0.5 ml-5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
                      <span>{lead.pipeline ?? 'Funil'} · {lead.stage ?? '—'}</span>
                      {lead.phone && (
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {lead.phone}</span>
                      )}
                      <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> criado {fmtTempoSemContato(lead.createdAt)}</span>
                    </div>
                    <div className="ml-5 mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">{lead.motivoLabel}</div>
                  </div>
                  {lead.conversationId ? (
                    <Link
                      href={`/inbox?conversationId=${lead.conversationId}`}
                      onClick={onClose}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/40"
                    >
                      <MessageSquare className="h-3 w-3" /> Abrir inbox
                    </Link>
                  ) : (
                    <Link
                      href={`/pipelines/${lead.pipelineId}`}
                      onClick={onClose}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800/40"
                    >
                      <FileText className="h-3 w-3" /> Abrir funil
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800">
            <span>
              Página {page} de {totalPages}
              {isFetching && <Loader2 className="ml-2 inline h-3 w-3 animate-spin" />}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-zinc-700"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const MOTIVO_SEM_RESPOSTA: Record<string, string> = {
  sem_contato: 'Ninguém fez contato',
  nunca_respondido: 'Escreveu e não teve resposta',
  apos_robo: 'Respondeu ao robô e ficou sem atendimento',
  aguardando_vendedor: 'Voltou a falar e não teve resposta',
};

/** Badge de origem do lead: WhatsApp (mensagem do lead) x Card (funil). */
function OrigemBadge({ origem }: { origem: 'whatsapp' | 'funil' }) {
  if (origem === 'whatsapp') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
        <MessageSquare className="h-3 w-3" /> WhatsApp
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
      <FileText className="h-3 w-3" /> Card
    </span>
  );
}

/** Minutos → "8 min" / "1h20" / "2d 3h". */
function fmtMinutes(m: number | null | undefined): string {
  if (m == null) return '—';
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return `${d}d${h ? ` ${h}h` : ''}`;
}

/** Origem dos leads por canal + tempo de resposta (geral ou de um vendedor). */
function LeadsByChannelModal({
  range,
  vendedor,
  onClose,
}: {
  range: { from?: string; to?: string };
  vendedor: string | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['tiny-leads-by-channel', range.from, range.to, vendedor],
    queryFn: () => tinyService.leadsByChannel(range, vendedor ?? undefined),
  });
  const max = Math.max(1, ...(data?.canais ?? []).map((c) => c.leads));
  const pctTxt = (v: number | null) =>
    v == null ? '—' : `${Math.round(v * 100)}%`;
  const rows = data ? [...data.canais, data.total] : [];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-5xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Origem dos leads {vendedor ? `· ${vendedor}` : '· todos os vendedores'}
          </h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-4 text-xs text-zinc-500">
          Tempo de resposta = da entrada do lead até a 1ª mensagem de uma pessoa da equipe (CRM, celular ou Salesbot
          disparado por ela). &quot;Expediente&quot; desconta noite, fim de semana e feriado. Propostas e pedidos =
          documentos do período (mesmo filtro dos cards), no canal de origem do lead do cliente.
        </p>
        {isLoading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        ) : !data || (data.total.leads === 0 && data.total.propostas === 0 && data.total.pedidos === 0) ? (
          <div className="py-8 text-center text-sm text-zinc-400">Nenhum lead no período.</div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="pb-2 pr-3 font-medium">Canal</th>
                <th className="pb-2 pr-3 text-right font-medium">Leads</th>
                <th className="pb-2 pr-3 text-right font-medium" title="Propostas do período (data da proposta) no canal do lead">
                  Propostas
                </th>
                <th className="pb-2 pr-3 text-right font-medium" title="Pedidos (venda efetiva) do período no canal do lead">
                  Pedidos
                </th>
                <th className="pb-2 pr-3 text-right font-medium" title="Mediana do tempo até a 1ª resposta, só horário de expediente">
                  Resposta (expediente)
                </th>
                <th className="pb-2 pr-3 text-right font-medium" title="Mediana em horário corrido">
                  Resposta (corrido)
                </th>
                <th className="pb-2 pr-3 text-right font-medium" title="Leads respondidos em até 15 min de expediente">
                  Até 15 min
                </th>
                <th className="pb-2 text-right font-medium">Sem resposta</th>
              </tr>
            </thead>
            <tbody className="text-zinc-700 dark:text-zinc-300">
              {rows.map((c) => {
                const total = c.canal === 'Total';
                return (
                  <tr
                    key={c.canal}
                    className={`border-t border-zinc-100 dark:border-zinc-800 ${total ? 'font-semibold' : ''}`}
                  >
                    <td className="py-2 pr-3">
                      <div>{c.canal}</div>
                      {!total && (
                        <div className="mt-1 h-1 w-full max-w-[140px] overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                          <div className="h-full bg-primary/70" style={{ width: `${(c.leads / max) * 100}%` }} />
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {c.leads}
                      {!total && data.total.leads > 0 && (
                        <span className="ml-1 text-[11px] font-normal text-zinc-400">
                          {Math.round((c.leads / data.total.leads) * 100)}%
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      <div>{c.propostas}</div>
                      <div className="text-[11px] font-normal text-zinc-400">{c.propostas ? brl(c.propostasValor) : '—'}</div>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      <div className={c.pedidos ? 'text-emerald-700 dark:text-emerald-400' : ''}>{c.pedidos}</div>
                      <div className="text-[11px] font-normal text-zinc-400">{c.pedidos ? brl(c.pedidosValor) : '—'}</div>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMinutes(c.medianaExpedienteMin)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-zinc-500">{fmtMinutes(c.medianaMin)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{pctTxt(c.ate15minPct)}</td>
                    <td className={`py-2 text-right tabular-nums ${c.semResposta > 0 ? 'text-red-600' : ''}`}>
                      {c.semResposta}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
