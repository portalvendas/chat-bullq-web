import { api } from '@/lib/api';

const unwrap = <T,>(d: any): T => (d?.data ?? d) as T;

export type InvoiceStatus = 'vinculada' | 'divergente' | 'sem_vinculo' | 'ignorada';

export interface FiscalInvoiceRow {
  id: string;
  numero: string | null;
  serie: string | null;
  emissao: string | null;
  emitente: string | null;
  destinatario: string | null;
  valor: number;
  status: InvoiceStatus;
  /** Observação automática do que conferir. */
  alerta: string | null;
  /** Observação do admin. */
  nota: string | null;
  matchedBy: 'auto' | 'manual' | null;
  /** Referência lida da nota (ex.: "HELENA 11914 BRASPRESS"). */
  referencia: string | null;
  /** Mês (AAAA-MM) do pedido vinculado. */
  mesPedido?: string | null;
  pedido: { id: string; numero: string | null; cliente: string | null; valor: number; data: string | null; situacao: string | null } | null;
  /** Pedidos sugeridos (só em "Notas a validar", para notas sem vínculo). */
  sugestoes?: Sugestao[];
}

/** Pedido sugerido para uma nota, com a pontuação e os motivos. */
export interface Sugestao {
  pedidoId: string;
  numero: string | null;
  cliente: string | null;
  data: string | null;
  valor: number;
  empresa: string | null;
  parcial: boolean;
  score: number;
  motivos: string[];
}

/** Abatimento de custo concedido pela fábrica (reduz o custo do pedido). */
export interface Ajuste {
  id: string;
  valor: number;
  motivo: string;
  /** Mês (AAAA-MM) da fatura em que a fábrica descontou; null = a descontar. */
  abatidoMes: string | null;
  criadoEm: string;
}

export interface AjusteComPedido extends Ajuste {
  pedido: { id: string; numero: string | null; cliente: string | null; data: string | null };
}

export interface ItemFaltando {
  descricao: string | null;
  quantidade: number;
}

/** Conferência item a item: itens do pedido × itens das notas. */
export interface ConferenciaItens {
  itens: Array<{ descricao: string | null; sku: string | null; pedido: number; faturado: number; falta: number; notas: string[] }>;
  naoIdentificados: Array<{ descricao: string | null; quantidade: number; nota: string | null }>;
  /** Todos os itens das notas foram reconhecidos no pedido. */
  confiavel: boolean;
}

/** Pedido com faturamento parcial (fila de todos os meses). */
export interface PartialOrder {
  pedidoId: string;
  pedido: string | null;
  empresa: string | null;
  cliente: string | null;
  vendedor: string | null;
  data: string | null;
  venda: number;
  custo: number;
  notas: Array<{ id: string; numero: string | null; emissao: string | null; valor: number }>;
  faturamento: Faturamento;
  itensFaltando: ItemFaltando[] | null;
  ultimaNota: string | null;
  diasUltimaNota: number | null;
  /** Sem nota nova há N+ dias: cobrar a fábrica. */
  atrasado: boolean;
  observacao: string;
  nota: string | null;
}

export type PedidoStatus = 'com_nota' | 'parcial' | 'conferir' | 'aguardando' | 'sem_nota' | 'dispensado';

/**
 * Faturamento do pedido pela fábrica (pode vir em várias notas):
 * itens do pedido no Tiny × soma das quantidades das notas vinculadas.
 * origem: 'itens' (automático), 'manual' (você marcou) ou 'sem_itens'
 * (itens do pedido ainda não lidos — considerado completo).
 */
export interface Faturamento {
  status: 'completo' | 'parcial';
  origem: 'manual' | 'itens' | 'sem_itens';
  itensPedido: number | null;
  itensNotas: number;
}

