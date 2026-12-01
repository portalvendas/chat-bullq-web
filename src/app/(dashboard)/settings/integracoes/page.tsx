'use client';

/**
 * Configurações → Integrações. ERP Olist Tiny com VÁRIAS contas (uma por
 * empresa/ERP): cada conta tem seu nome, estado, sync, reconexão e
 * desconexão. Os pedidos/orçamentos de todas caem nos mesmos leads do CRM.
 * O sync automático roda a cada 15min no backend para todas as contas ativas.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Loader2,
  Plug,
  RefreshCw,
  Unplug,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Pencil,
  Trash2,
  Building2,
} from 'lucide-react';
import { tinyService, type TinyAccount } from '@/features/tiny/services/tiny.service';
import { MetaCapiCard } from '@/features/tiny/components/meta-capi-card';

function fmt(v?: string | null): string {
  if (!v) return 'nunca';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR');
}

const STATUS_LABEL: Record<string, string> = {
  active: 'Conectada',
  pending: 'Aguardando autorização',
  error: 'Com erro',
  revoked: 'Desconectada',
};

const btnGhost =
  'inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700';
const btnDanger =
  'inline-flex items-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/40 dark:hover:bg-red-900/20';

export default function IntegracoesPage() {
  const qc = useQueryClient();
  const params = useSearchParams();
  const [newLabel, setNewLabel] = useState('');
  const [newClientId, setNewClientId] = useState('');
  const [newClientSecret, setNewClientSecret] = useState('');
  const [adding, setAdding] = useState(false);

  const { data: status, isLoading } = useQuery({
    queryKey: ['tiny-status'],
    queryFn: () => tinyService.status(),
    staleTime: 15_000,
  });
  const accounts: TinyAccount[] = status?.accounts ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ['tiny-status'] });

  // Toast ao voltar do OAuth (callback redireciona com ?tiny=connected|error|duplicate).
  useEffect(() => {
    const t = params.get('tiny');
    if (t === 'connected') {
      toast.success('Conta do Tiny conectada com sucesso');
      refresh();
    } else if (t === 'duplicate') {
      toast.error(
        'Essa conta do Tiny já está conectada. Saia do Tiny, entre com a conta da outra empresa e conecte de novo.',
        { duration: 10000 },
      );
      refresh();
    } else if (t === 'wrong_account') {
      toast.error(
        'Você entrou com OUTRA conta do Tiny ao reconectar. A conexão anterior foi mantida. Para outra empresa, use "Conectar outra empresa".',
        { duration: 12000 },
      );
      refresh();
    } else if (t === 'error') {
      toast.error('Falha ao conectar o Tiny — tente novamente');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const connect = useMutation({
    mutationFn: (opts?: { integrationId?: string; label?: string; clientId?: string; clientSecret?: string }) =>
      tinyService.startOAuth(opts),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: () => toast.error('Não foi possível iniciar a conexão'),
  });

  const syncAll = useMutation({
    mutationFn: (integrationId?: string) => tinyService.sync(integrationId),
    onSuccess: (r) => {
      toast.success(`Sincronizado: ${r.pedidos} pedidos, ${r.orcamentos} propostas`);
      if (r.errors?.length) toast.error(`Com erro: ${r.errors.join(' | ')}`, { duration: 10000 });
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao sincronizar'),
  });

  const disconnect = useMutation({
    mutationFn: (integrationId: string) => tinyService.disconnect(integrationId),
    onSuccess: () => {
      toast.success('Conta desconectada (os pedidos já importados continuam no CRM)');
      refresh();
    },
  });

  const rename = useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) => tinyService.renameAccount(id, label),
    onSuccess: () => {
      toast.success('Nome atualizado');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao renomear'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => tinyService.removeAccount(id),
    onSuccess: () => {
      toast.success('Conta removida');
      refresh();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Falha ao remover'),
  });

  const anyConnected = !!status?.connected;

  const startNew = () => {
    const label = newLabel.trim();
    if (!label) {
      toast.error('Informe o nome da empresa');
      return;
    }
    const clientId = newClientId.trim();
    const clientSecret = newClientSecret.trim();
    if (!!clientId !== !!clientSecret) {
      toast.error('Preencha o Client ID e o Client Secret juntos (ou deixe os dois vazios)');
      return;
    }
    connect.mutate({ label, ...(clientId ? { clientId, clientSecret } : {}) });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Integrações</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Conecte sistemas externos ao Kortia CRM.
        </p>
      </div>

      <div className="rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
            <Plug className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-medium text-zinc-900 dark:text-zinc-100">ERP Olist Tiny</h3>
            <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
              Traz pedidos e propostas de cada empresa e vincula automaticamente aos leads do CRM (por
              CPF/CNPJ, telefone, e-mail ou nome). Você pode conectar uma conta do Tiny por empresa.
              Sincroniza a cada 15 minutos.
            </p>
          </div>
          {accounts.some((a) => a.connected) && (
            <button onClick={() => syncAll.mutate(undefined)} disabled={syncAll.isPending} className={btnGhost}>
              {syncAll.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Sincronizar todas
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {accounts.length === 0 && <p className="text-xs text-zinc-400">Nenhuma conta conectada.</p>}
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                busy={connect.isPending || syncAll.isPending || disconnect.isPending || rename.isPending || remove.isPending}
                onReconnect={() => connect.mutate({ integrationId: a.id })}
                onReconnectWithApp={(clientId, clientSecret) =>
                  connect.mutate({ integrationId: a.id, clientId, clientSecret })
                }
                onSync={() => syncAll.mutate(a.id)}
                onDisconnect={() => {
                  if (confirm(`Desconectar "${a.label}"? Os pedidos já importados continuam no CRM.`)) {
                    disconnect.mutate(a.id);
                  }
                }}
                onRename={(label) => rename.mutate({ id: a.id, label })}
                onRemove={() => {
                  if (confirm(`Remover "${a.label}"?`)) remove.mutate(a.id);
                }}
              />
            ))}

            {/* Nova conta (outra empresa) */}
            {adding || accounts.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-300 p-3 dark:border-zinc-700">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nome da empresa (como vai aparecer no CRM)
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Ex.: Armazém Decora"
                    maxLength={80}
                    className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  />
                  <button
                    onClick={startNew}
                    disabled={connect.isPending}
                    className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                    Conectar no Tiny
                  </button>
                </div>
                {accounts.length > 0 && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Client ID do aplicativo</label>
                      <input
                        value={newClientId}
                        onChange={(e) => setNewClientId(e.target.value)}
                        placeholder="tiny-api-…"
                        autoComplete="off"
                        className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Client Secret do aplicativo</label>
                      <input
                        type="password"
                        value={newClientSecret}
                        onChange={(e) => setNewClientSecret(e.target.value)}
                        autoComplete="new-password"
                        className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <p className="text-[11px] text-zinc-500 sm:col-span-2">
                      Os aplicativos do Tiny são privados por conta: crie um aplicativo no Tiny DESTA empresa
                      (Configurações › Aplicativos) com a URL de redirecionamento do Kortia e cole aqui o Client
                      ID e o Client Secret. O secret fica guardado cifrado.
                    </p>
                  </div>
                )}
                <p className="mt-2 text-[11px] text-zinc-500">
                  Antes de conectar outra empresa, saia do Tiny (ou use uma janela anônima) e entre com o
                  usuário da conta dessa empresa. Se o navegador estiver logado na conta já conectada, o
                  Kortia recusa a conexão para não duplicar pedidos.
                </p>
              </div>
            ) : (
              <button onClick={() => setAdding(true)} className={btnGhost}>
                <Plus className="h-3.5 w-3.5" /> Conectar outra empresa (outro Tiny)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Meta CAPI — vendas de TODAS as empresas vão para o mesmo pixel */}
      {anyConnected && <MetaCapiCard />}
    </div>
  );
}

