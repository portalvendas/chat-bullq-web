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
  pedido: { id: string; numero: string | null; cliente: string | null; valor: number; data: string | null; situacao: string | null } | null;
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

export interface OrderWithInvoice {
  pedidoId: string;
  pedido: string | null;
  cliente: string | null;
  dataPedido: string | null;
  venda: number;
  custo: number;
  margem: number;
  margemPct: number | null;
  notas: string[];
  divergente: boolean;
}

export interface FiscalOverview {
  month: string;
  config: { startDate: string; staleDays: number };
  relinked: number;
  totais: {
    notasMes: number;
    valorNotasMes: number;
    pedidosComNota: number;
    venda: number;
    custo: number;
    margem: number;
    margemPct: number | null;
    notasAValidar: number;
    pedidosSemNota: number;
    valorPedidosSemNota: number;
  };
  notasAValidar: FiscalInvoiceRow[];
  pedidosSemNota: OrderWithoutInvoice[];
  pedidosComNota: OrderWithInvoice[];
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
  async overview(month: string): Promise<FiscalOverview> {
    const { data } = await api.get('/fiscal-close/overview', { params: { month } });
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
