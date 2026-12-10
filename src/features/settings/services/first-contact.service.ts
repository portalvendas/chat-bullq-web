import { api } from '@/lib/api';

/** 1º contato automático de leads de formulário (Configurações → 1º contato). */
export interface FirstContactConfig {
  enabled: boolean;
  delayMinutes: number;
  channelId: string | null;
  templateId: string | null;
  toStageId: string | null;
}

export interface FirstContactData {
  config: FirstContactConfig;
  opcoes: {
    canais: Array<{ id: string; name: string }>;
    modelos: Array<{ id: string; name: string; language: string; bodyText: string; category: string; channelId: string | null; variaveis: number }>;
    funis: Array<{ id: string; name: string; etapas: Array<{ id: string; name: string }> }>;
  };
  resumo: { enviado: number; pulado: number; erro: number; motivos: Record<string, number> };
  recentes: Array<{ cardId: string; lead: string; vendedora: string | null; status: string | null; motivo: string | null; at: string | null }>;
}

export const firstContactService = {
  async get(): Promise<FirstContactData> {
    const { data } = await api.get('/lead-first-contact/config');
    return (data?.data ?? data) as FirstContactData;
  },
  async save(cfg: FirstContactConfig): Promise<FirstContactData> {
    const { data } = await api.put('/lead-first-contact/config', cfg);
    return (data?.data ?? data) as FirstContactData;
  },
};