/** Pedido criado no mês × nota(s) do fornecedor (qualquer mês de emissão). */
export interface MonthOrder {
  pedidoId: string;
  pedido: string | null;
  empresa: string | null;
  cliente: string | null;
  vendedor: string | null;
  data: string | null;
  dias: number | null;
  venda: number;
  custo: number | null;
  margem: number | null;
  margemPct: number | null;
  notas: Array<{ id: string; numero: string | null; emissao: string | null; valor: number; outroMes: boolean }>;
  status: PedidoStatus;
  /** Soma das notas antes dos abatimentos (custo = custoNotas − abatimentos). */
  custoNotas: number | null;
  abatimentos: number;
  ajustes: Ajuste[];
  /** null = pedido sem nota. */
  faturamento: Faturamento | null;
  /** O que falta faturar, item a item (null = não deu para conferir item a item). */
  itensFaltando: ItemFaltando[] | null;
  /** Faturamento parcial: margem só com as notas que chegaram (fora da margem do mês). */
  margemProvisoria: boolean;
  observacao: string | null;
  nota: string | null;
}

export interface OrderWithoutInvoice {
  pedidoId: string;
  pedido: string | null;
  empresa: string | null;
  cliente: string | null;
  vendedor: string | null;
  data: string | null;
  dias: number | null;
  valor: number;
  situacao: string | null;
  observacao: string;
  nota: string | null;
}

/** Custos do mês informados no fechamento do período. */
export interface PeriodCustos {
  trafego: { meta: number; google: number; outros: number };
  imposto: number;
  vendedores: Array<{ vendedor: string; comissao: number; salario: number }>;
  outros: Array<{ descricao: string; valor: number }>;
  observacao: string | null;
  /** Taxas (%) do período: Pix, boleto e crédito 1x…12x (credito[0] = 1x). */
  taxas: { pix: number; boleto: number; credito: number[] };
}

/** Forma de pagamento identificada no comprovante: pix, boleto, credito_N, transferencia, dinheiro, outro, desconhecido. */
export interface PeriodPagamentos {
  porForma: Array<{ forma: string; valor: number; pedidos: number }>;
  semComprovante: { pedidos: number; valor: number };
  pedidos: Array<{
    pedidoId: string;
    pedido: string | null;
    cliente: string | null;
    data: string | null;
    venda: number;
    comprovante: 'sem' | 'parcial' | 'confere' | 'excedente' | 'na';
    invalidos: number;
    pagamentos: PagamentoLinha[];
  }>;
}

/** Por que a forma ficou "Não identificada": leitura falhou, não lida, IA não reconheceu, apagada na edição. */
export type MotivoNaoIdentificada = 'falhou' | 'pendente' | 'ia' | 'manual';

export interface PagamentoLinha {
  receiptId: string;
  forma: string;
  parcelas: number | null;
  valor: number;
  valorLido: boolean;
  motivo: MotivoNaoIdentificada | null;
  observacao: string | null;
  url: string;
  fileName: string | null;
}

/** Taxas (%) válidas a partir do mês `desde` (AAAA-MM) até a próxima vigência. */
export interface TaxaVigencia {
  desde: string;
  pix: number;
  boleto: number;
  credito: number[];
}

export interface FiscalConfig {
  startDate: string;
  staleDays: number;
  taxas: TaxaVigencia[];
}

export interface PeriodBase {
  faturamento: number;
  pedidos: number;
  custoNotas: number;
  abatimentos: number;
  /** Frete dos pedidos do mês (apurado no Tiny). */
  frete?: number;
  /** Pedidos com frete ainda não apurado (entram com frete 0). */
  fretePendentes?: number;
  /** Valor recebido por forma (comprovantes). */
  porForma?: Record<string, number>;
}

