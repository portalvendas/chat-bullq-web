'use client';

/**
 * Visualizador da NF-e do fornecedor para conferência no Fechamento de faturas.
 * Painel lateral com: conferência nota × pedido (referência lida, nome, venda ×
 * custo), itens, totais, observação (com a referência destacada), transporte,
 * cobrança e protocolo. Os dados vêm do XML original salvo no upload
 * (GET /fiscal-close/invoices/:id).
 */
import { Fragment, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileCode2, Link2, Loader2, X, XCircle } from 'lucide-react';
import {
  fiscalCloseService,
  type FiscalInvoiceDetail,
  type FiscalInvoiceRow,
  type InvoiceStatus,
  type NfeParty,
} from '@/features/fiscal-close/services/fiscal-close.service';

const brl = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const qtd = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
/** Data do XML ("2026-10-03T10:00:00-03:00" ou "2026-10-03") → "03/10/2026". */
const dia = (v: string | null | undefined) => {
  if (!v) return '—';
  const d = new Date(v.length === 10 ? `${v}T12:00:00-03:00` : v);
  return isNaN(d.getTime()) ? v : d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
const diaHora = (v: string | null | undefined) => {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d.getTime())
    ? v
    : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
};
const docFmt = (v: string | null | undefined) => {
  if (!v) return '—';
  if (v.length === 14) return v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (v.length === 11) return v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v;
};
const chaveFmt = (v: string | null | undefined) => (v ? v.replace(/(\d{4})(?=\d)/g, '$1 ') : '—');

