import { api } from '@/lib/api';

/** Modo recesso (Configurações → Recesso). */
export interface RecessConfig {
  enabled: boolean;
  start: string | null;
  end: string | null;
  returnDate: string | null;
  callbackTime: string;
  message: string;
  templateId: string | null;
  channelId: string | null;
  pauseSalesbots: boolean;
}

export interface RecessData {
  config: RecessConfig;
  ativo: boolean;
  canais: Array<{ id: string; name: string }>;
  modelos: Array<{ id: string; name: string; bodyText: string; category: string }>;
  resumo: { mensagens: number; formularios: Record<string, number>; rechamadas: number };
}

export const recessService = {
  async get(): Promise<RecessData> {
    const { data } = await api.get('/recess/config');
    return (data?.data ?? data) as RecessData;
  },
  async save(cfg: RecessConfig): Promise<RecessData> {
    const { data } = await api.put('/recess/config', cfg);
    return (data?.data ?? data) as RecessData;
  },
};
