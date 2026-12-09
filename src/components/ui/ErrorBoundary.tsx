/**
 * ErrorBoundary: impede que um erro de renderização deixe a tela em
 * branco. Sem ele, um erro em qualquer componente (ex.: a busca global
 * abrindo com o erro #310 do React) desmonta o app inteiro e só o
 * recarregamento traz a tela de volta.
 *
 * - `fallback`: o que mostrar no lugar do conteúdo que quebrou. Quando
 * não informado, mostra um cartão com aviso e botão de recarregar.
 *   Para overlays (busca, tour), passe `fallback={null}` e use `onError`
 *   para avisar com um toast — o resto do site continua visível.
 * - `onError`: chamado com o erro capturado (ex.: mostrar um toast).
 * - Para resetar o erro ao trocar de aba, passe `key={aba}` no uso.
 */
import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="editorial-card m-4 p-5 text-center" role="alert">
        <p className="text-sm font-medium text-ink">
          Algo deu errado nesta parte do site.
        </p>
        <p className="mt-1 text-xs text-muted">
          O resto do site continua funcionando. Se o problema persistir,
          recarregue a página.
        </p>
        <button
          type="button"
          className="btn-primary mt-3 px-4 py-2 text-sm"
          onClick={() => window.location.reload()}
        >
          Recarregar a página
        </button>
      </div>
    );
  }
}
