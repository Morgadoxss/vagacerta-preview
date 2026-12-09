/**
 * Tour de boas-vindas: 4 passos curtos em pop-up, 1 vez por conta.
 *
 * - Abre sozinho no primeiro login (o App verifica a chave por conta
 *   no localStorage e só abre se nunca foi dispensado).
 * - Cada passo mostra a aba correspondente por trás do pop-up, para a
 *   pessoa ver onde fica cada coisa.
 * - Nunca bloqueia o uso: "Pular" e "Não mostrar novamente" fecham com
 *   um toque, Escape também fecha, e depois de dispensado o tour não
 *   volta sozinho (só pela busca global: "tour").
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { TOUR_STEPS } from '../../utils/onboarding';
import type { AppTab } from '../../hooks/useAppState';

interface OnboardingTourProps {
  open: boolean;
  /** Chamado ao fechar por qualquer caminho (fim, pular, X, Escape). */
  onDone: () => void;
  onNavigate: (tab: AppTab) => void;
}

export function OnboardingTour({ open, onDone, onNavigate }: OnboardingTourProps) {
  const [step, setStep] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const lastStep = step >= TOUR_STEPS.length - 1;

  // Recomeça do passo 1 sempre que o tour abre (inclusive no replay).
  useEffect(() => {
    if (open) setStep(0);
  }, [open ]);

  // Mostra a aba do passo por trás do pop-up.
  useEffect(() => {
    if (!open) return;
    onNavigate(TOUR_STEPS[step].tab);
  }, [open, step, onNavigate]);

  useEffect(() => {
    if (!open) return;
    nextRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onDone]);

  if (!open) return null;

  const current = TOUR_STEPS[step];
  const Icon = current.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
    >
      <div className="editorial-card page-in w-full max-w-md p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted">
                Passo {step + 1} de {TOUR_STEPS.length} · Boas-vindas ao VagaCerta
              </p>
              <h2 id="tour-title" className="text-xl text-ink">
                {current.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDone}
            className="btn-ghost -mr-2 -mt-2 h-9 w-9 p-0"
            aria-label="Fechar tour"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-ink">{current.body}</p>

        <div
          className="mt-5 flex items-center gap-1.5"
          aria-label={`Passo ${step + 1} de ${TOUR_STEPS.length}`}
        >
          {TOUR_STEPS.map((s, i) => (
            <span
              key={s.title}
              className={`h-1.5 rounded-full transition-all ${
                i === step
                  ? 'w-6 bg-accent'
                  : i < step
                    ? 'w-1.5 bg-accent/50'
                    : 'w-1.5 bg-track'
              }`}
            />
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={onDone} className="btn-ghost">
              Pular
            </button>
            <button type="button" onClick={onDone} className="btn-ghost text-xs">
              Não mostrar novamente
            </button>
          </div>
          {lastStep ? (
            <button
              ref={nextRef}
              type="button"
              onClick={onDone}
              className="btn-primary"
            >
              Começar agora
            </button>
          ) : (
            <button
              ref={nextRef}
              type="button"
              onClick={() => setStep((prev) => prev + 1)}
              className="btn-primary"
            >
              Próximo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