function AccountRow({
  account: a,
  busy,
  onReconnectWithApp,
  onReconnect,
  onSync,
  onDisconnect,
  onRename,
  onRemove,
}: {
  account: TinyAccount;
  busy: boolean;
  onReconnectWithApp: (clientId: string, clientSecret: string) => void;
  onReconnect: () => void;
  onSync: () => void;
  onDisconnect: () => void;
  onRename: (label: string) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(a.label);
  const [appOpen, setAppOpen] = useState(false);
  const [cid, setCid] = useState('');
  const [csec, setCsec] = useState('');
  const ok = a.connected;
  return (
    <div className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {editing ? (
            <div className="flex items-center gap-1.5">
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={80}
                autoFocus
                className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button
                onClick={() => {
                  onRename(label);
                  setEditing(false);
                }}
                className={btnGhost}
              >
                Salvar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Building2 className="h-4 w-4 text-zinc-400" />
              <span className="font-medium text-zinc-900 dark:text-zinc-100">{a.label}</span>
              <button onClick={() => setEditing(true)} title="Renomear" className="text-zinc-400 hover:text-zinc-700">
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="mt-1 space-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            <div className={`flex items-center gap-1 ${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {STATUS_LABEL[a.status] ?? a.status}
              {a.accountName && a.accountName !== a.label ? ` · conta ${a.accountName}` : ''}
            </div>
            <div>
              {a.documents} pedidos/propostas importados · último sync {fmt(a.lastPedidosSyncAt)}
            </div>
            {a.lastError && <div className="text-red-500">Último erro: {a.lastError}</div>}
            {a.ownApp && <div>Usa o aplicativo próprio do Tiny desta empresa.</div>}
            <button onClick={() => setAppOpen((v) => !v)} className="text-primary underline-offset-2 hover:underline">
              {a.ownApp ? 'Trocar aplicativo do Tiny' : 'Usar aplicativo próprio do Tiny desta empresa'}
            </button>
          </div>
          {appOpen && (
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                value={cid}
                onChange={(e) => setCid(e.target.value)}
                placeholder="Client ID"
                autoComplete="off"
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <input
                type="password"
                value={csec}
                onChange={(e) => setCsec(e.target.value)}
                placeholder="Client Secret"
                autoComplete="new-password"
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button
                disabled={busy || !cid.trim() || !csec.trim()}
                onClick={() => onReconnectWithApp(cid.trim(), csec.trim())}
                className={btnGhost}
              >
                <Plug className="h-3.5 w-3.5" /> Salvar e autorizar
              </button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ok ? (
            <>
              <button onClick={onSync} disabled={busy} className={btnGhost}>
                <RefreshCw className="h-3.5 w-3.5" /> Sincronizar
              </button>
              <button onClick={onDisconnect} disabled={busy} className={btnDanger}>
                <Unplug className="h-3.5 w-3.5" /> Desconectar
              </button>
            </>
          ) : (
            <>
              <button onClick={onReconnect} disabled={busy} className={btnGhost}>
                <Plug className="h-3.5 w-3.5" /> {a.status === 'pending' ? 'Autorizar no Tiny' : 'Reconectar'}
              </button>
              {a.documents === 0 && (
                <button onClick={onRemove} disabled={busy} className={btnDanger}>
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
