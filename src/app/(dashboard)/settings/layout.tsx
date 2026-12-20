'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Radio, Users, Tags, Bell, Building2, KeyRound, Sparkles, BookUser, BookOpen, Facebook, ListChecks, Upload, Copy, Shield, Plug, Shuffle, ClipboardCheck, MessageSquareText, Bot, Send, Palmtree } from 'lucide-react';

const tabs = [
  { href: '/settings/channels', label: 'Canais', icon: Radio },
  { href: '/settings/lead-ads', label: 'Lead Ads', icon: Facebook },
  { href: '/settings/integracoes', label: 'Integrações', icon: Plug },
  { href: '/settings/distribuicao', label: 'Distribuição', icon: Shuffle },
  { href: '/settings/primeiro-contato', label: '1º contato', icon: Send },
  { href: '/settings/recesso', label: 'Recesso', icon: Palmtree },
  { href: '/settings/vendedores-ia', label: 'Vendedores IA', icon: Bot },
  { href: '/settings/rotina', label: 'Rotina', icon: ClipboardCheck },
  { href: '/settings/quick-replies', label: 'Respostas rápidas', icon: MessageSquareText },
  { href: '/settings/general', label: 'Geral', icon: Building2 },
  { href: '/settings/ai', label: 'IA', icon: Sparkles },
  { href: '/settings/knowledge', label: 'Conhecimento', icon: BookOpen },
  { href: '/settings/members', label: 'Membros', icon: Users },
  { href: '/settings/groups', label: 'Grupos', icon: Shield },
  { href: '/settings/contacts', label: 'Contatos', icon: BookUser },
  { href: '/settings/custom-fields', label: 'Campos', icon: ListChecks },
  { href: '/settings/import', label: 'Importar', icon: Upload },
  { href: '/settings/duplicados', label: 'Duplicados', icon: Copy },
  { href: '/settings/tags', label: 'Tags', icon: Tags },
  { href: '/settings/notifications', label: 'Notificações', icon: Bell },
  { href: '/settings/api-keys', label: 'API Keys', icon: KeyRound },
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    // Container rolável de altura cheia: o layout do dashboard dá altura
    // limitada (flex-1 min-h-0) mas sem overflow — então QUALQUER aba de
    // settings mais alta que a viewport ficava cortada e sem scroll. Aqui
    // habilitamos o scroll vertical uma única vez pra todas as abas, sem
    // tocar no layout global (que precisa ficar fixo pras telas app: inbox,
    // kanban, etc.).
    <div className="h-full overflow-y-auto">
    <div className="mx-auto w-full max-w-4xl p-6">
      <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Configurações</h1>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Gerencie sua organização e integrações
      </p>

      <nav className="mt-6 flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
        {tabs.map((tab) => {
          const isActive = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-300'
              }`}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-8">{children}</div>
    </div>
    </div>
  );
}
