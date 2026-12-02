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
  /** null = pedido sem nota. */
  faturamento: Faturamento | null;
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

export interface FiscalOverview {
  month: string;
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
    pedidosSemNota: number;
    valorPedidosSemNota: number;
    notasMes: number;
    valorNotasMes: number;
    notasDePedidosAnteriores: number;
    valorNotasDePedidosAnteriores: number;
  };
  pedidosDoMes: MonthOrder[];
  notasAValidar: FiscalInvoiceRow[];
  pedidosSemNota: OrderWithoutInvoice[];
  notasDoMes: FiscalInvoiceRow[];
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
    margem: number;
    margemPct: number | null;
    /** O nome escrito na nota confere com o cliente do pedido? null = sem dado. */
    nomeConfere: boolean | null;
    notasDoPedido: Array<{ id: string; numero: string | null; emissao: string | null; valor: number; atual: boolean; itens: number }>;
    faturamento: Faturamento | null;
    /** Itens do pedido no Tiny (null = ainda não lidos). */
    itensPedido: Array<{ descricao: string | null; sku: string | null; quantidade: number }> | null;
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
  async updateConfig(body: { startDate?: string; staleDays?: number }): Promise<{ startDate: string; staleDays: number }> {
    const { data } = await api.put('/fiscal-close/config', body);
    return unwrap(data);
  },
  async invoice(invoiceId: string): Promise<FiscalInvoiceDetail> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}`);
    return unwrap(data);
  },
  async downloadXml(invoiceId: string): Promise<Blob> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}/xml`, { responseType: 'blob' });
    return data as Blob;
  },
};
