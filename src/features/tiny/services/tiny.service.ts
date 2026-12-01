import { api } from '@/lib/api';

/** Uma conta do Tiny conectada (uma por empresa/ERP). */
export interface TinyAccount {
  id: string;
  label: string;
  accountName: string | null;
  status: string;
  connected: boolean;
  lastPedidosSyncAt: string | null;
  lastOrcamentosSyncAt: string | null;
  lastError: string | null;
  documents: number;
  /** Usa o aplicativo próprio do Tiny desta empresa. */
  ownApp?: boolean;
}

export interface TinyStatus {
  connected: boolean;
  status?: string;
  accountName?: string | null;
  lastPedidosSyncAt?: string | null;
  lastOrcamentosSyncAt?: string | null;
  lastError?: string | null;
  /** Todas as contas do Tiny da organização. */
  accounts?: TinyAccount[];
}

export interface TinyDocument {
  id: string;
  kind: 'PEDIDO' | 'ORCAMENTO';
  tinyId: string;
  numero: string | null;
  situacao: string | null;
  data: string | null;
  valor: string | number | null;
  clienteNome: string | null;
  clienteCpfCnpj: string | null;
  clienteTelefone: string | null;
  clienteEmail: string | null;
  matchedBy: string | null;
}

export interface TinyLeadDocuments {
  pedidos: TinyDocument[];
  orcamentos: TinyDocument[];
}

export interface TinyVendorRow {
  vendedor: string;
  /** Leads (cards) criados no período com este vendedor como responsável. */
  leadsCount?: number;
  pedidosCount: number;
  pedidosTotal: number;
  propostasCount: number;
  propostasTotal: number;
}

export interface TinySummary {
  pedidos: { count: number; total: number };
  orcamentos: { count: number; total: number };
  leads: {
    count: number;
    /** média de leads/dia no período; null quando a janela é aberta ("Tudo"). */
    perDay: number | null;
    /** leads que o time nunca respondeu (sem OUTBOUND) no período. */
    noResponse: number;
  };
  /** Mesmos indicadores no período anterior de mesmo tamanho; null em "Tudo". */
  previous: {
    pedidos: { count: number; total: number };
    orcamentos: { count: number; total: number };
    leads: { count: number; perDay: number };
  } | null;
  porVendedor: TinyVendorRow[];
}

export interface TinyVendors {
  vendedores: string[];
  hasSemVendedor: boolean;
}

export interface TinyLeadNoResponse {
  cardId: string;
  title: string;
  name: string | null;
  phone: string | null;
  /** Conversa pra abrir no inbox; null quando o lead não tem conversa. */
  conversationId: string | null;
  /** 'whatsapp' = veio de mensagem do lead; 'funil' = criado como card. */
  origem: 'whatsapp' | 'funil';
  createdAt: string;
  /** Última mensagem do cliente; se nunca houve, a criação do lead. Base do
   *  "tempo sem contato". */
  lastContactAt: string;
  /** Por que está sem resposta (regra: robô na abertura conta como resposta). */
  motivo?: 'sem_contato' | 'nunca_respondido' | 'apos_robo' | 'aguardando_vendedor';
  /** Vendedora atribuída (do card; sem, a da conversa). */
  vendedor?: string | null;
  vendedorId?: string | null;
}

