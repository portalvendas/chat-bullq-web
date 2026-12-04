import { api } from '@/lib/api';

const unwrap = <T,>(d: any): T => (d?.data ?? d) as T;

export type CallbackSituacao = 'atrasada' | 'hoje' | 'proxima';

/** Rechamada agendada de um lead. */
export interface LeadCallback {
  id: string;
  scheduledAt: string;
  note: string | null;
  status: 'PENDING' | 'DONE' | 'CANCELED';
  situacao: CallbackSituacao | null;
  avisado: boolean;
  doneAt: string | null;
  /** manual | mensagem (concluída sozinha quando o vendedor falou com o lead) */
  doneHow: string | null;
  contact: { id: string; name: string | null; phone: string | null } | null;
  conversationId: string | null;
  card: { id: string; title: string; pipelineId: string } | null;
  assignedTo: { id: string; name: string } | null;
  createdById: string | null;
  /** Link que abre o lead (conversa ou card). */
  url: string;
}

export const callbacksService = {
  async create(body: {
    conversationId?: string | null;
    cardId?: string | null;
    scheduledAt: string;
    note?: string | null;
    assignedToId?: string | null;
  }): Promise<LeadCallback> {
    const { data } = await api.post('/callbacks', body);
    return unwrap(data);
  },
  async list(params: { scope?: 'mine' | 'all'; status?: 'pending' | 'done'; userId?: string }): Promise<{
    items: LeadCallback[];
    totais: { atrasadas: number; hoje: number; proximas: number };
  }> {
    const { data } = await api.get('/callbacks', { params });
    return unwrap(data);
  },
  async forTarget(params: { conversationId?: string; cardId?: string }): Promise<LeadCallback[]> {
    const { data } = await api.get('/callbacks/for', { params });
    return unwrap(data);
  },
  async update(
    id: string,
    body: { scheduledAt?: string; note?: string | null; status?: 'DONE' | 'CANCELED'; assignedToId?: string | null },
  ): Promise<LeadCallback> {
    const { data } = await api.patch(`/callbacks/${id}`, body);
    return unwrap(data);
  },
};

/** "hoje 14:30" · "amanhã 09:00" · "05/12 14:30" */
export function quandoTxt(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = (x: Date) => x.toDateString();
  const amanha = new Date(now.getTime() + 86_400_000);
  if (dia(d) === dia(now)) return `hoje ${hora}`;
  if (dia(d) === dia(amanha)) return `amanhã ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora}`;
}
