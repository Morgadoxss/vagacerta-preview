/**
 * Pop-up de ajuda por seção: um botão "?" redondo que abre um texto
 * curto explicando, em português simples, o que a seção faz e qual é
 * a ação principal dela. Mesmo padrão visual do Configurar Motor de IA
 * (overlay + cartão editorial, animação page-in). Fecha com Escape,
 * com o botão "Entendi" ou tocando fora. Nada fica bloqueado: o pop-up
 * é só leitura e some com um toque.
 */
import { useEffect, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { SECTION_HELP, type HelpSection } from '../../utils/onboarding';

interface HelpModalProps {
  open: boolean;
  title: string;
  body: string;
  onClose: () => void;
}

export function HelpModal({ open, title, body, onClose }: HelpModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      onClick={onClose}
    >
      <div
        className="editorial-card page-in w-full max-w-md p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <HelpCircle className="h-5 w-5" />
            </div>
            <h2 id="help-title" className="text-xl text-ink">
              {title}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="btn-ghost -mr-2 -mt-2 h-9 w-9 p-0"
            aria-label="Fechar ajuda"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-ink">{body}</p>

        <div className="mt-6 flex justify-end border-t border-line pt-4">
          <button type="button" onClick={onClose} className="btn-primary">
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Botão "?" que vai ao lado do título de cada seção. Segura o próprio
 * estado do pop-up, então cada página só precisa renderizar este botão.
 */
export function SectionHelpButton({ section }: { section: HelpSection }) {
  const [open, setOpen] = useState(false);
  const help = SECTION_HELP[section];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-card text-muted transition-colors hover:border-accent/40 hover:text-accent-strong"
        aria-label={`Ajuda: o que é ${help.title}?`}
        title={`O que é ${help.title}?`}
      >
        <HelpCircle className="h-4 w-4" />
      </button>
      <HelpModal
        open={open}
        title={help.title}
        body={help.body}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
