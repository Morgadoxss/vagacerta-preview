/**
 * Barra lateral do VagaCerta: fixa à esquerda no desktop e drawer
 * deslizante no celular. Logo no topo: maleta azul com brilho
 * (src/assets/logo.svg), com o nome "VagaCerta" em sans ao lado. Itens
 * em pílula — o ativo com fundo índigo suave e texto índigo — e cartão
 * da conta no rodapé. Sem submenus: tudo por clique direto.
 * Usuários só entra na lista quando o dono/admin está logado (a regra
 * vive no App; aqui a lista já vem pronta).
 */
import {
  LogOut,
  Moon,
  Search,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react';
import logoUrl from '../../assets/logo.svg';
import type { AppTab, ThemeMode } from '../../hooks/useAppState';

export interface SidebarNavItem {
  id: AppTab;
  label: string;
  icon: LucideIcon;
}

interface AppSidebarProps {
  activeTab: AppTab;
  items: SidebarNavItem[];
  activeAlertsCount: number;
  geminiReady: boolean;
  /** A pessoa colou a própria chave (diferente do automático do servidor). */
  hasBrowserKey: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (tab: AppTab) => void;
  onOpenAiConfig: () => void;
  onSignOut: () => void;
  /** Abre a busca global (Ctrl+K). */
  onOpenSearch: () => void;
  userEmail: string | null;
  isLoggedIn: boolean;
  /** Só no drawer móvel: mostra o botão de fechar. */
  onClose?: () => void;
}

export function SidebarLogo({ onNavigate }: { onNavigate: (tab: AppTab) => void }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate('inicio')}
      className="flex shrink-0 items-center gap-2.5 text-left"
      aria-label="VagaCerta — ir para o início"
    >
      <img
        src={logoUrl}
        alt=""
        aria-hidden="true"
        className="h-10 w-10 shrink-0 rounded-2xl object-cover shadow-[0_6px_16px_-6px_rgb(79_70_229/0.55)]"
      />
      <span className="font-sans text-[26px] font-bold leading-none tracking-tight text-ink">
        VagaCerta
      </span>
    </button>
  );
}

export function AppSidebar({
  activeTab,
  items,
  activeAlertsCount,
  geminiReady,
  hasBrowserKey,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenAiConfig,
  onSignOut,
  onOpenSearch,
  userEmail,
  isLoggedIn,
  onClose,
}: AppSidebarProps) {
  return (
    <div className="flex h-full flex-col gap-1 overflow-y-auto px-4 py-5">
      <div className="flex items-center justify-between px-1">
        <SidebarLogo onNavigate={onNavigate} />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            autoFocus
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-track/70 hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenSearch}
        className="mt-6 flex w-full items-center gap-3 rounded-full border border-line bg-card px-4 py-2.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-ink"
        aria-label="Buscar no site (Ctrl+K)"
        title="Buscar no site (Ctrl+K)"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="flex-1 text-left">Buscar…</span>
        <kbd className="rounded border border-line bg-track/60 px-1.5 py-0.5 text-[10px] font-medium text-muted">
          Ctrl K
        </kbd>
      </button>

      <nav className="mt-2 flex flex-col gap-1" aria-label="Navegação principal">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-all duration-200 ${
                isActive
                  ? 'bg-accent-soft font-semibold text-accent-strong'
                  : 'text-muted hover:bg-track/70 hover:text-ink'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-left">{item.label}</span>
              {item.id === 'alertas' && activeAlertsCount > 0 && (
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-strong">
                  {activeAlertsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-2 pt-6">
        <button
          type="button"
          onClick={onOpenAiConfig}
          className={`inline-flex w-full flex-col items-center justify-center gap-0.5 rounded-full border px-3 py-2 transition-colors ${
            geminiReady
              ? 'border-success/40 bg-success-soft text-success-strong'
              : 'border-line bg-card text-ink hover:border-accent/50'
          }`}
          title={
            hasBrowserKey
              ? 'Gemini conectado com a sua chave — toque para trocar ou remover'
              : geminiReady
                ? 'Gemini conectado (automático) — toque para colar a sua própria chave'
                : 'Colar a chave gratuita do Gemini — toque aqui'
          }
        >
          <span className="inline-flex items-center gap-2 text-xs font-medium">
            <span
              className={`h-2 w-2 rounded-full ${
                geminiReady ? 'bg-success' : 'bg-cyan'
              }`}
            />
            {geminiReady ? 'Gemini conectado' : 'Modo Local · IA'}
          </span>
          <span className="text-[11px] font-normal leading-tight text-muted">
            {hasBrowserKey
              ? 'Sua chave — trocar ou remover'
              : geminiReady
                ? 'Ligado automaticamente'
                : 'Colar chave grátis do Gemini'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-track/70 hover:text-ink"
          aria-label={theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-cyan" />
          ) : (
            <Moon className="h-4 w-4 text-ink" />
          )}
          {theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
        </button>

        {isLoggedIn && userEmail ? (
          <div className="rounded-2xl bg-track/60 p-3">
            <p
              className="truncate text-sm font-medium text-ink"
              title={userEmail}
            >
              {userEmail}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Seus dados ficam separados por conta.
            </p>
            <button
              type="button"
              onClick={onSignOut}
              className="btn-secondary mt-2.5 w-full"
              title="Sair da conta"
            >
              <LogOut className="h-4 w-4" />
              Sair
            </button>
          </div>
        ) : (
          <p className="rounded-2xl bg-track/60 p-3 text-xs text-muted">
            Modo local: os dados ficam só neste navegador.
          </p>
        )}
      </div>
    </div>
  );
}
