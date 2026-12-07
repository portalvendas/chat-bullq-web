'use client';

/**
 * Fechamento do período (mês do pedido): o dono informa os custos do mês —
 * tráfego por plataforma, imposto apurado, vendedores (comissão vinda de
 * Comissões + salário) e outros — e vê o resultado ao vivo. "Fechar o mês"
 * congela os números e trava alterações nos pedidos/notas do mês até alguém
 * com acesso de dono reabrir para edição.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, Lock, LockOpen, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import {
  fiscalCloseService,
  type FiscalPeriod,
  type MotivoNaoIdentificada,
  type PeriodBase,
  type PeriodCustos,
  type PeriodResultado,
} from '../services/fiscal-close.service';
import { tinyService } from '@/features/tiny/services/tiny.service';
import { resumoTaxas } from './config-dialog';

const brl = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt2 = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctTxt = (v: number | null | undefined) => (v == null ? '—' : `${v.toLocaleString('pt-BR')}%`);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** "1.234,56" / "1234.56" / "R$ 1.234" → 1234.56; vazio → 0; inválido → NaN. */
function parseValor(s: string): number {
  const t = s.replace(/[^\d,.-]/g, '').trim();
  if (!t) return 0;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function mesLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const nomes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${nomes.at(m - 1) ?? key}/${y}`;
}

/** Rótulo da forma de pagamento (chave vinda do servidor). */
export function formaLabel(key: string): string {
  if (key === 'pix') return 'Pix';
  if (key === 'boleto') return 'Boleto';
  const m = /^credito_(\d+)$/.exec(key);
  if (m) return m[1] === '1' ? 'Cartão de crédito à vista' : `Cartão de crédito ${m[1]}x`;
  return ({ transferencia: 'Transferência', dinheiro: 'Dinheiro', outro: 'Outro' } as Record<string, string>)[key] ?? 'Não identificada';
}

/** Taxa (%) da forma no período. */
function taxaDe(key: string, t: PeriodCustos['taxas'] | undefined): number {
  if (!t) return 0;
  if (key === 'pix') return t.pix;
  if (key === 'boleto') return t.boleto;
  const m = /^credito_(\d+)$/.exec(key);
  return m ? (t.credito.at(Number(m[1]) - 1) ?? 0) : 0;
}

/** Mesma conta do servidor (period-result.util) — só para a prévia ao digitar. */
function preview(base: PeriodBase, c: PeriodCustos): PeriodResultado {
  const fat = r2(base.faturamento);
  const frete = r2(Math.max(0, base.frete ?? 0));
  const taxasPg = r2(Object.entries(base.porForma ?? {}).reduce((s, [k, v]) => s + (v * taxaDe(k, c.taxas)) / 100, 0));
  const custoProdutos = r2(Math.max(0, base.custoNotas - base.abatimentos));
  const margemBruta = r2(fat - frete - taxasPg - custoProdutos);
  const trafego = r2(c.trafego.meta + c.trafego.google + c.trafego.outros);
  const vendedores = r2(c.vendedores.reduce((s, v) => s + v.comissao + v.salario, 0));
  const outros = r2(c.outros.reduce((s, o) => s + o.valor, 0));
  const resultado = r2(margemBruta - trafego - c.imposto - vendedores - outros);
  const p = (v: number) => (fat > 0 ? Math.round((v / fat) * 1000) / 10 : null);
  return {
    linhas: [
      { key: 'faturamento', label: 'Faturamento (venda dos pedidos)', valor: fat, pct: fat > 0 ? 100 : null, tipo: 'receita' },
      { key: 'frete', label: 'Frete dos pedidos', valor: -frete, pct: p(frete), tipo: 'custo' },
      { key: 'taxas', label: 'Taxas de cartão / Pix / boleto', valor: -taxasPg, pct: p(taxasPg), tipo: 'custo' },
      { key: 'custo', label: 'Custo dos produtos (notas − abatimentos)', valor: -custoProdutos, pct: p(custoProdutos), tipo: 'custo' },
      { key: 'margem', label: 'Margem bruta', valor: margemBruta, pct: p(margemBruta), tipo: 'subtotal' },
      { key: 'trafego', label: 'Tráfego pago', valor: -trafego, pct: p(trafego), tipo: 'custo' },
      { key: 'imposto', label: 'Imposto apurado', valor: -c.imposto, pct: p(c.imposto), tipo: 'custo' },
      { key: 'vendedores', label: 'Vendedores (comissão + salário)', valor: -vendedores, pct: p(vendedores), tipo: 'custo' },
      { key: 'outros', label: 'Outros custos', valor: -outros, pct: p(outros), tipo: 'custo' },
      { key: 'resultado', label: 'Resultado do mês', valor: resultado, pct: p(resultado), tipo: 'resultado' },
    ],
    totais: { faturamento: fat, frete, taxas: taxasPg, custoProdutos, margemBruta, trafego, imposto: c.imposto, vendedores, outros, resultado },
    indicadores: {
      pedidos: base.pedidos,
      ticketMedio: base.pedidos > 0 ? r2(fat / base.pedidos) : null,
      trafegoPorPedido: base.pedidos > 0 && trafego > 0 ? r2(trafego / base.pedidos) : null,
      roas: trafego > 0 ? Math.round((fat / trafego) * 100) / 100 : null,
      margemBrutaPct: p(margemBruta),
      resultadoPct: p(resultado),
    },
  };
}

/** Campo de R$: digita livre ("1.234,56"), formata ao sair. */
function MoneyInput({
  value,
  onChange,
  disabled,
  className = '',
  ariaLabel,
}: {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel: string;
}) {
  const [txt, setTxt] = useState(value ? fmt2(value) : '');
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setTxt(value ? fmt2(value) : '');
  }, [value, focus]);
  const n = parseValor(txt);
  return (
    <input
      aria-label={ariaLabel}
      inputMode="decimal"
      disabled={disabled}
      value={txt}
      placeholder="0,00"
      onFocus={() => setFocus(true)}
      onChange={(e) => {
        setTxt(e.target.value);
        const v = parseValor(e.target.value);
        if (Number.isFinite(v) && v >= 0) onChange(r2(v));
      }}
      onBlur={() => {
        setFocus(false);
        if (!Number.isFinite(n) || n < 0) {
          toast.error('Valor inválido');
          setTxt(value ? fmt2(value) : '');
        }
      }}
      className={`w-full rounded-md border bg-white px-2 py-1 text-right text-sm tabular-nums disabled:bg-zinc-50 disabled:text-zinc-500 dark:bg-zinc-900 dark:disabled:bg-zinc-800 ${
        !Number.isFinite(n) || n < 0 ? 'border-red-400' : 'border-zinc-200 dark:border-zinc-700'
      } ${className}`}
    />
  );
}

const btnGhost =
  'inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800';

export function PeriodClose({ month, onConfigure }: { month: string; onConfigure?: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['fiscal-close', 'period', month],
    queryFn: () => fiscalCloseService.period(month),
  });
  const [custos, setCustos] = useState<PeriodCustos | null>(null);
  const [dirty, setDirty] = useState(false);

  const formFrom = (p: FiscalPeriod): PeriodCustos => {
    const c = structuredClone(p.status === 'CLOSED' && p.snapshot ? p.snapshot.custos : p.custos);
    // Fotos de antes das taxas não têm o campo.
    c.taxas ??= { pix: 0, boleto: 0, credito: Array.from({ length: 12 }, () => 0) };
    return c;
  };
  // Carrega o formulário do servidor — mas NUNCA por cima do que está sendo
  // digitado (um refetch ao voltar para a aba apagaria valores não salvos).
  useEffect(() => {
    if (data && !dirty) setCustos(formFrom(data));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const closed = data?.status === 'CLOSED';
  const base = closed && data?.snapshot ? data.snapshot.base : data?.base;
  const res = useMemo(
    () => (closed && data?.snapshot ? data.snapshot.resultado : base && custos ? preview(base, custos) : null),
    [closed, data, base, custos],
  );
  const pend = closed && data?.snapshot ? data.snapshot.pendencias : data?.pendencias;
  const totalPend = pend ? pend.semNota + pend.aguardando + pend.parciais + pend.notasConferir : 0;

  const after = (p: FiscalPeriod, msg: string) => {
    setCustos(formFrom(p));
    setDirty(false);
    qc.setQueryData(['fiscal-close', 'period', month], p);
    qc.invalidateQueries({ queryKey: ['fiscal-close'] });
    toast.success(msg);
  };
  const save = useMutation({
    mutationFn: () => fiscalCloseService.savePeriod(month, custos!),
    onSuccess: (p) => after(p, 'Rascunho salvo'),
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao salvar'),
  });
  const close = useMutation({
    mutationFn: (aceitar: boolean) => fiscalCloseService.closePeriod(month, custos!, aceitar),
    onSuccess: (p) => after(p, `${mesLabel(month)} fechado — alterações travadas`),
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao fechar o mês'),
  });
  const freight = useMutation({
    mutationFn: () => fiscalCloseService.refreshPeriodFreight(month),
    onSuccess: (r) => {
      // Só a base muda: mantém o que está sendo digitado no formulário.
      qc.setQueryData(['fiscal-close', 'period', month], r.periodo);
      toast.success(
        `Frete apurado em ${r.apuracao.checked} pedido(s)` + (r.apuracao.failed ? ` · ${r.apuracao.failed} com falha (tente de novo)` : ''),
      );
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao apurar o frete no Tiny'),
  });
  const reopen = useMutation({
    mutationFn: () => fiscalCloseService.reopenPeriod(month),
    onSuccess: (p) => after(p, `${mesLabel(month)} reaberto para edição`),
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao reabrir'),
  });

  if (isLoading || !data || !custos || !res) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-zinc-500">
        <Loader2 className="h-4 w-4 animate-spin" /> carregando o fechamento…
      </div>
    );
  }
  const taxasCadastradas = custos.taxas.pix > 0 || custos.taxas.boleto > 0 || custos.taxas.credito.some((x) => x > 0);

  const upd = (fn: (c: PeriodCustos) => void) => {
    setCustos((prev) => {
      const next = structuredClone(prev!);
      fn(next);
      return next;
    });
    setDirty(true);
  };

  const atualizarComissoes = () =>
    upd((c) => {
      for (const s of data.sugestaoVendedores) {
        const row = c.vendedores.find((v) => v.vendedor.trim().toLowerCase() === s.vendedor.trim().toLowerCase());
        if (row) row.comissao = s.comissao;
        else c.vendedores.push({ ...s });
      }
    });

  const fechar = () => {
    const pendTxt = totalPend
      ? `\n\nAinda há pendências: ${pend!.semNota} sem nota, ${pend!.aguardando} aguardando nota, ${pend!.parciais} com faturamento parcial, ${pend!.notasConferir} nota(s) a conferir. O resultado será congelado assim mesmo.`
      : '';
    if (
      window.confirm(
        `Fechar ${mesLabel(month)}?\n\nOs números serão congelados e vínculos de notas, abatimentos e ajustes dos pedidos deste mês ficarão travados até o mês ser reaberto para edição.${pendTxt}`,
      )
    ) {
      close.mutate(totalPend > 0);
    }
  };

  const vendTotal = custos.vendedores.reduce((s, v) => s + v.comissao + v.salario, 0);
  const outrosTotal = custos.outros.reduce((s, o) => s + o.valor, 0);
  const trafTotal = custos.trafego.meta + custos.trafego.google + custos.trafego.outros;

  return (
    <div className="space-y-4 p-4">
      {/* Situação */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
          closed
            ? 'border-zinc-300 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-200'
            : 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300'
        }`}
      >
        <span className="flex items-center gap-2">
          {closed ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
          {closed ? (
            <span>
              <b>{mesLabel(month)} fechado</b> em {data.closedAt ? new Date(data.closedAt).toLocaleString('pt-BR') : '—'}. Números
              congelados; alterações nos pedidos e notas do mês estão travadas.
            </span>
          ) : (
            <span>
              <b>{mesLabel(month)} em aberto.</b> Preencha os custos, confira o resultado e feche o mês para congelar os números.
            </span>
          )}
        </span>
        {closed ? (
          <button
            className={btnGhost}
            disabled={reopen.isPending}
            onClick={() =>
              window.confirm(`Reabrir ${mesLabel(month)} para edição? Os números deixam de estar congelados até você fechar de novo.`) &&
              reopen.mutate()
            }
          >
            <LockOpen className="h-3.5 w-3.5" /> Reabrir para edição
          </button>
        ) : null}
      </div>

      {closed && data.notasDepois > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {data.notasDepois} nota(s) de pedidos deste mês chegaram depois do fechamento e não estão no resultado. Reabra para incluir.
        </div>
      )}

      {pend && totalPend > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-500/10 dark:text-amber-300">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" /> {closed ? 'Pendências no momento do fechamento' : 'Pendências antes de fechar'}
          </div>
          {pend.semNota} pedido(s) sem nota · {pend.aguardando} aguardando nota · {pend.parciais} com faturamento parcial ·{' '}
          {pend.notasConferir} nota(s) a conferir
          {pend.valorSemCusto > 0 && <> · {brl(pend.valorSemCusto)} em vendas ainda sem custo de nota (o resultado fica maior que o real)</>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        {/* Custos */}
        <div className="space-y-4">
          <Box
            title="Frete dos pedidos (apurado no Tiny)"
            total={base?.frete ?? 0}
            action={
              !closed && (base?.fretePendentes ?? 0) > 0 ? (
                <button className={btnGhost} disabled={freight.isPending} onClick={() => freight.mutate()} title="Lê no Tiny o frete dos pedidos ainda não apurados (até 120 por vez)">
                  {freight.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Apurar fretes
                </button>
              ) : null
            }
          >
            <p className="text-xs text-zinc-500">
              Soma do frete de cada pedido do mês, descontada do faturamento no resultado. Vem automático do Tiny, não precisa digitar.
            </p>
            {(base?.fretePendentes ?? 0) > 0 && (
              <p className="mt-1 text-xs text-amber-600">
                {base!.fretePendentes} pedido(s) ainda sem frete apurado — entram com frete zero.{' '}
                {closed ? 'Reabra o mês para apurar.' : 'Clique em “Apurar fretes” (repita até zerar).'}
              </p>
            )}
          </Box>

          <Box title="Tráfego pago investido" total={trafTotal}>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Meta Ads">
                <MoneyInput ariaLabel="Meta Ads" disabled={closed} value={custos.trafego.meta} onChange={(v) => upd((c) => void (c.trafego.meta = v))} />
              </Field>
              <Field label="Google Ads">
                <MoneyInput ariaLabel="Google Ads" disabled={closed} value={custos.trafego.google} onChange={(v) => upd((c) => void (c.trafego.google = v))} />
              </Field>
              <Field label="Outros (ex.: Mercado Ads)">
                <MoneyInput ariaLabel="Outros tráfego" disabled={closed} value={custos.trafego.outros} onChange={(v) => upd((c) => void (c.trafego.outros = v))} />
              </Field>
            </div>
          </Box>

          <Box title="Imposto apurado" total={custos.imposto}>
            <div className="max-w-xs">
              <MoneyInput ariaLabel="Imposto apurado" disabled={closed} value={custos.imposto} onChange={(v) => upd((c) => void (c.imposto = v))} />
            </div>
            <p className="mt-1 text-[11px] text-zinc-400">Valor apurado pela contabilidade para o mês.</p>
          </Box>

          <Box
            title="Taxas de cartão, Pix e boleto do período"
            total={res.totais.taxas}
            action={
              !closed && onConfigure ? (
                <button className={btnGhost} onClick={onConfigure}>
                  <Settings2 className="h-3 w-3" /> Configurar taxas
                </button>
              ) : undefined
            }
          >
            <p className="text-[11px] text-zinc-500">
              {closed
                ? 'Taxas guardadas no fechamento do mês.'
                : data.taxasDesde
                  ? `Vigentes desde ${mesLabel(data.taxasDesde)} (cadastradas em Configurar).`
                  : data.taxasHerdadasDe
                    ? `Copiadas de ${mesLabel(data.taxasHerdadasDe)}. Cadastre em Configurar para fixar a vigência.`
                    : taxasCadastradas
                      ? 'Taxas salvas neste mês.'
                      : 'Nenhuma taxa cadastrada — clique em Configurar taxas.'}
            </p>
            {taxasCadastradas && <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-300">{resumoTaxas(custos.taxas)}</p>}
            <p className="mt-1 text-[11px] text-zinc-400">
              A taxa incide sobre o valor de cada comprovante anexado no pedido, conforme a forma e as parcelas identificadas.
            </p>
          </Box>

          <Box
            title="Custo de vendedores"
            total={vendTotal}
            action={
              !closed && (
                <button className={btnGhost} onClick={atualizarComissoes} title="Puxa de novo a comissão do mês da tela Comissões">
                  <RefreshCw className="h-3.5 w-3.5" /> Atualizar comissões
                </button>
              )
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="text-left text-[10px] uppercase tracking-wide text-zinc-400">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Vendedor</th>
                    <th className="w-32 px-1 py-1 text-right font-medium">Comissão</th>
                    <th className="w-32 px-1 py-1 text-right font-medium">Salário + encargos</th>
                    <th className="w-28 px-1 py-1 text-right font-medium">Total</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {custos.vendedores.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-2 text-xs text-zinc-400">
                        Nenhum vendedor. Use “Atualizar comissões” ou adicione uma pessoa.
                      </td>
                    </tr>
                  )}
                  {custos.vendedores.map((v, i) => (
                    <tr key={i} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="py-1 pr-2">
                        <input
                          aria-label="Nome"
                          disabled={closed}
                          value={v.vendedor}
                          onChange={(e) => upd((c) => void (c.vendedores[i].vendedor = e.target.value))}
                          className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-sm disabled:border-transparent disabled:bg-transparent dark:border-zinc-700 dark:bg-zinc-900"
                        />
                      </td>
                      <td className="px-1 py-1">
                        <MoneyInput ariaLabel={`Comissão ${v.vendedor}`} disabled={closed} value={v.comissao} onChange={(x) => upd((c) => void (c.vendedores[i].comissao = x))} />
                      </td>
                      <td className="px-1 py-1">
                        <MoneyInput ariaLabel={`Salário ${v.vendedor}`} disabled={closed} value={v.salario} onChange={(x) => upd((c) => void (c.vendedores[i].salario = x))} />
                      </td>
                      <td className="px-1 py-1 text-right tabular-nums">{brl(v.comissao + v.salario)}</td>
                      <td className="py-1 text-right">
                        {!closed && (
                          <button
                            onClick={() => upd((c) => void c.vendedores.splice(i, 1))}
                            className="rounded p-1 text-zinc-400 hover:text-red-600"
                            aria-label={`Remover ${v.vendedor}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!closed && (
              <button className={`${btnGhost} mt-2`} onClick={() => upd((c) => void c.vendedores.push({ vendedor: '', comissao: 0, salario: 0 }))}>
                <Plus className="h-3.5 w-3.5" /> Adicionar pessoa
              </button>
            )}
            <p className="mt-1 text-[11px] text-zinc-400">A comissão vem da tela Comissões deste mês; complete com salário e encargos.</p>
          </Box>

          <Box title="Outros custos" total={outrosTotal}>
            {custos.outros.length === 0 && <p className="text-xs text-zinc-400">Nenhum. Ex.: aluguel, frete pago, ferramentas, embalagens.</p>}
            <div className="space-y-1.5">
              {custos.outros.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    aria-label="Descrição"
                    disabled={closed}
                    value={o.descricao}
                    placeholder="Descrição"
                    onChange={(e) => upd((c) => void (c.outros[i].descricao = e.target.value))}
                    className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-sm disabled:border-transparent disabled:bg-transparent dark:border-zinc-700 dark:bg-zinc-900"
                  />
                  <div className="w-36">
                    <MoneyInput ariaLabel={`Valor ${o.descricao}`} disabled={closed} value={o.valor} onChange={(x) => upd((c) => void (c.outros[i].valor = x))} />
                  </div>
                  {!closed && (
                    <button onClick={() => upd((c) => void c.outros.splice(i, 1))} className="rounded p-1 text-zinc-400 hover:text-red-600" aria-label="Remover custo">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {!closed && (
              <button className={`${btnGhost} mt-2`} onClick={() => upd((c) => void c.outros.push({ descricao: '', valor: 0 }))}>
                <Plus className="h-3.5 w-3.5" /> Adicionar custo
              </button>
            )}
          </Box>

          <Box title="Observação">
            <textarea
              disabled={closed}
              rows={2}
              value={custos.observacao ?? ''}
              onChange={(e) => upd((c) => void (c.observacao = e.target.value || null))}
              placeholder="Anotações do fechamento (opcional)"
              className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-sm disabled:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:disabled:bg-zinc-800"
            />
          </Box>

          {!closed && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {dirty && <span className="text-xs text-amber-600">Alterações não salvas</span>}
              <button className={btnGhost} disabled={save.isPending || close.isPending} onClick={() => save.mutate()}>
                {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Salvar rascunho
              </button>
              <button
                disabled={close.isPending || save.isPending}
                onClick={fechar}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {close.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />} Fechar o mês
              </button>
            </div>
          )}
        </div>

        {/* Resultado */}
        <div className="h-fit rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 lg:sticky lg:top-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Resultado de {mesLabel(month)}</h3>
            <span className="text-[11px] text-zinc-400">{closed ? 'congelado' : 'prévia'}</span>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {res.linhas.map((l) => (
                <tr
                  key={l.key}
                  className={
                    l.tipo === 'subtotal'
                      ? 'border-t border-zinc-200 font-semibold dark:border-zinc-700'
                      : l.tipo === 'resultado'
                        ? 'border-t-2 border-zinc-300 text-base font-bold dark:border-zinc-600'
                        : ''
                  }
                >
                  <td className={`py-1.5 pr-2 ${l.tipo === 'custo' ? 'pl-3 text-zinc-600 dark:text-zinc-300' : 'text-zinc-900 dark:text-zinc-100'}`}>
                    {l.tipo === 'custo' ? '− ' : ''}
                    {l.label}
                  </td>
                  <td
                    className={`py-1.5 text-right tabular-nums ${
                      l.tipo === 'resultado' ? (l.valor < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400') : ''
                    }`}
                  >
                    {brl(Math.abs(l.valor) === 0 ? 0 : l.tipo === 'custo' ? -l.valor : l.valor)}
                  </td>
                  <td className="w-14 py-1.5 text-right text-xs tabular-nums text-zinc-400">{pctTxt(l.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-zinc-100 pt-3 text-xs dark:border-zinc-800">
            <Ind label="Pedidos" value={String(res.indicadores.pedidos)} />
            <Ind label="Ticket médio" value={brl(res.indicadores.ticketMedio)} />
            <Ind label="Tráfego por pedido" value={brl(res.indicadores.trafegoPorPedido)} />
            <Ind label="ROAS (faturamento ÷ tráfego)" value={res.indicadores.roas != null ? `${res.indicadores.roas.toLocaleString('pt-BR')}x` : '—'} />
          </div>
          <p className="mt-3 text-[11px] text-zinc-400">
            Faturamento = venda de todos os pedidos de venda direta criados no mês. Custo = notas da fábrica vinculadas a eles (qualquer data de
            emissão) menos os abatimentos. Frete = frete de cada pedido apurado no Tiny (repassado à transportadora).
          </p>
        </div>
      </div>

      <Pagamentos data={data} taxas={custos.taxas} closed={closed} />
    </div>
  );
}

const COMP_LABEL: Record<string, { label: string; cls: string }> = {
  sem: { label: 'Sem comprovante', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400' },
  parcial: { label: 'Parcial', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' },
  confere: { label: 'Comprovante OK', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  excedente: { label: 'Excedente', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400' },
  na: { label: '—', cls: 'text-zinc-400' },
};

/** Pagamentos do mês: por forma (com a taxa do período) e pedido a pedido. */
const MOTIVO_LABEL: Record<MotivoNaoIdentificada, string> = {
  falhou: 'leitura automática falhou',
  pendente: 'arquivo ainda não lido',
  ia: 'a IA leu, mas não reconheceu a forma',
  manual: 'forma apagada na edição manual',
};

/** Opções do "Corrigir forma" → metodo/parcelas do comprovante. */
const CORRIGIR: Array<{ v: string; label: string; metodo: string; parcelas: number | null }> = [
  { v: 'pix', label: 'Pix', metodo: 'pix', parcelas: null },
  { v: 'boleto', label: 'Boleto', metodo: 'boleto', parcelas: null },
  { v: 'transferencia', label: 'Transferência', metodo: 'transferencia', parcelas: null },
  { v: 'dinheiro', label: 'Dinheiro', metodo: 'dinheiro', parcelas: null },
  ...Array.from({ length: 12 }, (_, i) => ({
    v: `credito_${i + 1}`,
    label: i === 0 ? 'Cartão à vista' : `Cartão ${i + 1}x`,
    metodo: 'cartao',
    parcelas: i + 1,
  })),
  { v: 'outro', label: 'Outro', metodo: 'outro', parcelas: null },
];

type FiltroPg = 'todos' | 'sem' | 'desconhecido' | 'cartao' | 'pix' | 'forma';

function Pagamentos({ data, taxas, closed }: { data: FiscalPeriod; taxas: PeriodCustos['taxas']; closed: boolean }) {
  const qc = useQueryClient();
  const [ver, setVer] = useState(false);
  const [filtro, setFiltro] = useState<FiltroPg>('todos');
  const [forma, setForma] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pg = data.pagamentos;
  const totalValor = pg.porForma.reduce((s, f) => s + f.valor, 0);
  const totalTaxa = pg.porForma.reduce((s, f) => s + (f.valor * taxaDe(f.forma, taxas)) / 100, 0);
  // Pedidos distintos com comprovante (um pedido pago em 2 formas conta 1 vez aqui).
  const pedidosCom = pg.pedidos.filter((p) => p.pagamentos.length > 0).length;
  const somaLinhas = pg.porForma.reduce((s, f) => s + f.pedidos, 0);
  // Por que ficou "Não identificada" (por comprovante).
  const motivos = useMemo(() => {
    const m: Partial<Record<MotivoNaoIdentificada, number>> = {};
    for (const p of pg.pedidos) for (const x of p.pagamentos) if (x.motivo) m[x.motivo] = (m[x.motivo] ?? 0) + 1;
    return m;
  }, [pg]);

  const abrir = (f: FiltroPg, key: string | null = null) => {
    setFiltro(f);
    setForma(key);
    setVer(true);
    setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const pedidos = pg.pedidos.filter((p) => {
    switch (filtro) {
      case 'todos':
        return true;
      case 'sem':
        return p.pagamentos.length === 0;
      case 'desconhecido':
        return p.pagamentos.some((x) => x.forma === 'desconhecido');
      case 'pix':
        return p.pagamentos.some((x) => x.forma === 'pix');
      case 'cartao':
        return p.pagamentos.some((x) => x.forma.startsWith('credito_'));
      case 'forma':
        return p.pagamentos.some((x) => x.forma === forma);
    }
  });

  const corrigir = useMutation({
    mutationFn: (a: { pedidoId: string; receiptId: string; metodo: string; parcelas: number | null }) =>
      tinyService.updateReceipt(a.pedidoId, a.receiptId, { metodo: a.metodo, parcelas: a.parcelas }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fiscal-close', 'period', data.month] });
      toast.success('Forma de pagamento corrigida');
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao corrigir'),
  });

  const linkCls = 'tabular-nums underline decoration-dotted underline-offset-2 hover:text-primary';
  const chips: Array<{ k: Exclude<FiltroPg, 'forma'>; label: string }> = [
    { k: 'todos', label: 'Todos' },
    { k: 'sem', label: 'Sem comprovante' },
    { k: 'desconhecido', label: 'Não identificada' },
    { k: 'cartao', label: 'Cartão' },
    { k: 'pix', label: 'Pix' },
  ];

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Pagamentos do mês (comprovantes dos pedidos)</h3>
        <span className="text-xs text-zinc-500">
          {pg.semComprovante.pedidos > 0 ? (
            <>
              <button className={linkCls} onClick={() => abrir('sem')}>
                {pg.semComprovante.pedidos} pedido(s) sem comprovante
              </button>{' '}
              · {brl(pg.semComprovante.valor)} — sem taxa calculada
            </>
          ) : (
            'Todos os pedidos com comprovante'
          )}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-[10px] uppercase tracking-wide text-zinc-400">
            <tr>
              <th className="py-1 pr-2 font-medium">Forma de pagamento</th>
              <th className="px-2 py-1 text-right font-medium">Pedidos</th>
              <th className="px-2 py-1 text-right font-medium">Valor recebido</th>
              <th className="px-2 py-1 text-right font-medium">Taxa</th>
              <th className="py-1 pl-2 text-right font-medium">Custo da taxa</th>
            </tr>
          </thead>
          <tbody>
            {pg.porForma.length === 0 && (
              <tr>
                <td colSpan={5} className="py-3 text-xs text-zinc-400">
                  Nenhum comprovante anexado nos pedidos deste mês.
                </td>
              </tr>
            )}
            {pg.porForma.map((f) => {
              const t = taxaDe(f.forma, taxas);
              return (
                <tr key={f.forma} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                  <td className="py-1.5 pr-2">
                    {formaLabel(f.forma)}
                    {f.forma === 'desconhecido' && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400">
                        {(Object.keys(MOTIVO_LABEL) as MotivoNaoIdentificada[])
                          .filter((k) => motivos[k])
                          .map((k) => `${motivos[k]} ${MOTIVO_LABEL[k]}`)
                          .join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <button className={linkCls} title="Ver os pedidos" onClick={() => abrir('forma', f.forma)}>
                      {f.pedidos}
                    </button>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{brl(f.valor)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-zinc-500">{t ? `${t.toLocaleString('pt-BR')}%` : '—'}</td>
                  <td className="py-1.5 pl-2 text-right tabular-nums">{t ? brl((f.valor * t) / 100) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
          {pg.porForma.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-zinc-200 font-semibold dark:border-zinc-700">
                <td className="py-1.5 pr-2">Total</td>
                <td className="px-2 py-1.5 text-right">
                  <button
                    className={linkCls}
                    title={
                      somaLinhas > pedidosCom
                        ? `${pedidosCom} pedidos com comprovante — ${somaLinhas - pedidosCom} pago(s) em mais de uma forma contam em cada linha`
                        : `${pedidosCom} pedidos com comprovante`
                    }
                    onClick={() => abrir('todos')}
                  >
                    {pedidosCom}
                  </button>
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{brl(totalValor)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums text-zinc-500">
                  {totalValor > 0 ? `${(Math.round((totalTaxa / totalValor) * 1000) / 10).toLocaleString('pt-BR')}%` : '—'}
                </td>
                <td className="py-1.5 pl-2 text-right tabular-nums">{brl(r2(totalTaxa))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {somaLinhas > pedidosCom && (
        <p className="mt-1 text-[11px] text-zinc-400">
          {somaLinhas - pedidosCom} pedido(s) foram pagos em mais de uma forma e aparecem em mais de uma linha; o total conta cada pedido uma vez.
        </p>
      )}

      <button className={`${btnGhost} mt-3`} onClick={() => setVer((v) => !v)}>
        {ver ? 'Esconder pedidos' : `Ver pedido a pedido (${pg.pedidos.length})`}
      </button>
      {ver && (
        <div ref={listRef} className="mt-2 scroll-mt-4">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <button
                key={c.k}
                onClick={() => abrir(c.k)}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  filtro === c.k ? 'bg-primary text-primary-foreground' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                {c.label}
              </button>
            ))}
            {filtro === 'forma' && forma && (
              <button onClick={() => abrir('todos')} className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">
                {formaLabel(forma)} ✕
              </button>
            )}
            <span className="self-center text-[11px] text-zinc-400">{pedidos.length} pedido(s)</span>
          </div>
          <div className="max-h-[520px] overflow-auto rounded-md border border-zinc-100 dark:border-zinc-800">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 bg-white text-left text-[10px] uppercase tracking-wide text-zinc-400 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Pedido</th>
                  <th className="px-2 py-1.5 font-medium">Cliente</th>
                  <th className="px-2 py-1.5 text-right font-medium">Venda</th>
                  <th className="px-2 py-1.5 font-medium">Comprovante</th>
                  <th className="px-2 py-1.5 font-medium">Forma de pagamento</th>
                  <th className="px-3 py-1.5 text-right font-medium">Taxa</th>
                </tr>
              </thead>
              <tbody>
                {pedidos.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-xs text-zinc-400">
                      Nenhum pedido neste filtro.
                    </td>
                  </tr>
                )}
                {pedidos.map((p) => {
                  const taxa = p.pagamentos.reduce((s, x) => s + (x.valor * taxaDe(x.forma, taxas)) / 100, 0);
                  const c = COMP_LABEL[p.comprovante] ?? COMP_LABEL.na;
                  return (
                    <tr key={p.pedidoId} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                      <td className="px-3 py-1.5 font-medium">#{p.pedido}</td>
                      <td className="px-2 py-1.5">{p.cliente ?? '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{brl(p.venda)}</td>
                      <td className="px-2 py-1.5">
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${c.cls}`}>{c.label}</span>
                        {p.invalidos > 0 && <div className="mt-0.5 text-[10px] text-red-600">{p.invalidos} arquivo(s) não é comprovante</div>}
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {p.pagamentos.length === 0
                          ? '—'
                          : p.pagamentos.map((x) => (
                              <div key={x.receiptId} className="mb-1 last:mb-0">
                                <div>
                                  {formaLabel(x.forma)} · {brl(x.valor)}
                                  {!x.valorLido && <span className="text-zinc-400"> (valor do pedido)</span>}
                                  <a href={x.url} target="_blank" rel="noreferrer" className="ml-1.5 text-primary hover:underline">
                                    ver arquivo
                                  </a>
                                </div>
                                {x.motivo && (
                                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                                    {MOTIVO_LABEL[x.motivo]}
                                    {x.observacao ? ` — ${x.observacao.slice(0, 120)}` : ''}
                                  </div>
                                )}
                                {x.forma === 'desconhecido' && !closed && (
                                  <select
                                    aria-label={`Corrigir forma do pedido ${p.pedido}`}
                                    defaultValue=""
                                    disabled={corrigir.isPending}
                                    onChange={(e) => {
                                      const o = CORRIGIR.find((k) => k.v === e.target.value);
                                      if (o) corrigir.mutate({ pedidoId: p.pedidoId, receiptId: x.receiptId, metodo: o.metodo, parcelas: o.parcelas });
                                    }}
                                    className="mt-0.5 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                                  >
                                    <option value="" disabled>
                                      Corrigir forma…
                                    </option>
                                    {CORRIGIR.map((o) => (
                                      <option key={o.v} value={o.v}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            ))}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{taxa ? brl(r2(taxa)) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Box({ title, total, action, children }: { title: string; total?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3>
        <div className="flex items-center gap-2">
          {action}
          {total != null && <span className="text-sm font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">{brl(total)}</span>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-[11px] font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

function Ind({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-zinc-400">{label}</div>
      <div className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{value}</div>
    </div>
  );
}
