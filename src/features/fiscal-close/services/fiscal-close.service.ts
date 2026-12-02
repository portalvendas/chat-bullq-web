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

export type PedidoStatus = 'com_nota' | 'conferir' | 'aguardando' | 'sem_nota' | 'dispensado';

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
  async reviewOrder(tinyDocumentId: string, body: { noInvoiceNeeded?: boolean; nota?: string | null }): Promise<void> {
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
  async downloadXml(invoiceId: string): Promise<Blob> {
    const { data } = await api.get(`/fiscal-close/invoices/${invoiceId}/xml`, { responseType: 'blob' });
    return data as Blob;
  },
};