export interface PeriodResultado {
  linhas: Array<{ key: string; label: string; valor: number; pct: number | null; tipo: 'receita' | 'custo' | 'subtotal' | 'resultado' }>;
  totais: Record<'faturamento' | 'frete' | 'taxas' | 'custoProdutos' | 'margemBruta' | 'trafego' | 'imposto' | 'vendedores' | 'outros' | 'resultado', number>;
  indicadores: {
    pedidos: number;
    ticketMedio: number | null;
    trafegoPorPedido: number | null;
    roas: number | null;
    margemBrutaPct: number | null;
    resultadoPct: number | null;
  };
}

export interface PeriodPendencias {
  semNota: number;
  aguardando: number;
  parciais: number;
  notasConferir: number;
  dispensados: number;
  valorSemCusto: number;
}

/** Fechamento do período (mês do pedido). CLOSED = números congelados e alterações travadas. */
export interface FiscalPeriod {
  month: string;
  status: 'OPEN' | 'CLOSED';
  custos: PeriodCustos;
  salvo: boolean;
  sugestaoVendedores: PeriodCustos['vendedores'];
  base: PeriodBase;
  pendencias: PeriodPendencias;
  /** Comprovantes dos pedidos do mês: forma de pagamento, parcelas e valor. */
  pagamentos: PeriodPagamentos;
  /** Mês de onde vieram as taxas (quando este mês ainda não tinha as suas). */
  taxasHerdadasDe: string | null;
  /** Vigência (Configurar) de onde vêm as taxas do mês aberto. */
  taxasDesde: string | null;
  resultado: PeriodResultado;
  snapshot: { base: PeriodBase; custos: PeriodCustos; resultado: PeriodResultado; pendencias: PeriodPendencias; fechadoEm: string } | null;
  closedAt: string | null;
  closedById: string | null;
  reopenedAt: string | null;
  /** Notas que chegaram para pedidos do mês depois do fechamento (fora da foto). */
  notasDepois: number;
}

export interface FiscalOverview {
  month: string;
  /** Fechamento do período deste mês: CLOSED = travado para alterações. */
  periodo: { status: 'OPEN' | 'CLOSED'; closedAt: string | null };
  config: { startDate: string; staleDays: number };
  relinked: number;
  /** Prazo do fechamento do mês = fim do mês + N dias (tempo de fabricação). */
  fechamento: { prazo: string; prazoPassou: boolean; pronto: boolean };
  totais: {
    pedidosMes: number;
    vendaMes: number;
    pedidosComNota: number;
    vendaComNota: number;
    custo: number;
    margem: number;
    margemPct: number | null;
    coberturaPct: number | null;
    aguardando: number;
    valorAguardando: number;
    /** Pedidos com faturamento parcial (fora da margem até completar). */
    parciais: number;
    valorParciais: number;
    semNotaMes: number;
    valorSemNotaMes: number;
    dispensados: number;
    notasAValidar: number;
    parciaisTodos: number;
    parciaisAtrasados: number;
    pedidosSemNota: number;
    valorPedidosSemNota: number;
    notasMes: number;
    valorNotasMes: number;
    /** Abatimentos descontados na fatura deste mês. */
    valorAbatidoMes: number;
    /** Notas emitidas no mês − abatimentos descontados nela. */
    valorAPagarMes: number;
    creditosPendentes: number;
    valorCreditosPendentes: number;
    notasDePedidosAnteriores: number;
    valorNotasDePedidosAnteriores: number;
  };
  pedidosDoMes: MonthOrder[];
  notasAValidar: FiscalInvoiceRow[];
  pedidosSemNota: OrderWithoutInvoice[];
  notasDoMes: FiscalInvoiceRow[];
  /** Faturamento parcial de todos os meses (mais atrasados primeiro). */
  parciais: PartialOrder[];
  /** Dias sem nota nova para destacar um parcial como atrasado. */
  parcialAlertaDias: number;
  /** Abatimentos descontados na fatura do mês e ainda a descontar (todos os meses). */
  creditos: { abatidosNoMes: AjusteComPedido[]; pendentes: AjusteComPedido[] };
}