export interface TinyLeadsNoResponsePage {
  items: TinyLeadNoResponse[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export type LeadEntrada =
  | 'marketplace'
  | 'lead_ads'
  | 'landing_page'
  | 'whatsapp'
  | 'automacao'
  | 'importacao'
  | 'manual';

export interface TinyLeadUnassigned {
  cardId: string;
  name: string | null;
  phone: string | null;
  pipelineId: string;
  pipeline: string | null;
  stage: string | null;
  status: string;
  entrada: LeadEntrada;
  motivo: string;
  motivoLabel: string;
  conversationId: string | null;
  createdAt: string;
}

export interface TinyLeadsUnassignedPage {
  items: TinyLeadUnassigned[];
  breakdown: {
    porMotivo: { motivo: string; label: string; count: number }[];
    porFunil: { pipeline: string; count: number }[];
  };
  distribution: { enabled: boolean; funisSemRegra: string[] };
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface TinyChannelRow {
  canal: string;
  leads: number;
  respondidos: number;
  semResposta: number;
  medianaMin: number | null;
  medianaExpedienteMin: number | null;
  mediaExpedienteMin: number | null;
  ate15minPct: number | null;
  /** Propostas/pedidos do período (data do documento) no canal do lead do contato. */
  propostas: number;
  propostasValor: number;
  pedidos: number;
  pedidosValor: number;
}
export interface TinyLeadsByChannel {
  vendedor: string | null;
  total: TinyChannelRow;
  canais: TinyChannelRow[];
}

export interface TinyPeriod {
  from?: string;
  to?: string;
}

export interface TinyOrderRow {
  id: string;
  kind: 'PEDIDO' | 'ORCAMENTO';
  tinyId: string;
  /** Conta do Tiny (empresa) de onde veio. */
  integrationId?: string;
  empresa?: string;
  numero: string | null;
  situacao: string | null;
  data: string | null;
  valor: number | null;
  clienteNome: string | null;
  clienteTelefone: string | null;
  vendedor: string | null;
  matchedBy: string | null;
  diasOrcamentoUltimaMsg: number | null;
  /** Comprovantes de pagamento: quantos, soma e status vs total do pedido. */
  comprovanteCount?: number;
  comprovanteSoma?: number;
  comprovanteStatus?: 'sem' | 'parcial' | 'confere' | 'excedente' | 'na';
  lead: {
    id: string;
    name: string | null;
    phone: string | null;
    conversationId: string | null;
  } | null;
}

export interface TinyReceipt {
  id: string;
  url: string;
  mimeType: string | null;
  fileName: string | null;
  valor: number | null;
  metodo: string | null;
  parcelas: number | null;
  dataPagamento: string | null;
  ehComprovante: boolean | null;
  statusExtracao: string | null;
  observacao: string | null;
  createdAt: string;
}

export interface TinyLeadCandidate {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface TinyOrdersPage {
  items: TinyOrderRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface TinyItem {
  descricao: string;
  sku: string | null;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  infoAdicional: string | null;
}

export interface TinyResumo {
  totalProdutos: number | null;
  desconto: number | null;
  descontoPercent: number | null;
  frete: number | null;
  outrasDespesas: number | null;
  total: number | null;
  condicaoPagamento: string | null;
  formaRecebimento: string | null;
  meioPagamento: string | null;
  contaBancaria: string | null;
}

export interface TinyItemsResponse {
  items: TinyItem[];
  resumo: TinyResumo;
}

export interface CapiDocStats {
  total: number;
  ligadosForte: number;
  ligadosNome: number;
  semLigacao: number;
  enviados: number;
  enviadosSite: number;
}
export interface MetaCapiConfig {
  enabled: boolean;
  pixelId: string | null;
  apiVersion: string;
  testEventCode: string | null;
  currency: string;
  purchaseSituacoes: string[];
  addToCartEnabled: boolean;
  addToCartSituacoes: string[];
  qualifiedLeadEnabled: boolean;
  qualifiedLeadEventName: string;
  /** Etapas do funil que contam como lead qualificado. */
  qualifiedLeadStageIds: string[];
  /** Lead score mínimo (LP). 101 = critério de score desligado. */
  qualifiedLeadMinScore: number;
  /** URL padrão do site/LP para eventos "website". */
  websiteUrl: string | null;
  /** Envios de lead qualificado nos últimos 30 dias (null = nunca configurado). */
  qualifiedLeadStats: { sent: number; failed: number; last: string | null } | null;
  /** Saúde dos últimos 30 dias: vínculo com contato e envio como site. */
  docStats: { pedidos: CapiDocStats; orcamentos: CapiDocStats } | null;
  hasToken: boolean;
  lastError: string | null;
}
export interface MetaCapiConfigInput {
  enabled?: boolean;
  pixelId?: string | null;
  accessToken?: string | null;
  apiVersion?: string;
  testEventCode?: string | null;
  purchaseSituacoes?: string[];
  addToCartEnabled?: boolean;
  addToCartSituacoes?: string[];
  qualifiedLeadEnabled?: boolean;
  qualifiedLeadEventName?: string;
  qualifiedLeadStageIds?: string[];
  qualifiedLeadMinScore?: number;
  websiteUrl?: string | null;
}

function unwrap<T>(data: any): T {
  return (data?.data ?? data) as T;
}

export const tinyService = {
  async status(): Promise<TinyStatus> {
    const { data } = await api.get('/tiny/status');
    return unwrap<TinyStatus>(data);
  },
  /**
   * OAuth do Tiny. `integrationId` reconecta uma conta; `label` (sem id) conecta
   * uma NOVA conta (outra empresa). Sem nada: reconecta a conta principal.
   */
  async startOAuth(opts?: {
    integrationId?: string;
    label?: string;
    clientId?: string;
    clientSecret?: string;
  }): Promise<{ url: string }> {
    // App próprio da empresa: credenciais vão no CORPO (POST), nunca na URL.
    if (opts?.clientId || opts?.clientSecret) {
      const { data } = await api.post('/tiny/oauth/start', opts);
      return unwrap<{ url: string }>(data);
    }
    const { data } = await api.get('/tiny/oauth/start', {
      params: {
        ...(opts?.integrationId ? { integrationId: opts.integrationId } : {}),
        ...(opts?.label ? { label: opts.label } : {}),
      },
    });
    return unwrap<{ url: string }>(data);
  },
  async accounts(): Promise<TinyAccount[]> {
    const { data } = await api.get('/tiny/accounts');
    return unwrap<TinyAccount[]>(data) ?? [];
  },
  async renameAccount(integrationId: string, label: string): Promise<void> {
    await api.patch(`/tiny/accounts/${integrationId}`, { label });
  },
  async removeAccount(integrationId: string): Promise<void> {
    await api.delete(`/tiny/accounts/${integrationId}`);
  },
  async sync(integrationId?: string): Promise<{ pedidos: number; orcamentos: number; errors?: string[] }> {
    const { data } = await api.post('/tiny/sync', {}, { params: integrationId ? { integrationId } : {} });
    return unwrap(data);
  },
  async disconnect(integrationId?: string): Promise<void> {
    await api.delete('/tiny/connection', { params: integrationId ? { integrationId } : {} });
  },
  async documentsForContact(contactId: string): Promise<TinyLeadDocuments> {
    const { data } = await api.get('/tiny/documents', { params: { contactId } });
    return unwrap<TinyLeadDocuments>(data) ?? { pedidos: [], orcamentos: [] };
  },
  async summary(
    period: TinyPeriod = {},
    vendedor?: string,
    channels?: string[],
    empresas?: string[],
  ): Promise<TinySummary> {
    const { data } = await api.get('/tiny/summary', {
      params: {
        ...period,
        ...(vendedor ? { vendedor } : {}),
        ...(channels?.length ? { channel: channels.join(',') } : {}),
        ...(empresas?.length ? { empresa: empresas.join(',') } : {}),
      },
    });
    return unwrap<TinySummary>(data);
  },
  /** Origens (canais) possíveis para o filtro por canal. */
  async leadChannels(): Promise<string[]> {
    const { data } = await api.get('/tiny/lead-channels');
    return unwrap<string[]>(data) ?? [];
  },
  async leadsNoResponse(
    period: TinyPeriod = {},
    page = 1,
    limit = 50,
    channels?: string[],
  ): Promise<TinyLeadsNoResponsePage> {
    const { data } = await api.get('/tiny/leads-no-response', {
      params: { page, limit, ...period, ...(channels?.length ? { channel: channels.join(',') } : {}) },
    });
    return unwrap<TinyLeadsNoResponsePage>(data);
  },
  /** Leads (cards) do período SEM vendedor, com o motivo de cada um. */
  async leadsUnassigned(
    period: TinyPeriod = {},
    page = 1,
    limit = 50,
  ): Promise<TinyLeadsUnassignedPage> {
    const { data } = await api.get('/tiny/leads-unassigned', {
      params: { page, limit, ...period },
    });
    return unwrap<TinyLeadsUnassignedPage>(data);
  },
  /** Aplica a distribuição agora nos cards ABERTOS sem vendedor do período. */
  async redistributeUnassigned(
    period: TinyPeriod = {},
  ): Promise<{ checked: number; assigned: number; stillUnassigned: number }> {
    const { data } = await api.post('/lead-distribution/redistribute', period);
    return unwrap<{ checked: number; assigned: number; stillUnassigned: number }>(data);
  },
  async vendors(period: TinyPeriod = {}): Promise<TinyVendors> {
    const { data } = await api.get('/tiny/vendors', { params: period });
    return unwrap<TinyVendors>(data) ?? { vendedores: [], hasSemVendedor: false };
  },
  async setVendedor(docId: string, vendedor: string | null): Promise<void> {
    await api.patch(`/tiny/documents/${docId}/vendedor`, { vendedor });
  },
  async listReceipts(docId: string): Promise<TinyReceipt[]> {
    const { data } = await api.get(`/tiny/documents/${docId}/comprovantes`);
    return unwrap<TinyReceipt[]>(data) ?? [];
  },
  async uploadReceipt(docId: string, file: File): Promise<TinyReceipt> {
    const form = new FormData();
    form.append('file', file, file.name);
    const { data } = await api.post(
      `/tiny/documents/${docId}/comprovante`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return unwrap<TinyReceipt>(data);
  },
  async updateReceipt(
    docId: string,
    receiptId: string,
    dto: {
      valor?: number | null;
      metodo?: string | null;
      parcelas?: number | null;
      dataPagamento?: string | null;
    },
  ): Promise<TinyReceipt> {
    const { data } = await api.patch(
      `/tiny/documents/${docId}/comprovante/${receiptId}`,
      dto,
    );
    return unwrap<TinyReceipt>(data);
  },
  async deleteReceipt(docId: string, receiptId: string): Promise<void> {
    await api.delete(`/tiny/documents/${docId}/comprovante/${receiptId}`);
  },
  /** Origem dos leads por canal + tempo de resposta (geral ou de um vendedor). */
  async leadsByChannel(period: TinyPeriod = {}, vendedor?: string): Promise<TinyLeadsByChannel> {
    const { data } = await api.get('/tiny/leads-by-channel', {
      params: { ...period, ...(vendedor ? { vendedor } : {}) },
    });
    return unwrap<TinyLeadsByChannel>(data);
  },
  /** Relatório .xlsx com os mesmos filtros da tela (período, vendedor, comprovante). */
  async exportReport(period: TinyPeriod = {}, vendedor?: string, comprovante?: string): Promise<Blob> {
    const { data } = await api.get('/tiny/export', {
      params: {
        ...period,
        ...(vendedor ? { vendedor } : {}),
        ...(comprovante ? { comprovante } : {}),
      },
      responseType: 'blob',
    });
    return data as Blob;
  },
  async orders(
    kind: 'PEDIDO' | 'ORCAMENTO',
    page = 1,
    limit = 30,
    period: TinyPeriod = {},
    vendedor?: string,
    comprovante?: string,
    channels?: string[],
    empresas?: string[],
  ): Promise<TinyOrdersPage> {
    const { data } = await api.get('/tiny/orders', {
      params: {
        kind,
        page,
        limit,
        ...period,
        ...(vendedor ? { vendedor } : {}),
        ...(comprovante ? { comprovante } : {}),
        ...(channels?.length ? { channel: channels.join(',') } : {}),
        ...(empresas?.length ? { empresa: empresas.join(',') } : {}),
      },
    });
    return unwrap<TinyOrdersPage>(data);
  },
  async items(docId: string): Promise<TinyItemsResponse> {
    const { data } = await api.get(`/tiny/documents/${docId}/items`);
    const r = unwrap<TinyItemsResponse>(data);
    return {
      items: r?.items ?? [],
      resumo:
        r?.resumo ?? {
          totalProdutos: null,
          desconto: null,
          descontoPercent: null,
          frete: null,
          outrasDespesas: null,
          total: null,
          condicaoPagamento: null,
          formaRecebimento: null,
          meioPagamento: null,
          contaBancaria: null,
        },
    };
  },
  async openConversation(
    docId: string,
  ): Promise<{ conversationId: string; created: boolean }> {
    const { data } = await api.post(`/tiny/documents/${docId}/conversation`, {});
    return unwrap<{ conversationId: string; created: boolean }>(data);
  },
  async enrichContacts(): Promise<{ scanned: number; enriched: number }> {
    const { data } = await api.post('/tiny/enrich-contacts', {});
    return unwrap<{ scanned: number; enriched: number }>(data) ?? { scanned: 0, enriched: 0 };
  },
  async searchLeads(q: string, limit = 10): Promise<TinyLeadCandidate[]> {
    const { data } = await api.get('/tiny/lead-search', { params: { q, limit } });
    return unwrap<{ items: TinyLeadCandidate[] }>(data)?.items ?? [];
  },
  async setLead(
    docId: string,
    contactId: string | null,
  ): Promise<{ ok: true; lead: { id: string; name: string | null; phone: string | null } | null }> {
    const { data } = await api.patch(`/tiny/documents/${docId}/lead`, { contactId });
    return unwrap(data);
  },
  async capiConfig(): Promise<MetaCapiConfig> {
    const { data } = await api.get('/tiny/capi/config');
    return unwrap<MetaCapiConfig>(data);
  },
  async updateCapiConfig(dto: MetaCapiConfigInput): Promise<MetaCapiConfig> {
    const { data } = await api.put('/tiny/capi/config', dto);
    return unwrap<MetaCapiConfig>(data);
  },
};

/** Situações de pedido do Tiny (pra multiseleção de Purchase). */
export const TINY_PEDIDO_SITUACOES = [
  'Aberta',
  'Aprovada',
  'Preparando Envio',
  'Faturada',
  'Pronto Envio',
  'Enviada',
  'Entregue',
  'Dados Incompletos',
  'Cancelada',
  'Não Entregue',
];
