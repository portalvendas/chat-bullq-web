'use client';

/**
 * "Configurar" do Fechamento de faturas: controle de pedidos (data de início e
 * dias sem nota) e taxas de pagamento (Pix, boleto, crédito 1x…12x) por
 * vigência — cada mês aberto usa a vigência mais recente que começou até ele;
 * mês fechado guarda as suas na foto e não muda.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Pencil, Trash2, X } from 'lucide-react';
import { fiscalCloseService, type TaxaVigencia } from '../services/fiscal-close.service';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-10" → "out/2026". */
export function mesCurto(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MESES.at(m - 1) ?? key}/${y}`;
}

const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`;
const zeros = () => Array.from({ length: 12 }, () => 0);

/** Vigência que vale no mês (mesma regra do servidor). */
export function vigenteEm(list: TaxaVigencia[], month: string): TaxaVigencia | null {
  let found: TaxaVigencia | null = null;
  for (const v of [...list].sort((a, b) => a.desde.localeCompare(b.desde))) if (v.desde <= month) found = v;
  return found;
}

/** Campo de % (aceita "3,49"); 0 a 30. */
export function PercentInput({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  const [txt, setTxt] = useState(value ? String(value).replace('.', ',') : '');
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setTxt(value ? String(value).replace('.', ',') : '');
  }, [value, focus]);
  const n = txt.trim() ? Number(txt.trim().replace(',', '.')) : 0;
  const ok = Number.isFinite(n) && n >= 0 && n <= 30;
  return (
    <div className="relative">
      <input
        aria-label={ariaLabel}
        inputMode="decimal"
        disabled={disabled}
        value={txt}
        placeholder="0"
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => {
          setTxt(e.target.value);
          const v = e.target.value.trim() ? Number(e.target.value.trim().replace(',', '.')) : 0;
          if (Number.isFinite(v) && v >= 0 && v <= 30) onChange(Math.round(v * 1000) / 1000);
        }}
        className={`w-full rounded-md border bg-white py-1 pl-2 pr-6 text-right text-sm tabular-nums disabled:bg-zinc-50 disabled:text-zinc-500 dark:bg-zinc-900 dark:disabled:bg-zinc-800 ${
          ok ? 'border-zinc-200 dark:border-zinc-700' : 'border-red-400'
        }`}
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span>
    </div>
  );
}

/** Resumo curto de uma vigência: "Pix 0,5% · Boleto 2% · à vista 3,2% · 6x 8,9%…". */
export function resumoTaxas(t: { pix: number; boleto: number; credito: number[] }): string {
  const partes = [`Pix ${pct(t.pix)}`, `Boleto ${pct(t.boleto)}`];
  t.credito.forEach((c, i) => c > 0 && partes.push(`${i === 0 ? 'à vista' : `${i + 1}x`} ${pct(c)}`));
  return partes.join(' · ');
}