export interface UploadReport {
  arquivos: number;
  notas: number;
  novas: number;
  atualizadas: number;
  vinculadas: number;
  divergentes: number;
  semVinculo: number;
  erros: Array<{ arquivo: string; erro: string }>;
}

export interface OrderOption {
  id: string;
  numero: string | null;
  cliente: string | null;
  data: string | null;
  valor: number;
  situacao: string | null;
  empresa: string | null;
}

export interface NfeParty {
  nome: string | null;
  fantasia: string | null;
  doc: string | null;
  ie: string | null;
  endereco: string | null;
  telefone: string | null;
  email: string | null;
}

export interface NfeDetailItem {
  n: number;
  codigo: string | null;
  descricao: string | null;
  ncm: string | null;
  cfop: string | null;
  unidade: string | null;
  quantidade: number | null;
  valorUnitario: number | null;
  valor: number | null;
  desconto: number | null;
  ipi: number | null;
  icms: number | null;
  infAdProd: string | null;
}

/** Conteúdo do XML da NF-e (relido no servidor ao abrir a nota). */
export interface NfeDetail {
  chave: string | null;
  numero: string | null;
  serie: string | null;
  modelo: string | null;
  emissao: string | null;
  saida: string | null;
  natOp: string | null;
  tipo: 'entrada' | 'saida' | null;
  emitente: NfeParty;
  destinatario: NfeParty;
  itens: NfeDetailItem[];
  totais: {
    produtos: number | null;
    frete: number | null;
    seguro: number | null;
    desconto: number | null;
    outros: number | null;
    ipi: number | null;
    icms: number | null;
    icmsSt: number | null;
    total: number | null;
  };
  transporte: {
    modalidade: string | null;
    transportadora: string | null;
    doc: string | null;
    volumes: number | null;
    especie: string | null;
    pesoBruto: number | null;
    pesoLiquido: number | null;
  };
  duplicatas: Array<{ numero: string | null; vencimento: string | null; valor: number | null }>;
  pagamentos: Array<{ forma: string; valor: number | null }>;
  infCpl: string | null;
  infAdFisco: string | null;
  protocolo: { numero: string | null; data: string | null; status: string | null; motivo: string | null } | null;
}

/** Nota aberta para conferência: linha da listagem + XML + conferência com o pedido. */
export interface FiscalInvoiceDetail extends Omit<FiscalInvoiceRow, 'pedido'> {
  chave: string;
  statusSefaz: string | null;
  arquivo: string | null;
  enviadaEm: string;
  validadaEm: string | null;
  refs: Array<{ numero: string; nome: string | null; transportadora: string | null; fonte: string }>;
  pedido: {
    id: string;
    numero: string | null;
    cliente: string | null;
    valor: number;
    data: string | null;
    situacao: string | null;
    vendedor: string | null;
    empresa: string | null;
  } | null;
  conferencia: {
    venda: number;
    custo: number;
    custoNotas: number;
    abatimentos: number;
    ajustes: Ajuste[];
    margem: number;
    margemPct: number | null;
    /** O nome escrito na nota confere com o cliente do pedido? null = sem dado. */
    nomeConfere: boolean | null;
    notasDoPedido: Array<{ id: string; numero: string | null; emissao: string | null; valor: number; atual: boolean; itens: number }>;
    faturamento: Faturamento | null;
    /** Itens do pedido no Tiny (null = ainda não lidos). */
    itensPedido: Array<{ descricao: string | null; sku: string | null; quantidade: number }> | null;
    itensConferencia: ConferenciaItens | null;
  } | null;
  nfe: NfeDetail | null;
  erroLeitura: string | null;
}

