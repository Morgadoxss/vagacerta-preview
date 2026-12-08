import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-20 right-4 z-50 flex w-full max-w-sm flex-col gap-2 md:bottom-5"
      role="region"
      aria-label="Notificações"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-danger" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-info" />
          );

        return (
          <div
            key={toast.id}
            className="flex items-center gap-3 rounded-card-sm border border-line bg-card px-4 py-3 text-sm text-ink shadow-lg"
          >
            {icon}
            <span className="flex-1 leading-snug">{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={() => {
                  toast.onUndo?.();
                  onDismiss(toast.id);
                }}
                className="rounded-field px-2.5 py-1 text-xs font-medium text-accent-strong hover:bg-accent-soft"
              >
                {toast.undoLabel || 'Desfazer'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded-field p-1 text-muted hover:text-ink"
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