export function ConfigDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['fiscal-close', 'config'], queryFn: () => fiscalCloseService.config() });

  const [start, setStart] = useState('');
  const [days, setDays] = useState('20');
  const [desde, setDesde] = useState(month);
  const [taxas, setTaxas] = useState<Omit<TaxaVigencia, 'desde'>>({ pix: 0, boleto: 0, credito: zeros() });
  const [taxasDirty, setTaxasDirty] = useState(false);

  // Carrega a configuração atual uma vez.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!data || loaded) return;
    setStart(new Date(data.startDate).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
    setDays(String(data.staleDays));
    setLoaded(true);
  }, [data, loaded]);

  // Ao trocar o mês de início (ou carregar), preenche com o que vale nesse mês.
  const vigencias = useMemo(() => [...(data?.taxas ?? [])].sort((a, b) => b.desde.localeCompare(a.desde)), [data]);
  useEffect(() => {
    if (!data) return;
    const v = vigenteEm(data.taxas, desde);
    setTaxas(v ? { pix: v.pix, boleto: v.boleto, credito: [...v.credito] } : { pix: 0, boleto: 0, credito: zeros() });
    setTaxasDirty(false);
  }, [data, desde]);

  const vigenteNoMes = data ? vigenteEm(data.taxas, desde) : null;
  const daysN = Number(days);
  const daysOk = Number.isInteger(daysN) && daysN >= 1 && daysN <= 365;

  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ['fiscal-close'] });
    toast.success(msg);
  };
  const save = useMutation({
    mutationFn: () =>
      fiscalCloseService.updateConfig({
        startDate: start || undefined,
        staleDays: daysN,
        ...(taxasDirty ? { taxas: { desde, ...taxas } } : {}),
      }),
    onSuccess: () => {
      done('Configuração salva');
      onClose();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao salvar'),
  });
  const remove = useMutation({
    mutationFn: (d: string) => fiscalCloseService.updateConfig({ removerTaxasDesde: d }),
    onSuccess: (_r, d) => done(`Taxas de ${mesCurto(d)} removidas`),
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao remover'),
  });

  const setT = (fn: (t: Omit<TaxaVigencia, 'desde'>) => void) => {
    setTaxas((cur) => {
      const n = { ...cur, credito: [...cur.credito] };
      fn(n);
      return n;
    });
    setTaxasDirty(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Configurar fechamento de faturas"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-zinc-100 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Configurar</h2>
            <p className="text-xs text-zinc-500">Controle dos pedidos e taxas de cartão, Pix e boleto usadas no fechamento do mês.</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="text-zinc-400 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        {isLoading || !data ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : (
          <div className="space-y-5 overflow-y-auto px-5 py-4">
            {/* Controle de pedidos */}
            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Controle de pedidos</h3>
              <div className="flex flex-wrap gap-3">
                <label className="block">
                  <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Controlar pedidos a partir de</span>
                  <input
                    type="date"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                    className="mt-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Dias sem nota até alertar</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    className={`mt-1 w-24 rounded-md border bg-white px-2.5 py-1.5 text-sm dark:bg-zinc-900 ${
                      daysOk ? 'border-zinc-200 dark:border-zinc-700' : 'border-red-400'
                    }`}
                  />
                </label>
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Pedidos de venda direta a partir da data entram no controle. Depois dos dias sem nota, aparecem como pendentes e o mês
                pode ser fechado.
              </p>
            </section>

            {/* Taxas */}
            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Taxas de cartão, Pix e boleto</h3>
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Valem a partir de</span>
                  <input
                    type="month"
                    value={desde}
                    onChange={(e) => e.target.value && setDesde(e.target.value)}
                    className="mt-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </label>
                <p className="pb-1.5 text-[11px] text-zinc-500">
                  {vigenteNoMes
                    ? vigenteNoMes.desde === desde
                      ? `Editando as taxas de ${mesCurto(desde)}.`
                      : `Hoje ${mesCurto(desde)} usa as taxas de ${mesCurto(vigenteNoMes.desde)}. Salvar cria uma nova vigência a partir de ${mesCurto(desde)}.`
                    : 'Nenhuma taxa cadastrada para este mês ainda.'}
                </p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field label="Pix">
                  <PercentInput ariaLabel="Taxa Pix" value={taxas.pix} onChange={(v) => setT((t) => void (t.pix = v))} />
                </Field>
                <Field label="Boleto">
                  <PercentInput ariaLabel="Taxa boleto" value={taxas.boleto} onChange={(v) => setT((t) => void (t.boleto = v))} />
                </Field>
              </div>
              <div className="mt-3 text-[11px] font-medium text-zinc-500">Cartão de crédito (taxa por número de parcelas)</div>
              <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {taxas.credito.map((t, i) => (
                  <Field key={i} label={i === 0 ? 'À vista' : `${i + 1}x`}>
                    <PercentInput ariaLabel={`Taxa crédito ${i + 1}x`} value={t} onChange={(v) => setT((x) => void (x.credito[i] = v))} />
                  </Field>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                A taxa incide sobre o valor de cada comprovante anexado no pedido, conforme a forma e as parcelas. Vale para este mês e
                os seguintes até uma nova vigência. Meses já fechados não mudam.
              </p>

              {vigencias.length > 0 && (
                <div className="mt-3 rounded-md border border-zinc-100 dark:border-zinc-800">
                  <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:border-zinc-800">
                    Vigências cadastradas
                  </div>
                  {vigencias.map((v) => (
                    <div key={v.desde} className="flex items-start justify-between gap-2 border-b border-zinc-100 px-3 py-2 text-xs last:border-0 dark:border-zinc-800">
                      <div>
                        <div className="font-medium text-zinc-800 dark:text-zinc-100">A partir de {mesCurto(v.desde)}</div>
                        <div className="text-zinc-500">{resumoTaxas(v)}</div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button className={btnGhost} onClick={() => setDesde(v.desde)} title="Editar">
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          className={btnGhost}
                          disabled={remove.isPending}
                          onClick={() => window.confirm(`Remover as taxas a partir de ${mesCurto(v.desde)}?`) && remove.mutate(v.desde)}
                          title="Remover"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 px-5 py-3 dark:border-zinc-800">
          <button className={btnGhost} onClick={onClose}>
            Cancelar
          </button>
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending || !data || !daysOk}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </button>
        </div>
      </div>
    </div>
  );
}

const btnGhost =
  'inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-[11px] font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  );
}