/** Fechamento de faturas (SÓ o dono da conta — a API recusa os demais). */
export const fiscalCloseService = {
  async overview(month: string, pendencias: 'mes' | 'todas' = 'mes'): Promise<FiscalOverview> {
    const { data } = await api.get('/fiscal-close/overview', { params: { month, pendencias } });
    return unwrap(data);
  },
  async upload(file: File): Promise<UploadReport> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post('/fiscal-close/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180_000,
    });
    return unwrap(data);
  },
  async link(invoiceId: string, tinyDocumentId: string | null, nota?: string | null): Promise<void> {
    await api.patch(`/fiscal-close/invoices/${invoiceId}/link`, { tinyDocumentId, nota });
  },
  async reviewInvoice(invoiceId: string, acao: 'confirmar' | 'ignorar' | 'reabrir', nota?: string | null): Promise<void> {
    await api.patch(`/fiscal-close/invoices/${invoiceId}/review`, { acao, nota });
  },
  /** invoicingComplete: true = faturamento completo; false = aguardar outra nota; null = automático. */
  async reviewOrder(
    tinyDocumentId: string,
    body: { noInvoiceNeeded?: boolean; nota?: string | null; invoicingComplete?: boolean | null },
  ): Promise<void> {
    await api.patch(`/fiscal-close/orders/${tinyDocumentId}/review`, body);
  },
  async searchOrders(q: string): Promise<OrderOption[]> {
    const { data } = await api.get('/fiscal-close/orders/search', { params: { q } });
    return unwrap(data) ?? [];
  },
  async config(): Promise<FiscalConfig> {
    const { data } = await api.get('/fiscal-close/config');
    return unwrap(data);
  },
  async updateConfig(body: {
    startDate?: string;
    staleDays?: number;
    taxas?: TaxaVigencia;
    removerTaxasDesde?: string;
  }): Promise<FiscalConfig> {
    const { data } = await api.put('/fiscal-close/config', body);
    return unwrap(data);
  },
  async invoice(invoiceId: string): Promise<FiscalInvoiceDetail> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}`);
    return unwrap(data);
  },
  async addAdjustment(pedidoId: string, body: { valor: number; motivo: string; abatidoMes?: string | null }): Promise<Ajuste> {
    const { data } = await api.post(`/fiscal-close/orders/${pedidoId}/adjustments`, body);
    return unwrap(data);
  },
  async updateAdjustment(id: string, body: { valor?: number; motivo?: string; abatidoMes?: string | null }): Promise<Ajuste> {
    const { data } = await api.patch(`/fiscal-close/adjustments/${id}`, body);
    return unwrap(data);
  },
  async deleteAdjustment(id: string): Promise<void> {
    await api.delete(`/fiscal-close/adjustments/${id}`);
  },
  async period(month: string): Promise<FiscalPeriod> {
    const { data } = await api.get('/fiscal-close/period', { params: { month } });
    return unwrap(data);
  },
  async savePeriod(month: string, custos: PeriodCustos): Promise<FiscalPeriod> {
    const { data } = await api.put('/fiscal-close/period', { month, custos });
    return unwrap(data);
  },
  async closePeriod(month: string, custos: PeriodCustos, aceitarPendencias: boolean): Promise<FiscalPeriod> {
    const { data } = await api.post('/fiscal-close/period/close', { month, custos, aceitarPendencias });
    return unwrap(data);
  },
  /** Apura no Tiny o frete dos pedidos do mês (até 120 por vez). */
  async refreshPeriodFreight(month: string): Promise<{ apuracao: { checked: number; failed: number }; periodo: FiscalPeriod }> {
    const { data } = await api.post('/fiscal-close/period/refresh-freight', { month });
    return unwrap(data);
  },
  async reopenPeriod(month: string): Promise<FiscalPeriod> {
    const { data } = await api.post('/fiscal-close/period/reopen', { month });
    return unwrap(data);
  },
  async suggestions(invoiceId: string): Promise<Sugestao[]> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}/suggestions`);
    return unwrap(data);
  },
  async downloadXml(invoiceId: string): Promise<Blob> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}/xml`, { responseType: 'blob' });
    return data as Blob;
  },
};