const STATUS: Record<InvoiceStatus, { label: string; cls: string }> = {
  vinculada: { label: 'Vinculada', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  divergente: { label: 'Conferir', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' },
  sem_vinculo: { label: 'Sem vínculo', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' },
  ignorada: { label: 'Ignorada', cls: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400' },
};

const btn =
  'inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800';

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Destaca no texto os trechos da referência do pedido (ex.: "HELENA 11914 BRASPRESS"). */
function Highlight({ text, needles }: { text: string; needles: string[] }) {
  const list = needles.filter((n) => n && n.trim().length >= 3);
  if (!list.length) return <>{text}</>;
  const re = new RegExp(`(${list.map(escapeRe).join('|')})`, 'gi');
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-yellow-200 px-0.5 text-zinc-900 dark:bg-yellow-500/30 dark:text-yellow-100">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2 dark:border-zinc-800">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
        {right}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Field({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-zinc-400">{label}</div>
      <div className={`break-words text-sm text-zinc-800 dark:text-zinc-100 ${mono ? 'font-mono text-xs' : ''}`}>{children}</div>
    </div>
  );
}

function PartyCard({ title, p }: { title: string; p: NfeParty }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{title}</div>
      <div className="font-medium text-zinc-900 dark:text-zinc-100">{p.nome ?? '—'}</div>
      {p.fantasia && p.fantasia !== p.nome && <div className="text-xs text-zinc-500">{p.fantasia}</div>}
      <div className="text-xs text-zinc-600 dark:text-zinc-300">
        {p.doc && p.doc.length === 11 ? 'CPF' : 'CNPJ'} {docFmt(p.doc)}
        {p.ie ? ` · IE ${p.ie}` : ''}
      </div>
      {p.endereco && <div className="text-xs text-zinc-500">{p.endereco}</div>}
      {(p.telefone || p.email) && (
        <div className="text-xs text-zinc-500">{[p.telefone, p.email].filter(Boolean).join(' · ')}</div>
      )}
    </div>
  );
}

export function InvoiceViewer({
  invoiceId,
  onClose,
  onLink,
  onXml,
}: {
  invoiceId: string;
  onClose: () => void;
  /** Abre o vínculo manual (Vincular / Trocar pedido). */
  onLink?: (row: FiscalInvoiceRow) => void;
  onXml: (id: string, numero: string | null) => void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['fiscal-close', 'invoice', invoiceId],
    queryFn: () => fiscalCloseService.invoice(invoiceId),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-full w-full max-w-4xl flex-col bg-white shadow-2xl dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                NF-e {data?.numero ?? '…'}
                {data?.serie ? <span className="text-sm font-normal text-zinc-400"> · série {data.serie}</span> : null}
              </h2>
              {data && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[data.status].cls}`}>
                  {STATUS[data.status].label}
                </span>
              )}
            </div>
            {data && (
              <p className="mt-0.5 text-xs text-zinc-500">
                {data.emitente ?? '—'} · emitida em {dia(data.nfe?.emissao ?? data.emissao)} · <b>{brl(data.valor)}</b>
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {data && onLink && data.status !== 'ignorada' && (
              <button className={btn} onClick={() => onLink(data as unknown as FiscalInvoiceRow)}>
                <Link2 className="h-3.5 w-3.5" /> {data.pedido ? 'Trocar pedido' : 'Vincular'}
              </button>
            )}
            {data && (
              <button className={btn} onClick={() => onXml(data.id, data.numero)}>
                <FileCode2 className="h-3.5 w-3.5" /> XML
              </button>
            )}
            <button className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={onClose} aria-label="Fechar">
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" /> carregando a nota…
            </div>
          )}
          {isError && <div className="text-sm text-red-600">Não foi possível abrir a nota.</div>}
          {data && <InvoiceBody d={data} />}
        </div>
      </div>
    </div>
  );
}

function InvoiceBody({ d }: { d: FiscalInvoiceDetail }) {
  const n = d.nfe;
  const ref = d.refs[0] ?? null;
  // Trechos a destacar: a referência inteira e, se não achar, o número do pedido.
  const needles = d.refs.flatMap((r) => [[r.nome, r.numero, r.transportadora].filter(Boolean).join(' '), r.numero]);
  const c = d.conferencia;
  const pctCls =
    c?.margemPct == null
      ? 'text-zinc-500'
      : c.margemPct < 20
        ? 'text-red-600 dark:text-red-400'
        : c.margemPct < 40
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400';

  return (
    <>
      {/* Conferência nota × pedido */}
      <Section title="Conferência com o pedido">
        {d.alerta && (
          <div className="mb-3 flex gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{d.alerta}</span>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Field label="Referência escrita na nota">
              {ref ? (
                <span className="font-mono">{[ref.nome, ref.numero, ref.transportadora].filter(Boolean).join(' ')}</span>
              ) : (
                <span className="text-zinc-400">nenhuma referência encontrada</span>
              )}
            </Field>
            {d.refs.length > 1 && (
              <Field label="Outras referências">
                <span className="font-mono text-xs">{d.refs.slice(1).map((r) => r.numero).join(', ')}</span>
              </Field>
            )}
          </div>
          <div className="space-y-2">
            {d.pedido ? (
              <>
                <Field label="Pedido vinculado">
                  #{d.pedido.numero} · {dia(d.pedido.data)}
                  {d.pedido.empresa ? ` · ${d.pedido.empresa}` : ''}
                  {d.pedido.situacao ? <span className="text-zinc-400"> · {d.pedido.situacao}</span> : null}
                </Field>
                <Field label="Cliente do pedido">
                  <span className="inline-flex items-center gap-1">
                    {d.pedido.cliente ?? '—'}
                    {c?.nomeConfere === true && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> nome confere
                      </span>
                    )}
                    {c?.nomeConfere === false && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                        <XCircle className="h-3.5 w-3.5" /> nome diferente
                      </span>
                    )}
                  </span>
                </Field>
                {d.pedido.vendedor && <Field label="Vendedor">{d.pedido.vendedor}</Field>}
              </>
            ) : (
              <Field label="Pedido vinculado">
                <span className="text-zinc-400">sem vínculo</span>
              </Field>
            )}
          </div>
        </div>

        {c && (
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-zinc-50 p-3 sm:grid-cols-4 dark:bg-zinc-800/50">
            <Field label="Venda do pedido">{brl(c.venda)}</Field>
            <Field
              label={
                c.abatimentos > 0
                  ? 'Custo (notas − abatimento)'
                  : c.notasDoPedido.length > 1
                    ? `Custo (${c.notasDoPedido.length} notas)`
                    : 'Custo (esta nota)'
              }
            >
              {brl(c.custo)}
              {c.abatimentos > 0 && (
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  {brl(c.custoNotas)} − {brl(c.abatimentos)}
                </div>
              )}
            </Field>
            <Field label="Margem">{brl(c.margem)}</Field>
            <Field label="Margem %">
              <span className={`font-semibold ${pctCls}`}>{c.margemPct != null ? `${c.margemPct.toLocaleString('pt-BR')}%` : '—'}</span>
            </Field>
          </div>
        )}
        {c && c.notasDoPedido.length > 1 && (
          <div className="mt-2 text-xs text-zinc-500">
            Notas deste pedido:{' '}
            {c.notasDoPedido.map((x, i) => (
              <span key={x.id}>
                {i > 0 && ' · '}
                <span className={x.atual ? 'font-semibold text-zinc-800 dark:text-zinc-100' : ''}>
                  NF {x.numero ?? '—'} ({dia(x.emissao)}, {brl(x.valor)}, {qtd(x.itens)} itens){x.atual ? ' ← esta' : ''}
                </span>
              </span>
            ))}
          </div>
        )}
        {c?.faturamento && (
          <div
            className={`mt-3 rounded-lg border p-3 text-xs ${
              c.faturamento.status === 'parcial'
                ? 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900/50 dark:bg-violet-500/10 dark:text-violet-300'
                : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-300'
            }`}
          >
            <div>
              Faturamento do pedido: <b>{c.faturamento.status === 'parcial' ? 'parcial' : 'completo'}</b>
              {c.faturamento.itensPedido != null
                ? ` — ${qtd(c.faturamento.itensNotas)} de ${qtd(c.faturamento.itensPedido)} itens já nas notas`
                : ''}
              {c.faturamento.origem === 'manual'
                ? ' (marcado por você)'
                : c.faturamento.origem === 'sem_itens'
                  ? ' (itens do pedido não encontrados no Tiny — considerado completo)'
                  : ''}
              {c.faturamento.status === 'parcial' && '. A margem fica fora do fechamento do mês até as outras notas chegarem.'}
            </div>
            {c.itensConferencia && c.itensConferencia.itens.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[480px] text-xs">
                  <thead className="text-left text-[10px] uppercase tracking-wide opacity-70">
                    <tr>
                      <th className="py-1 pr-2 font-semibold">Item do pedido (Tiny)</th>
                      <th className="px-2 py-1 text-right font-semibold">Pedido</th>
                      <th className="px-2 py-1 text-right font-semibold">Faturado</th>
                      <th className="px-2 py-1 font-semibold">Notas</th>
                      <th className="py-1 pl-2 text-right font-semibold">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.itensConferencia.itens.map((it, i) => (
                      <tr key={i} className="border-t border-black/5 dark:border-white/10">
                        <td className="py-1 pr-2">{it.descricao ?? '—'}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{qtd(it.pedido)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{qtd(it.faturado)}</td>
                        <td className="px-2 py-1">{it.notas.length ? it.notas.map((x) => `NF ${x}`).join(', ') : '—'}</td>
                        <td className="py-1 pl-2 text-right">
                          {it.falta > 0 ? (
                            <span className="font-semibold text-violet-700 dark:text-violet-300">falta {qtd(it.falta)}</span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">✔ faturado</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {c.itensConferencia.naoIdentificados.length > 0 && (
                  <div className="mt-2 rounded bg-amber-50 p-2 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                    <b>Itens das notas não reconhecidos no pedido</b> (a descrição da fábrica é diferente — a conferência item a item
                    é aproximada):{' '}
                    {c.itensConferencia.naoIdentificados
                      .map((x) => `${qtd(x.quantidade)}× ${x.descricao ?? 'item'}${x.nota ? ` (NF ${x.nota})` : ''}`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            ) : c.itensPedido && c.itensPedido.length > 0 ? (
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">Itens do pedido (Tiny)</div>
                  <ul className="space-y-0.5">
                    {c.itensPedido.map((it, i) => (
                      <li key={i}>
                        <span className="tabular-nums">{qtd(it.quantidade)}×</span> {it.descricao ?? '—'}
                      </li>
                    ))}
                  </ul>
                </div>
                {n && n.itens.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">Itens desta nota</div>
                    <ul className="space-y-0.5">
                      {n.itens.map((it) => (
                        <li key={it.n}>
                          <span className="tabular-nums">{qtd(it.quantidade)}×</span> {it.descricao ?? '—'}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
        {c && c.ajustes.length > 0 && (
          <div className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            <b>Abatimentos da fábrica neste pedido:</b>
            <ul className="mt-1 space-y-0.5">
              {c.ajustes.map((a) => (
                <li key={a.id}>
                  {brl(a.valor)} — {a.motivo}{' '}
                  <span className="opacity-70">
                    ({a.abatidoMes ? `descontado na fatura de ${a.abatidoMes.split('-').reverse().join('/')}` : 'a descontar'})
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.nota && <div className="mt-2 text-xs text-zinc-500">Sua nota: {d.nota}</div>}
      </Section>

      {!n ? (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          Não foi possível ler o XML desta nota{d.erroLeitura ? `: ${d.erroLeitura}` : ''}. Use o botão XML para baixar o original.
        </div>
      ) : (
        <>
          <Section title="Emitente e destinatário">
            <div className="grid gap-4 sm:grid-cols-2">
              <PartyCard title="Emitente" p={n.emitente} />
              <PartyCard title="Destinatário" p={n.destinatario} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Natureza da operação">{n.natOp ?? '—'}</Field>
              <Field label="Tipo">{n.tipo === 'entrada' ? 'Entrada' : n.tipo === 'saida' ? 'Saída' : '—'}</Field>
              <Field label="Emissão">{diaHora(n.emissao)}</Field>
              <Field label="Saída">{n.saida ? diaHora(n.saida) : '—'}</Field>
            </div>
          </Section>

          <Section title={`Itens (${n.itens.length})`}>
            <div className="-m-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-[10px] uppercase tracking-wide text-zinc-400">
                  <tr>
                    <th className="px-4 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Produto</th>
                    <th className="px-2 py-2 font-medium">NCM / CFOP</th>
                    <th className="px-2 py-2 text-right font-medium">Qtd</th>
                    <th className="px-2 py-2 text-right font-medium">Unitário</th>
                    <th className="px-4 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {n.itens.map((it) => (
                    <tr key={it.n} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                      <td className="px-4 py-2 text-xs text-zinc-400">{it.n}</td>
                      <td className="px-2 py-2">
                        <div className="text-zinc-800 dark:text-zinc-100">{it.descricao ?? '—'}</div>
                        <div className="text-[11px] text-zinc-400">cód. {it.codigo ?? '—'}</div>
                        {it.infAdProd && (
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            <Highlight text={it.infAdProd} needles={needles} />
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-zinc-500">
                        {it.ncm ?? '—'} / {it.cfop ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                        {qtd(it.quantidade)} {it.unidade ?? ''}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{brl(it.valorUnitario)}</td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums">
                        {brl(it.valor)}
                        {it.desconto ? <div className="text-[11px] font-normal text-zinc-400">desc. {brl(it.desconto)}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Totais">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Produtos">{brl(n.totais.produtos)}</Field>
              <Field label="Frete">{brl(n.totais.frete)}</Field>
              <Field label="Desconto">{brl(n.totais.desconto)}</Field>
              <Field label="Outras despesas">{brl(n.totais.outros)}</Field>
              <Field label="IPI">{brl(n.totais.ipi)}</Field>
              <Field label="ICMS">{brl(n.totais.icms)}</Field>
              <Field label="ICMS ST">{brl(n.totais.icmsSt)}</Field>
              <Field label="Total da nota">
                <span className="font-semibold">{brl(n.totais.total)}</span>
              </Field>
            </div>
          </Section>

          <Section title="Observação da nota">
            {n.infCpl ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-200">
                <Highlight text={n.infCpl} needles={needles} />
              </p>
            ) : (
              <p className="text-sm text-zinc-400">Sem observação.</p>
            )}
            {n.infAdFisco && (
              <p className="mt-2 text-xs text-zinc-500">
                <span className="font-semibold">Fisco:</span> {n.infAdFisco}
              </p>
            )}
          </Section>

          <div className="grid gap-4 md:grid-cols-2">
            <Section title="Transporte">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Frete">{n.transporte.modalidade ?? '—'}</Field>
                <Field label="Transportadora">
                  {n.transporte.transportadora ?? '—'}
                  {n.transporte.doc ? <div className="text-[11px] text-zinc-400">{docFmt(n.transporte.doc)}</div> : null}
                </Field>
                <Field label="Volumes">
                  {n.transporte.volumes != null ? `${qtd(n.transporte.volumes)} ${n.transporte.especie ?? ''}` : '—'}
                </Field>
                <Field label="Peso bruto / líquido">
                  {n.transporte.pesoBruto != null ? `${qtd(n.transporte.pesoBruto)} kg` : '—'} /{' '}
                  {n.transporte.pesoLiquido != null ? `${qtd(n.transporte.pesoLiquido)} kg` : '—'}
                </Field>
              </div>
            </Section>
            <Section title="Cobrança">
              {n.duplicatas.length === 0 && n.pagamentos.length === 0 ? (
                <p className="text-sm text-zinc-400">Sem duplicatas na nota.</p>
              ) : (
                <div className="space-y-1.5 text-sm">
                  {n.duplicatas.map((x, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="text-zinc-600 dark:text-zinc-300">
                        Parcela {x.numero ?? i + 1} · vence {dia(x.vencimento)}
                      </span>
                      <span className="tabular-nums">{brl(x.valor)}</span>
                    </div>
                  ))}
                  {n.pagamentos.map((x, i) => (
                    <div key={`p${i}`} className="flex justify-between gap-2 text-xs text-zinc-500">
                      <span>{x.forma}</span>
                      <span className="tabular-nums">{brl(x.valor)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </div>

          <Section title="Dados da NF-e">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Chave de acesso" mono>
                {chaveFmt(d.chave)}
              </Field>
              <Field label="Protocolo SEFAZ">
                {n.protocolo ? (
                  <>
                    {n.protocolo.numero ?? '—'} · {diaHora(n.protocolo.data)}
                    <div className={`text-[11px] ${n.protocolo.status === '100' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {n.protocolo.status} · {n.protocolo.motivo ?? ''}
                    </div>
                  </>
                ) : (
                  <span className="text-amber-600">XML sem protocolo de autorização</span>
                )}
              </Field>
              <Field label="Arquivo">{d.arquivo ?? '—'}</Field>
              <Field label="Enviada ao CRM">{diaHora(d.enviadaEm)}</Field>
            </div>
          </Section>
        </>
      )}
    </>
  );
}
